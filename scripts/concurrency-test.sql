-- Meterline Live Supabase Verification & Concurrency Script
-- Do NOT commit secrets. Apply migrations 0001 -> 0002 -> 0003 -> 0004 -> 0005 first.
--
-- IMPORTANT DISTINCTION — SQL EDITOR vs. REAL API CALLS:
-- - The Supabase SQL Editor connects as the privileged owner role (`postgres`), which
--   BYPASSES Row Level Security and REVOKE EXECUTE unless `SET LOCAL ROLE` is active.
-- - Therefore:
--   1. PART A below runs safely inside the SQL Editor using per-table subtransaction
--      `EXCEPTION` blocks (so one permission error NEVER aborts subsequent checks) and
--      explicit `SET LOCAL ROLE` checks.
--   2. PART B documents checks that MUST be run via real HTTP/Node API calls (anon
--      PostgREST denial, live service_role RPC HTTP reachability, and true 10-connection
--      parallel row-locking concurrency against `$5.00/day`).

-- ============================================================================
-- PART A1. VERIFY RLS ENABLED & POLICIES ON ALL TABLES (OWNER VIEW)
-- ============================================================================
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'catalog_snapshots', 'canonical_models', 'model_offerings', 'pricing_rules',
    'benchmark_results', 'prompt_guidelines', 'staging_import_runs',
    'reports', 'leads', 'rate_limits', 'budget_ledger', 'budget_reservations'
  )
order by tablename;
-- Expected: rowsecurity = true for all 12 tables.

select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('reports', 'leads', 'rate_limits', 'budget_ledger', 'budget_reservations')
order by tablename, policyname;
-- Expected: explicit deny_anon_* policy per private/app table for {anon, authenticated}.

-- ============================================================================
-- PART A2. VERIFY FUNCTION EXECUTE PRIVILEGES ACROSS ALL 4 ROLES
-- ============================================================================
select
  role_name,
  has_function_privilege(role_name, 'public.check_and_increment_rate_limit(text, text, integer, integer)', 'EXECUTE') as can_rate_limit,
  has_function_privilege(role_name, 'public.reserve_daily_llm_budget(date, bigint, bigint)', 'EXECUTE') as can_reserve_v1,
  has_function_privilege(role_name, 'public.reserve_daily_llm_budget_v2(uuid, date, bigint, bigint)', 'EXECUTE') as can_reserve_v2,
  has_function_privilege(role_name, 'public.settle_or_release_daily_budget(uuid, date, text, bigint)', 'EXECUTE') as can_settle
from (values ('public'), ('anon'), ('authenticated'), ('service_role')) as r(role_name);
-- Expected:
--   public / anon / authenticated -> false, false, false, false
--   service_role -> true, false (v1 revoked in 0005), true, true

-- ============================================================================
-- PART A3. INDEPENDENT PER-TABLE RLS ISOLATION CHECK (anon & authenticated)
-- Each table runs inside its own PL/pgSQL EXCEPTION subtransaction so one
-- `insufficient_privilege` error NEVER causes cascading 25P02 aborts.
-- ============================================================================
create temp table if not exists _meterline_rls_audit (
  role_checked text not null,
  table_checked text not null,
  outcome text not null
);
truncate table _meterline_rls_audit;

-- Insert rolled-back/cleaned synthetic probe rows so Part A3 checks RLS on non-empty tables
-- (Wait: cleaned immediately after the loop below via DELETE).
delete from public.budget_reservations where utc_day = '2099-01-03';
delete from public.budget_ledger where utc_day = '2099-01-03';
insert into public.budget_ledger (utc_day, reserved_micro_usd, spent_micro_usd, cap_micro_usd)
values ('2099-01-03', 50000, 10000, 5000000);
insert into public.budget_reservations (reservation_id, utc_day, reserved_micro_usd, spent_micro_usd, status)
values ('99999999-9999-4999-8999-999999999900'::uuid, '2099-01-03', 50000, 0, 'reserved');

