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
