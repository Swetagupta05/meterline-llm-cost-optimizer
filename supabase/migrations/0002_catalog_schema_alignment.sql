-- Stage 01 Schema Alignment Migration
-- Preserves 0001_stage01_catalog.sql safely and idempotently aligns columns
-- and uniqueness constraints with the normalized TypeScript catalogue domain.

-- 1. Align canonical_models with explicit open-weight provenance
alter table public.canonical_models
  add column if not exists is_open_weight text not null default 'unknown'
  check (is_open_weight in ('true', 'false', 'unknown'));

-- 2. Align model_offerings with endpoint tag, service tier, quantization, and endpoint_name
alter table public.model_offerings
  add column if not exists external_offering_id text,
  add column if not exists endpoint_name text,
  add column if not exists endpoint_tag text,
  add column if not exists service_tier text,
  add column if not exists quantization text;

-- Replace narrow uniqueness constraint (host_provider, provider_model_id, api_surface)
-- so distinct endpoint tags, service tiers, and quantizations from the same host
-- (e.g. multiple DeepInfra tiers) do not collide.
alter table public.model_offerings
  drop constraint if exists model_offerings_host_provider_provider_model_id_api_surface_key;

create unique index if not exists model_offerings_natural_identity_idx
  on public.model_offerings (
    host_provider,
    provider_model_id,
    api_surface,
    coalesce(endpoint_tag, ''),
    coalesce(service_tier, ''),
    coalesce(quantization, '')
  );

create unique index if not exists model_offerings_external_id_idx
  on public.model_offerings (external_offering_id)
  where external_offering_id is not null;

-- 3. Align pricing_rules with separated batch input/output, reasoning, exact decimal strings,
--    non-token charges (request, image, web_search), and structured notes list.
alter table public.pricing_rules
  add column if not exists original_batch_input_price text,
  add column if not exists original_batch_output_price text,
  add column if not exists original_internal_reasoning_price text,
  add column if not exists original_per_request_price text,
  add column if not exists original_per_image_price text,
  add column if not exists original_web_search_price text,
  add column if not exists batch_input_usd_per_1m numeric(14, 6),
  add column if not exists batch_output_usd_per_1m numeric(14, 6),
  add column if not exists internal_reasoning_usd_per_1m numeric(14, 6),
  add column if not exists exact_decimal_strings jsonb not null default '{}'::jsonb,
  add column if not exists non_token_charges jsonb not null default '{}'::jsonb,
  add column if not exists notes_list jsonb not null default '[]'::jsonb;

-- 4. Align benchmark_results with model_version
alter table public.benchmark_results
  add column if not exists model_version text;