do $$
declare
  v_role text;
  v_tbl text;
  v_cnt bigint;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_tbl in array array[
      'reports',
      'leads',
      'rate_limits',
      'budget_ledger',
      'budget_reservations',
      'catalog_snapshots',
      'canonical_models',
      'model_offerings',
      'pricing_rules',
      'benchmark_results',
      'prompt_guidelines',
      'staging_import_runs'
    ] loop
      begin
        execute format('set local role %I', v_role);
        execute format('select count(*) from public.%I', v_tbl) into v_cnt;
        reset role;
        insert into _meterline_rls_audit (role_checked, table_checked, outcome)
        values (
          v_role,
          v_tbl,
          case
            when v_cnt = 0 then 'PASS (RLS hid all rows: count=0)'
            else format('FAIL (visible rows=%s)', v_cnt)
          end
        );
      exception
        when insufficient_privilege then
          reset role;
          insert into _meterline_rls_audit (role_checked, table_checked, outcome)
          values (v_role, v_tbl, 'PASS (42501 permission denied)');
        when others then
          reset role;
          insert into _meterline_rls_audit (role_checked, table_checked, outcome)
          values (v_role, v_tbl, format('CHECK ERROR (%s: %s)', sqlstate, sqlerrm));
      end;
    end loop;
  end loop;
end;
$$;

delete from public.budget_reservations where utc_day = '2099-01-03';
delete from public.budget_ledger where utc_day = '2099-01-03';

select role_checked, table_checked, outcome
from _meterline_rls_audit
order by table_checked, role_checked;
-- Expected: every row shows PASS (either 42501 permission denied or count=0).
-- budget_ledger and budget_reservations are non-empty during the check, proving RLS hides rows.

