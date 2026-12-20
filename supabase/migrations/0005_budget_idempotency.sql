-- Additive Budget Reservation & Idempotent Settlement Migration (Phase B)
-- Do NOT modify 0001-0004. Do NOT apply automatically.
--
-- Financial Invariants & Schema Semantics:
-- 1. `public.budget_ledger.reserved_micro_usd` tracks ONLY outstanding open/locked
--    reservations (`status in ('reserved', 'kept_conservative')`).
-- 2. `public.budget_ledger.spent_micro_usd` tracks ONLY settled actual expenditure
--    (`status = 'settled'`). Overruns (`actual > reserved`) are never clamped down.
-- 3. New reservations enforce:
--      spent_micro_usd + reserved_micro_usd + p_reserve_micro_usd <= effective_cap
--    where `effective_cap <= 5_000_000` ($5.00/day hard safety ceiling).
-- 4. Maximum single settlement accepted by DB: `50_000_000` micro-USD ($50.00 sanity bound).
-- 5. Deadlock prevention: both RPCs always lock `public.budget_ledger` FOR UPDATE
--    before `public.budget_reservations` FOR UPDATE.

create table if not exists public.budget_reservations (
  reservation_id uuid primary key,
  utc_day date not null references public.budget_ledger(utc_day) on delete cascade,
  reserved_micro_usd bigint not null check (reserved_micro_usd > 0 and reserved_micro_usd <= 5000000),
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0 and spent_micro_usd <= 50000000),
  status text not null check (status in ('reserved', 'settled', 'released', 'kept_conservative')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists budget_reservations_day_status_idx
  on public.budget_reservations (utc_day, status);

alter table public.budget_reservations enable row level security;

drop policy if exists "deny_anon_budget_reservations" on public.budget_reservations;
create policy "deny_anon_budget_reservations" on public.budget_reservations
  for all to anon, authenticated using (false) with check (false);

-- Atomic, idempotent reservation keyed by UUID reservation_id.
create or replace function public.reserve_daily_llm_budget_v2(
  p_reservation_id uuid,
  p_utc_day date,
  p_reserve_micro_usd bigint,
  p_cap_micro_usd bigint default 5000000
)
returns table (
  reserved boolean,
  reservation_id uuid,
  already_exists boolean,
  total_reserved_micro_usd bigint,
  total_spent_micro_usd bigint,
  cap_micro_usd bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved bigint;
  v_spent bigint;
  v_cap bigint;
  v_effective_cap bigint;
  v_existing_res public.budget_reservations%rowtype;
begin
  if p_reservation_id is null then
    raise exception 'p_reservation_id must not be null';
  end if;
  if p_utc_day is null then
    raise exception 'p_utc_day must not be null';
  end if;
  if p_reserve_micro_usd is null or p_reserve_micro_usd <= 0 or p_reserve_micro_usd > 5000000 then
    raise exception 'p_reserve_micro_usd must be between 1 and 5000000 micro-USD';
  end if;
  if p_cap_micro_usd is null or p_cap_micro_usd <= 0 or p_cap_micro_usd > 5000000 then
    raise exception 'p_cap_micro_usd must be between 1 and 5000000 micro-USD';
  end if;

  v_effective_cap := least(p_cap_micro_usd, 5000000);

  insert into public.budget_ledger (utc_day, reserved_micro_usd, spent_micro_usd, cap_micro_usd)
  values (p_utc_day, 0, 0, v_effective_cap)
  on conflict (utc_day) do nothing;

  -- Lock day row first in consistent order across reserve and settle RPCs.
  select bl.reserved_micro_usd, bl.spent_micro_usd, bl.cap_micro_usd
  into v_reserved, v_spent, v_cap
  from public.budget_ledger bl
  where bl.utc_day = p_utc_day
  for update;

  v_cap := least(v_cap, v_effective_cap);

  -- Idempotency check if client retries reservation with the same UUID after lost ACK.
  select *
  into v_existing_res
  from public.budget_reservations br
  where br.reservation_id = p_reservation_id
  for update;

  if found then
    if v_existing_res.utc_day <> p_utc_day then
      raise exception 'Reservation day mismatch for %', p_reservation_id;
    end if;
    if v_existing_res.reserved_micro_usd <> p_reserve_micro_usd then
      raise exception 'Reservation amount mismatch for %', p_reservation_id;
    end if;

    -- Never represent a terminal reservation ('settled', 'released', 'kept_conservative') as newly reserved.
    reserved := (v_existing_res.status = 'reserved');
    reservation_id := p_reservation_id;
    already_exists := true;
    total_reserved_micro_usd := v_reserved;
    total_spent_micro_usd := v_spent;
    cap_micro_usd := v_cap;
    return next;
    return;
  end if;

  if (v_spent + v_reserved + p_reserve_micro_usd) <= v_cap then
    update public.budget_ledger
    set
      reserved_micro_usd = public.budget_ledger.reserved_micro_usd + p_reserve_micro_usd,
      updated_at = now()
    where utc_day = p_utc_day;

    insert into public.budget_reservations (
      reservation_id,
      utc_day,
      reserved_micro_usd,
      spent_micro_usd,
      status
    )
    values (
      p_reservation_id,
      p_utc_day,
      p_reserve_micro_usd,
      0,
      'reserved'
    );

    reserved := true;
    reservation_id := p_reservation_id;
    already_exists := false;
    total_reserved_micro_usd := v_reserved + p_reserve_micro_usd;
    total_spent_micro_usd := v_spent;
    cap_micro_usd := v_cap;
  else
    reserved := false;
    reservation_id := p_reservation_id;
    already_exists := false;
    total_reserved_micro_usd := v_reserved;
    total_spent_micro_usd := v_spent;
    cap_micro_usd := v_cap;
  end if;

  return next;
end;
$$;

-- Atomic, idempotent settlement / release keyed by UUID reservation_id.
create or replace function public.settle_or_release_daily_budget(
  p_reservation_id uuid,
  p_utc_day date,
  p_outcome text,
  p_actual_spent_micro_usd bigint default null
)
returns table (
  applied boolean,
  already_processed boolean,
  status text,
  overrun_micro_usd bigint,
  total_reserved_micro_usd bigint,
  total_spent_micro_usd bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ledger public.budget_ledger%rowtype;
  v_res public.budget_reservations%rowtype;
  v_spent bigint;
  v_overrun bigint;
  v_next_reserved bigint;
  v_next_spent bigint;
begin
  if p_reservation_id is null then
    raise exception 'p_reservation_id must not be null';
  end if;
  if p_utc_day is null then
    raise exception 'p_utc_day must not be null';
  end if;
  if p_outcome is null
    or p_outcome not in ('settled', 'released', 'kept_conservative') then
    raise exception 'Invalid p_outcome: %', p_outcome;
  end if;
  if p_actual_spent_micro_usd is not null and (p_actual_spent_micro_usd < 0 or p_actual_spent_micro_usd > 50000000) then
    raise exception 'p_actual_spent_micro_usd must be between 0 and 50000000 micro-USD';
  end if;

  -- Lock day row first (matches reserve_daily_llm_budget_v2 lock order).
  select *
  into v_ledger
  from public.budget_ledger bl
  where bl.utc_day = p_utc_day
  for update;

  if not found then
    applied := false;
    already_processed := false;
    status := 'not_found';
    overrun_micro_usd := 0;
    total_reserved_micro_usd := 0;
    total_spent_micro_usd := 0;
    return next;
    return;
  end if;

  select *
  into v_res
  from public.budget_reservations br
  where br.reservation_id = p_reservation_id
  for update;

  if not found then
    applied := false;
    already_processed := false;
    status := 'not_found';
    overrun_micro_usd := 0;
    total_reserved_micro_usd := v_ledger.reserved_micro_usd;
    total_spent_micro_usd := v_ledger.spent_micro_usd;
    return next;
    return;
  end if;

  if v_res.utc_day <> p_utc_day then
    raise exception 'Reservation day mismatch for %', p_reservation_id;
  end if;

  -- Idempotency barrier: a reservation can transition out of 'reserved' exactly once.
  if v_res.status <> 'reserved' then
    applied := false;
    already_processed := true;
    status := v_res.status;
    overrun_micro_usd := greatest(0, v_res.spent_micro_usd - v_res.reserved_micro_usd);
    total_reserved_micro_usd := v_ledger.reserved_micro_usd;
    total_spent_micro_usd := v_ledger.spent_micro_usd;
    return next;
    return;
  end if;

  if p_outcome = 'kept_conservative' then
    update public.budget_reservations
    set status = 'kept_conservative', updated_at = now()
    where reservation_id = p_reservation_id;

    applied := true;
    already_processed := false;
    status := 'kept_conservative';
    overrun_micro_usd := 0;
    total_reserved_micro_usd := v_ledger.reserved_micro_usd;
    total_spent_micro_usd := v_ledger.spent_micro_usd;
    return next;
    return;
  end if;

  if p_outcome = 'released' then
    v_next_reserved := greatest(0, v_ledger.reserved_micro_usd - v_res.reserved_micro_usd);

    update public.budget_reservations
    set status = 'released', spent_micro_usd = 0, updated_at = now()
    where reservation_id = p_reservation_id;

    update public.budget_ledger
    set reserved_micro_usd = v_next_reserved, updated_at = now()
    where utc_day = p_utc_day;

    applied := true;
    already_processed := false;
    status := 'released';
    overrun_micro_usd := 0;
    total_reserved_micro_usd := v_next_reserved;
    total_spent_micro_usd := v_ledger.spent_micro_usd;
    return next;
    return;
  end if;

  -- p_outcome = 'settled'
  -- Remove original reservation from outstanding `reserved_micro_usd` once, and add full actual
  -- spend (never clamped) into `spent_micro_usd` once. If actual usage is unknown (null), default
  -- conservatively to the original reservation amount.
  v_spent := coalesce(p_actual_spent_micro_usd, v_res.reserved_micro_usd);
  v_overrun := greatest(0, v_spent - v_res.reserved_micro_usd);
  v_next_reserved := greatest(0, v_ledger.reserved_micro_usd - v_res.reserved_micro_usd);
  v_next_spent := v_ledger.spent_micro_usd + v_spent;

  update public.budget_reservations
  set status = 'settled', spent_micro_usd = v_spent, updated_at = now()
  where reservation_id = p_reservation_id;

  update public.budget_ledger
  set
    reserved_micro_usd = v_next_reserved,
    spent_micro_usd = v_next_spent,
    updated_at = now()
  where utc_day = p_utc_day;

  applied := true;
  already_processed := false;
  status := 'settled';
  overrun_micro_usd := v_overrun;
  total_reserved_micro_usd := v_next_reserved;
  total_spent_micro_usd := v_next_spent;
  return next;
end;
$$;

-- Revoke legacy v1 reserve RPC (superseded by reserve_daily_llm_budget_v2) so no caller
-- can bypass separated spent+reserved accounting or reservation-level idempotency.
revoke all on function public.reserve_daily_llm_budget(date, bigint, bigint)
  from public, anon, authenticated, service_role;

revoke all on function public.reserve_daily_llm_budget_v2(uuid, date, bigint, bigint)
  from public, anon, authenticated;
revoke all on function public.settle_or_release_daily_budget(uuid, date, text, bigint)
  from public, anon, authenticated;

grant execute on function public.reserve_daily_llm_budget_v2(uuid, date, bigint, bigint)
  to service_role;
grant execute on function public.settle_or_release_daily_budget(uuid, date, text, bigint)
  to service_role;
