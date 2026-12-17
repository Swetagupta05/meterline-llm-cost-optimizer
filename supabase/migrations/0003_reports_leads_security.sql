-- Stage 09/10/11 Infrastructure Migration (Prepare only; do not apply in prep sprint)
-- Creates reports, leads, rate_limits, and budget_ledger with strict RLS and atomic RPCs.

create extension if not exists pgcrypto;

-- 1. Immutable sanitized public reports
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  catalog_version text not null,
  pricing_checked_at text not null,
  sanitized_workloads jsonb not null,
  engine_result jsonb not null,
  source_references jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists reports_created_at_idx on public.reports (created_at desc);

-- 2. Private lead capture rows (never exposed publicly)
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  email text not null,
  company_name text,
  role text,
  monthly_spend_band text,
  purpose text not null default 'save_report' check (purpose in ('save_report', 'book_consultation')),
  consent_transactional boolean not null check (consent_transactional = true),
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed')),
  email_error text,
  created_at timestamptz not null default now(),
  unique (report_id, email)
);

-- 3. Serverless-safe Postgres-backed per-IP rate limiting (salted SHA-256 IP hashes only)
create table if not exists public.rate_limits (
  ip_hash text not null,
  route_key text not null,
  window_start timestamptz not null,
  request_count integer not null default 0,
  primary key (ip_hash, route_key, window_start)
);

create index if not exists rate_limits_window_idx on public.rate_limits (window_start);

-- 4. Atomic UTC-day LLM budget ledger ($5.00/day = 5,000,000 micro-USD cap)
create table if not exists public.budget_ledger (
  utc_day date primary key,
  reserved_micro_usd bigint not null default 0 check (reserved_micro_usd >= 0),
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  cap_micro_usd bigint not null default 5000000 check (cap_micro_usd > 0),
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security on all tables
alter table public.reports enable row level security;
alter table public.leads enable row level security;
alter table public.rate_limits enable row level security;
alter table public.budget_ledger enable row level security;

-- Explicit deny-all policies for anon & authenticated clients (server uses service_role)
drop policy if exists "deny_anon_reports" on public.reports;
create policy "deny_anon_reports" on public.reports
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "deny_anon_leads" on public.leads;
create policy "deny_anon_leads" on public.leads
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "deny_anon_rate_limits" on public.rate_limits;
create policy "deny_anon_rate_limits" on public.rate_limits
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "deny_anon_budget_ledger" on public.budget_ledger;
create policy "deny_anon_budget_ledger" on public.budget_ledger
  for all to anon, authenticated using (false) with check (false);

-- Atomic rate limit check & increment RPC
create or replace function public.check_and_increment_rate_limit(
  p_ip_hash text,
  p_route_key text,
  p_window_seconds integer,
  p_max_requests integer
)
returns table (allowed boolean, current_count integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  v_window_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );

  insert into public.rate_limits (ip_hash, route_key, window_start, request_count)
  values (p_ip_hash, p_route_key, v_window_start, 1)
  on conflict (ip_hash, route_key, window_start)
  do update set request_count = public.rate_limits.request_count + 1
  returning public.rate_limits.request_count into v_count;

  allowed := v_count <= p_max_requests;
  current_count := v_count;
  reset_at := v_window_start + make_interval(secs => p_window_seconds);
  return next;
end;
$$;

-- Atomic UTC-day LLM budget reservation RPC (fail closed if cap exceeded)
create or replace function public.reserve_daily_llm_budget(
  p_utc_day date,
  p_reserve_micro_usd bigint,
  p_cap_micro_usd bigint default 5000000
)
returns table (reserved boolean, total_reserved_micro_usd bigint, cap_micro_usd bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved bigint;
  v_cap bigint;
begin
  if p_reserve_micro_usd <= 0 then
    reserved := false;
    total_reserved_micro_usd := 0;
    cap_micro_usd := p_cap_micro_usd;
    return next;
    return;
  end if;

  insert into public.budget_ledger (utc_day, reserved_micro_usd, spent_micro_usd, cap_micro_usd)
  values (p_utc_day, 0, 0, p_cap_micro_usd)
  on conflict (utc_day) do nothing;

  update public.budget_ledger
  set
    reserved_micro_usd = public.budget_ledger.reserved_micro_usd + p_reserve_micro_usd,
    updated_at = now()
  where utc_day = p_utc_day
    and public.budget_ledger.reserved_micro_usd + p_reserve_micro_usd <= public.budget_ledger.cap_micro_usd
  returning public.budget_ledger.reserved_micro_usd, public.budget_ledger.cap_micro_usd
  into v_reserved, v_cap;

  if found then
    reserved := true;
    total_reserved_micro_usd := v_reserved;
    cap_micro_usd := v_cap;
  else
    select bl.reserved_micro_usd, bl.cap_micro_usd
    into v_reserved, v_cap
    from public.budget_ledger bl
    where bl.utc_day = p_utc_day;

    reserved := false;
    total_reserved_micro_usd := coalesce(v_reserved, 0);
    cap_micro_usd := coalesce(v_cap, p_cap_micro_usd);
  end if;

  return next;
end;
$$;

revoke all on function public.check_and_increment_rate_limit(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.reserve_daily_llm_budget(date, bigint, bigint) from public, anon, authenticated;