-- ============================================================================
-- PART A4. RPC EXECUTION UNDER INTENDED `service_role` CONTEXT (ROLLED BACK)
-- Exercises actual service_role privilege, rate limiting, reservation idempotency,
-- duplicate settlement prevention, overrun accounting, release/conservative states,
-- terminal UUID reuse rejection, SQL parameter bounds, and separated cap enforcement.
-- ============================================================================
begin;
  set local role service_role;

  -- 1. Rate-limit RPC under service_role: 6 sequential calls in a PL/pgSQL loop
  --    (avoids PostgreSQL planner caching an uncorrelated LATERAL call on generate_series)
  do $$
  declare
    v_call integer;
    v_allowed boolean;
    v_current_count integer;
    v_reset_at timestamptz;
  begin
    for v_call in 1..6 loop
      select r.allowed, r.current_count, r.reset_at
        into strict v_allowed, v_current_count, v_reset_at
      from public.check_and_increment_rate_limit('sql-smoke-ip-hash', 'intake', 60, 5) as r;

      if v_current_count <> v_call then
        raise exception 'Rate-limit count mismatch on call %: expected %, got %',
          v_call, v_call, v_current_count;
      end if;

      if v_call <= 5 and not v_allowed then
        raise exception 'Expected call % of 5 to be allowed, got allowed=% (count=%)',
          v_call, v_allowed, v_current_count;
      end if;

      if v_call = 6 and v_allowed then
        raise exception 'Expected call 6 (> max 5) to be rejected, got allowed=% (count=%)',
          v_allowed, v_current_count;
      end if;

      if v_reset_at is null then
        raise exception 'Expected non-null reset_at on call %', v_call;
      end if;
    end loop;
  end;
  $$;

  -- 2. Reserve v2 + idempotent duplicate UUID retry (same amount while still reserved)
  select 'reserve_first' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999901'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );

  select 'reserve_retry_same_uuid' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999901'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  -- Expected: reserved = true, already_exists = true, total_reserved_micro_usd = 50000, total_spent_micro_usd = 0.

  -- 3. Settle + duplicate settle attempt with same reservation_id
  select 'settle_first' as step, *
  from public.settle_or_release_daily_budget(
    '99999999-9999-4999-8999-999999999901'::uuid,
    '2099-01-01'::date,
    'settled',
    12000
  );
  -- Expected: applied = true, status = 'settled', total_reserved_micro_usd = 0, total_spent_micro_usd = 12000.

  select 'settle_duplicate_same_uuid' as step, *
  from public.settle_or_release_daily_budget(
    '99999999-9999-4999-8999-999999999901'::uuid,
    '2099-01-01'::date,
    'settled',
    12000
  );
  -- Expected: applied = false, already_processed = true, total_reserved_micro_usd = 0, total_spent_micro_usd = 12000.

  -- 4. Reuse terminal reservation UUID -> MUST return reserved = false, already_exists = true
  select 'reserve_after_terminal_settled' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999901'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  -- Expected: reserved = false, already_exists = true.

  -- 5. Overrun settlement (reserve 50000, actual 80000 -> never clamped down)
  select * from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999902'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  select 'settle_overrun_80k' as step, *
  from public.settle_or_release_daily_budget(
    '99999999-9999-4999-8999-999999999902'::uuid,
    '2099-01-01'::date,
    'settled',
    80000
  );
  -- Expected: overrun_micro_usd = 30000, total_reserved_micro_usd = 0, total_spent_micro_usd = 92000 (12000 + 80000).

  -- 6. Released transition + kept_conservative transition
  select * from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999903'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  select 'release_transition' as step, *
  from public.settle_or_release_daily_budget(
    '99999999-9999-4999-8999-999999999903'::uuid,
    '2099-01-01'::date,
    'released',
    null
  );
  -- Expected: applied = true, status = 'released', total_reserved_micro_usd = 0, total_spent_micro_usd = 92000.

  select * from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999904'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  select 'kept_conservative_transition' as step, *
  from public.settle_or_release_daily_budget(
    '99999999-9999-4999-8999-999999999904'::uuid,
    '2099-01-01'::date,
    'kept_conservative',
    null
  );
  -- Expected: applied = true, status = 'kept_conservative', total_reserved_micro_usd = 50000, total_spent_micro_usd = 92000.

  select 'reserve_after_kept_conservative' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999904'::uuid,
    '2099-01-01'::date,
    50000,
    5000000
  );
  -- Expected: reserved = false, already_exists = true.

  -- 7. Daily cap check across spent + reserved + new <= 5000000
  -- Current spent (92000) + reserved (50000) = 142000 -> max remaining = 4858000
  select 'reserve_exact_remaining_cap' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999905'::uuid,
    '2099-01-01'::date,
    4858000,
    5000000
  );
  -- Expected: reserved = true, total_reserved_micro_usd = 4908000, total_spent_micro_usd = 92000.

  select 'reserve_over_cap_1_micro' as step, *
  from public.reserve_daily_llm_budget_v2(
    '99999999-9999-4999-8999-999999999906'::uuid,
    '2099-01-01'::date,
    1,
    5000000
  );
  -- Expected: reserved = false.

  -- 8. In-Postgres parameter validation guards (caught cleanly via subtransactions)
  do $$
  declare
    v_ok boolean;
  begin
    -- a) NULL p_utc_day on reserve
    v_ok := false;
    begin
      perform public.reserve_daily_llm_budget_v2('99999999-9999-4999-8999-999999999907'::uuid, null, 50000, 5000000);
    exception when raise_exception then
      v_ok := true;
    end;
    if not v_ok then raise exception 'Expected NULL p_utc_day reserve check to fail'; end if;

    -- b) NULL p_utc_day on settle
    v_ok := false;
    begin
      perform public.settle_or_release_daily_budget('99999999-9999-4999-8999-999999999907'::uuid, null, 'released', null);
    exception when raise_exception then
      v_ok := true;
    end;
    if not v_ok then raise exception 'Expected NULL p_utc_day settle check to fail'; end if;

    -- c) Duplicate UUID with different amount
    perform public.reserve_daily_llm_budget_v2('99999999-9999-4999-8999-999999999908'::uuid, '2099-01-01'::date, 50000, 5000000);
    v_ok := false;
    begin
      perform public.reserve_daily_llm_budget_v2('99999999-9999-4999-8999-999999999908'::uuid, '2099-01-01'::date, 10000, 5000000);
    exception when raise_exception then
      v_ok := true;
    end;
    if not v_ok then raise exception 'Expected mismatched duplicate reservation amount to fail'; end if;

    -- d) Settlement above MAX_SINGLE_SETTLEMENT (50000000)
    v_ok := false;
    begin
      perform public.settle_or_release_daily_budget('99999999-9999-4999-8999-999999999908'::uuid, '2099-01-01'::date, 'settled', 50000001);
    exception when raise_exception then
      v_ok := true;
    end;
    if not v_ok then raise exception 'Expected >50000000 settlement to fail'; end if;

    -- e) NULL p_outcome on settle MUST raise exception (not fall through to 'settled')
    v_ok := false;
    begin
      perform public.settle_or_release_daily_budget('99999999-9999-4999-8999-999999999908'::uuid, '2099-01-01'::date, null, 1000);
    exception when raise_exception then
      v_ok := true;
    end;
    if not v_ok then raise exception 'Expected NULL p_outcome settle check to fail'; end if;
  end;
  $$;

