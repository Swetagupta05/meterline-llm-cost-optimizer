-- Stage 01: Provenance-backed Model Catalogue & Verification Schema
-- Designed for Supabase Postgres. Server-only service role performs writes.

create extension if not exists pgcrypto;

create table if not exists public.catalog_snapshots (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  status text not null check (status in ('staging', 'verified', 'superseded', 'failed')),
  source_name text not null,
  source_url text not null,
  checked_at timestamptz not null default now(),
  record_hash text,
  license_or_terms text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.canonical_models (
  id text primary key,
  creator text not null,
  model_name text not null,
  version text,
  aliases jsonb not null default '[]'::jsonb,
  lifecycle_status text not null check (lifecycle_status in ('active', 'preview', 'legacy', 'retired', 'unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.model_offerings (
  id uuid primary key default gen_random_uuid(),
  canonical_model_id text not null references public.canonical_models(id) on delete cascade,
  snapshot_id uuid references public.catalog_snapshots(id) on delete set null,
  host_provider text not null,
  provider_model_id text not null,
  endpoint text,
  api_surface text not null check (api_surface in ('direct_api', 'hosted_inference', 'router', 'unknown')),
  input_modalities jsonb not null default '[]'::jsonb,
  output_modalities jsonb not null default '[]'::jsonb,
  context_window integer,
  max_output_tokens integer,
  tool_calling text not null default 'unknown' check (tool_calling in ('true', 'false', 'unknown')),
  structured_output text not null default 'unknown' check (structured_output in ('true', 'false', 'unknown')),
  caching_support text not null default 'unknown' check (caching_support in ('true', 'false', 'unknown')),
  batch_support text not null default 'unknown' check (batch_support in ('true', 'false', 'unknown')),
  capability_verification_status text not null default 'unknown' check (
    capability_verification_status in ('verified', 'candidate_unverified', 'pending_verification', 'unknown')
  ),
  raw_metadata jsonb,
  created_at timestamptz not null default now(),
  unique (host_provider, provider_model_id, api_surface)
);

create table if not exists public.pricing_rules (
  id uuid primary key default gen_random_uuid(),
  offering_id uuid not null references public.model_offerings(id) on delete cascade,
  snapshot_id uuid references public.catalog_snapshots(id) on delete set null,
  currency text not null default 'USD',
  original_billing_unit text not null,
  original_input_price text,
  original_output_price text,
  original_cached_input_price text,
  original_cache_write_price text,
  original_batch_price text,
  input_usd_per_1m numeric(14, 6),
  output_usd_per_1m numeric(14, 6),
  cached_input_usd_per_1m numeric(14, 6),
  cache_write_usd_per_1m numeric(14, 6),
  batch_usd_per_1m numeric(14, 6),
  effective_date date,
  source_url text not null,
  verification_status text not null check (
    verification_status in ('verified_official', 'candidate_router', 'pending_verification', 'unknown', 'suspicious')
  ),
  retrieved_at timestamptz not null default now(),
  notes text
);

create table if not exists public.benchmark_results (
  id uuid primary key default gen_random_uuid(),
  canonical_model_id text not null references public.canonical_models(id) on delete cascade,
  benchmark_name text not null,
  benchmark_version text,
  metric text not null,
  score numeric(10, 4),
  direction text not null check (direction in ('higher_is_better', 'lower_is_better')),
  harness text,
  effort text,
  evaluated_at date,
  origin text not null check (origin in ('independent_leaderboard', 'provider_reported', 'official_paper', 'unknown')),
  source_url text not null,
  reuse_permission text not null,
  verification_status text not null check (
    verification_status in ('verified', 'pending_verification', 'unknown', 'restricted_do_not_republish')
  ),
  created_at timestamptz not null default now()
);

create table if not exists public.prompt_guidelines (
  id uuid primary key default gen_random_uuid(),
  model_family text not null,
  rule_category text not null,
  applies_to text not null,
  trigger_condition text not null,
  recommendation text not null,
  caveat text,
  source_url text not null,
  checked_at date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.staging_import_runs (
  id uuid primary key default gen_random_uuid(),
  source_name text not null,
  source_url text not null,
  status text not null check (status in ('succeeded', 'fallback_offline', 'failed')),
  total_fetched integer not null default 0,
  valid_count integer not null default 0,
  invalid_count integer not null default 0,
  duplicate_count integer not null default 0,
  suspicious_count integer not null default 0,
  diff_summary jsonb not null default '{}'::jsonb,
  error_message text,
  retrieved_at timestamptz not null default now()
);

-- Enable Row Level Security (defense in depth: server uses service role; anon has no write access)
alter table public.catalog_snapshots enable row level security;
alter table public.canonical_models enable row level security;
alter table public.model_offerings enable row level security;
alter table public.pricing_rules enable row level security;
alter table public.benchmark_results enable row level security;
alter table public.prompt_guidelines enable row level security;
alter table public.staging_import_runs enable row level security;