rollback;
-- Rollback removes all Part A4 synthetic rows automatically.

-- ============================================================================
-- PART B. CHECKS REQUIRING REAL HTTP / POSTREST API CALLS (CANNOT RUN IN SQL EDITOR)
-- Why: SQL Editor cannot test real JWT claims/PostgREST role switching on live rows,
-- PostgREST schema exposure, OR parallel multi-connection lock contention.
-- ============================================================================

-- Check B1 (Anon PostgREST Denial — run with curl / fetch using NEXT_PUBLIC_SUPABASE_ANON_KEY):
--   For each table in (reports, leads, rate_limits, budget_ledger, budget_reservations):
--     curl -i "$SUPABASE_URL/rest/v1/$TABLE?select=*" \
--       -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" \
--       -H "Authorization: Bearer $NEXT_PUBLIC_SUPABASE_ANON_KEY"
--   Expected: HTTP 401/403 OR empty JSON `[]` even when rows exist in the DB.
--   Also verify anon CANNOT call RPCs via HTTP:
--     curl -i -X POST "$SUPABASE_URL/rest/v1/rpc/reserve_daily_llm_budget_v2" ... -> HTTP 401/403.

-- Check B2 (True Parallel 10-Connection $5.00/day Cap Test — seed below, fire in Node, then clean up):
delete from public.budget_reservations where utc_day = '2099-01-02';
delete from public.budget_ledger where utc_day = '2099-01-02';

select * from public.reserve_daily_llm_budget_v2(
  '99999999-9999-4999-8999-999999999910'::uuid,
  '2099-01-02'::date,
  4750000,
  5000000
);

-- In a temporary Node script (using SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, never committed):
-- Fire 10 concurrent Promise.all calls to POST /rest/v1/rpc/reserve_daily_llm_budget_v2
-- each with a distinct crypto.randomUUID(), p_utc_day='2099-01-02', p_reserve_micro_usd=50000, p_cap_micro_usd=5000000.
-- Then inspect committed ledger state below:
select utc_day, reserved_micro_usd, spent_micro_usd, cap_micro_usd
from public.budget_ledger
where utc_day = '2099-01-02';
-- Expected: (spent_micro_usd + reserved_micro_usd) === 5000000 (reserved_micro_usd = 5000000; at most 5 of the 10 concurrent calls reserved; >= 5 returned reserved=false).

-- Clean up synthetic Part B2 test data immediately after verifying:
delete from public.budget_reservations where utc_day = '2099-01-02';
delete from public.budget_ledger where utc_day = '2099-01-02';
