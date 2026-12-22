# Architecture — Meterline LLM Cost Optimizer

## System Diagram

```mermaid
flowchart LR
  User["Visitor Browser (Next.js App Router + Tailwind CSS)"]
  IntakeAPI["POST /api/intake (Zod + IP Limit + $5/day Atomic Budget)"]
  CalculateAPI["POST /api/calculate (Optional Stateless Compute + Coarse Fallback Limit)"]
  ReportsAPI["POST /api/reports & GET /report/[id] + opengraph-image"]
  LeadsAPI["POST /api/leads (Zod + IP/Email/Report Limits + Daily Cap)"]
  OpenRouter["OpenRouter API"]
  Engine["Pure TypeScript Engine (computeReport, No DB or LLM)"]
  Catalog["Verified Catalog (Static JSON Import)"]
  Supabase["Supabase Postgres (RLS Enabled)"]
  ReportsTable["reports Table"]
  LeadsTable["leads Table"]
  RateLimitsTable["rate_limits + check_and_increment_rate_limit"]
  BudgetLedgerTable["budget_ledger + budget_reservations + v2/settle RPCs"]
  Resend["Resend Transactional Email"]

  User -->|Local Calc| Engine
  User -->|Plain-English Intake| IntakeAPI
  User -->|Optional Compute| CalculateAPI
  User -->|Save Snapshot| ReportsAPI
  User -->|Email Report Link| LeadsAPI

  Catalog --> Engine
  CalculateAPI --> Engine
  ReportsAPI --> Engine

  IntakeAPI -->|Server Key| OpenRouter
  IntakeAPI --> RateLimitsTable
  IntakeAPI --> BudgetLedgerTable
  ReportsAPI --> ReportsTable
  ReportsAPI --> RateLimitsTable
  LeadsAPI --> LeadsTable
  LeadsAPI --> RateLimitsTable
  LeadsAPI -->|Report URL Only| Resend

  Supabase --> ReportsTable
  Supabase --> LeadsTable
  Supabase --> RateLimitsTable
  Supabase --> BudgetLedgerTable
```

## Layers & Responsibilities

### 1. Frontend
- **Stack**: Next.js (App Router) + React + strict TypeScript + Tailwind CSS.
- **Why this stack**: Single cohesive codebase for server-rendered public report URLs (`/report/[id]`), dynamic Open Graph metadata/images, server-side API boundaries for secrets, and lean mobile bundles targeting Lighthouse thresholds (Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90).
- **UI Philosophy**: Progressive disclosure — core fields visible, optional context collapsed, explicit review/edit of any AI-inferred fields before calculation, and full usability with AI disabled.

### 2. Server-Side Architecture
- Next.js Route Handlers isolate all privileged credentials (`OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `IP_HASH_SALT`).
- **`POST /api/intake`**: Fail-closed Postgres rate limiting (`5 req / 60s`, fallback `1`), `8 KB` cap, `10..2,000` char `.strict()` Zod body validation, fail-closed verified intake model pricing guard (`resolveVerifiedIntakeModelPolicy` enforcing `PERMITTED_INTAKE_MODEL_CATALOG_IDS`, non-expiry, and `<= $0.10/call` reserve), atomic `$5.00/day` UUID-idempotent budget reservation (`reserve_daily_llm_budget_v2` + settled/released/conservative outcome via `settle_or_release_daily_budget`), XML-delimited untrusted input isolation, `temperature: 0`, `1,200` max tokens, `12s` timeout, `.strict()` response schema validation, zero raw-text logging, and manual-form fallback JSON on every failure path.
- **`GET /api/health`**: Returns booleans only indicating whether expected server environment variables are present and Supabase Postgres is reachable (never exposes values or hostnames).
- **`POST /api/calculate`**: Optional stateless compute endpoint protected first by Postgres per-IP limiting, failing open to a coarse in-memory limiter if the DB is unavailable. Runs shared Zod validation and `computeReport`.
- **`POST /api/reports`**: Fail-closed Postgres rate limiting + snapshot save route. Validates inputs via Zod, recomputes strictly server-side via `computeReport` (never trusting client totals), builds an immutable UUID v4 snapshot (`sanitized_workloads`, `EngineAssumptions`, `runDate`, `engineVersion`, `catalogVersion`/hash, `checkedAt` dates, and serialized results), and writes to `public.reports` via `@supabase/supabase-js` admin client (`SUPABASE_SERVICE_ROLE_KEY`).
- **`GET /report/[id]` & `opengraph-image.tsx`**: Server Component validating UUID v4 format (`404` otherwise), querying allowlisted snapshot columns, passing data through `projectPublicReport` (never calling `computeReport` again so snapshots remain immutable if defaults change), and emitting `noindex` + dynamic OpenGraph/Twitter `summary_large_image` metadata and a `1200x630` PNG OG card containing sanitized savings figures.
- **`POST /api/leads`**: Validates `LeadCaptureSchema` (requiring `consentTransactional: true`), rate-limits (`5 req / 600s` fail-closed), persists to `public.leads`, deduplicates `(report_id, email)`, and calls Resend with only the report link (never raw workload data). If email delivery fails, the lead row is retained (`email_status = 'failed'`) and HTTP `502` surfaces an honest error without claiming success.

### 3. Catalogue & Import Workflow (Stage 01)
- **Canonical Models (`src/lib/catalog/types.ts`)**: Underlying model identity (`id`, `creator`, `modelName`, `version`, `aliases`, `isOpenWeight`, `lifecycleStatus`).
- **Model Offerings**: Specific endpoints (`hostProvider`, `providerModelId`, `endpointName`, `endpoint`, `endpointTag`, `serviceTier`, `quantization`, `apiSurface`, `inputModalities`, `outputModalities`, `contextWindow`, `maxOutputTokens`, tri-state capabilities `true | false | 'unknown'`, and `rawMetadata`).
- **Creator vs. Host Separation**: `creator` is extracted from canonical model identity (e.g. `meta-llama`, `deepseek`), whereas `hostProvider` comes from endpoint provider metadata (e.g. `groq`, `together`, `deepinfra`) or `openrouter` for router-level records. Open-weight status comes from explicit upstream metadata (`is_open_weight`) rather than creator assumptions.
- **Import Workflow (`src/lib/catalog/openrouter.ts`)**:
  1. Fetches public `GET https://openrouter.ai/api/v1/models` with timeout/HTTP/429 handling (no API key).
  2. Validates each raw record independently with `OpenRouterRawModelSchema` so malformed items are quarantined without dropping valid records.
  3. Selectively fetches endpoint-level details (`links.details`) for target/open-weight families with bounded concurrency and per-request timeouts.
  4. Normalizes records and runs `stageCatalogRecords` (`src/lib/catalog/staging.ts`) to deduplicate, compute snapshot diffs, and flag price changes or suspicious anomalies.
  5. Falls back to `data/fixtures/openrouter-sample.json` on outage while `selectActiveVerifiedSnapshot` ensures unverified/failed runs never overwrite the last verified snapshot.

### 4. Pricing Normalization & Verification Statuses (`src/lib/catalog/pricing.ts`)
- **Decimal-safe scaling**: `shiftDecimalString` shifts decimal places via string manipulation (bounded exponent range `<= 300`) to avoid IEEE-754 drift (e.g. `0.00000029` -> `0.29`), while rejecting positive underflow to `0` (`1e-330`) as `suspicious`.
- **Preservation**: Original raw strings (`originalValues`), exact normalized decimal strings (`exactDecimalStrings`), and `originalBillingUnit` are preserved alongside numeric `USD per 1M tokens`.
- **Non-token separation**: `request`, `image`, and `web_search` fees live in `nonTokenCharges` in flat USD and are never multiplied by `1,000,000`.
- **Missing vs. explicit zero**: Missing/`null`/empty inputs stay `unknown` (`null`), distinguishable from explicit `"0"` (e.g. `:free` or request-only models).
- **Verification statuses**: `verified_official`, `candidate_router`, `pending_verification`, `unknown`, and `suspicious`. Router-imported records default to `candidate_router` (or `unknown`/`suspicious`/`pending_verification` when unpriced/anomalous) and are never promoted to `verified_official` automatically.

### 5. Staging & Anomaly Handling (`src/lib/catalog/staging.ts`)
- Tracks added canonical models, added offerings, missing offerings, duplicate model/offering IDs, and field-level price changes.
- Flags suspicious changes (`paid_to_zero`, `zero_to_paid`, `>= 50%` price swings, billing-unit changes, or upstream negative sentinels like `-1`) for manual review.
- Repeated imports of identical data produce `isIdempotentNoOp: true` with zero duplicate records.

### 6. Deterministic Cost Engine (Implemented: Stage 02 — `src/lib/engine/`)
- Pure TypeScript library (`computeReport(catalog, workloads, assumptions, runDate)`) with zero database, network, browser, or LLM dependencies (and no `Date.now()`).
- Uses fixed-scale `BigInt` integer math (`1 USD = 10^48` internal sub-units, half-up micro-USD conversion, display rounding strictly to USD cents) across the fixed 5-lever order: `baseline -> routing -> downgrade -> caching -> batch -> Meterline 20% commitment`.
- Enforces requirement-based gating (display-only `verificationStatus`), short-context caps (`shortContextMaxInputTokens`), per-field `validUntilAppliesTo` runtime expiry, low-traffic cache thresholds, `cacheStorageUsdPer1mPerHour` exclusion, and `sum(marginal savings) === currentMonthlyMicroUsd - finalMonthlyMicroUsd`.

### 7. AI Integration Boundary (Implemented: `POST /api/intake`)
- **Single allowed LLM use**: Turning plain-English workload descriptions (`10..2,000` chars) into editable structured workload drafts (`1..5` workloads) — never computing costs, prices, or savings.
- **Guardrails**: Server-only `OPENROUTER_API_KEY` + pinned `OPENROUTER_INTAKE_MODEL`, fail-closed Postgres per-IP rate limiting, `8 KB` body cap, `temperature: 0`, `1,200` max output tokens, `12s` timeout, XML `<user_workload_description>` prompt-injection isolation, `.strict()` Zod schema validation, catalog ID reconciliation, visible `"AI-drafted, please check"` field markers requiring explicit user confirmation before calculation, automatic manual fallback keeping user textarea input intact on any failure, zero raw-text logging/storage, and an atomic Postgres `$5.00/day` spend ledger (`budget_ledger`).

### 8. Database (Supabase Postgres)
- Migrations live in `supabase/migrations/`:
  - `0001_stage01_catalog.sql`: Initial tables (`catalog_snapshots`, `canonical_models`, `model_offerings`, `pricing_rules`, `benchmark_results`, `prompt_guidelines`, `staging_import_runs`) with RLS enabled.
  - `0002_catalog_schema_alignment.sql`: Additive idempotent alignment adding `is_open_weight`, `endpoint_name`, `endpoint_tag`, `service_tier`, `quantization`, multi-tier uniqueness index on `model_offerings`, separated batch/reasoning/non-token pricing columns on `pricing_rules`, and `model_version` on `benchmark_results`.
  - `0003_reports_leads_security.sql`: Adds `reports`, `leads`, `rate_limits`, and `budget_ledger` with deny-all `anon`/`authenticated` RLS policies and atomic Postgres RPCs (`check_and_increment_rate_limit`, `reserve_daily_llm_budget`).
  - `0004_rpc_service_role_grants.sql`: Explicitly revokes `PUBLIC`/`anon`/`authenticated` execute grants and grants `service_role` execute permissions on `0003` RPCs.
  - `0005_budget_idempotency.sql`: Adds `budget_reservations`, `reserve_daily_llm_budget_v2`, and `settle_or_release_daily_budget` separating outstanding `reserved_micro_usd` from cumulative `spent_micro_usd`, enforcing `spent + reserved + new <= 5_000_000`, duplicate/terminal UUID barriers, `$50.00` SQL settlement cap, and `service_role`-only grants. *(Awaiting human-approved execution against live Supabase per `docs/DEPLOY.md`.)*

### 9. External Data Sources & Known Limitations
- **Public discovery**: `GET https://openrouter.ai/api/v1/models` and `/api/v1/models/:id/endpoints` (router/hosted candidate rates; not guaranteed direct-provider rates).
- **Known Stage 01 limitations**: Direct-provider official pricing pages (`PRICING_SOURCES.md`) and benchmark scores (`MODEL_TIERS.md`) remain `pending_verification` / `unknown` until verified individually; time-band `overrides` in OpenRouter pricing are flagged in `notes` rather than expanded into time-of-day billing rules yet.

## Scaling to 10,000 Reports / Day

This is a capacity design, not a claim that the current Vercel/Supabase deployment has been load-tested at this volume.

### Explicit sizing assumptions

- **Daily volume:** 10,000 saved reports/day = about 0.116 report writes/second averaged over 24 hours.
- **Burst envelope:** A 10× peak factor gives roughly 1.2 report writes/second. Production sizing must use measured burst traffic, not the daily average alone.
- **Snapshot storage scenario:** At an illustrative 10 KB per immutable report row (including JSON payload and excluding indexes/WAL/backups), 10,000 reports/day is about 100 MB/day or 36.5 GB/year before database overhead. Actual row sizes must be measured from representative snapshots.
- **AI budget:** The global $5/day intake cap is intentionally independent of report volume; AI extraction must degrade to manual entry when the cap or provider is unavailable.

### Architecture and operational controls

1. **Stateless web tier:** Keep Next.js route handlers stateless. Store durable state in Postgres; do not rely on per-instance memory for shared rate limits, budget enforcement, report IDs, or email delivery state.
2. **Catalogue delivery:** Bundle a verified catalogue snapshot with the deployment and key any future CDN/cache by immutable catalogue version/hash. Report creation must not call pricing providers synchronously.
3. **Database access:** Keep UUID lookup indexed and use bounded JSONB snapshots. Use Supabase connection pooling for serverless traffic; avoid one long-lived connection per invocation. Measure query plans and add indexes only for observed filter/sort paths.
4. **Atomic controls:** Keep budget reservations, rate-limit increments, and idempotency in Postgres RPCs/transactions. Test concurrent calls at the peak envelope and ensure lock contention does not cause unbounded retries.
5. **Side-effect isolation:** Report calculation and persistence return the saved report; email delivery should move to a durable queue/outbox with bounded retries and idempotency before operating at sustained high volume. Do not claim this queue exists in the current MVP.
6. **Caching and privacy:** Public report pages may be cached only by immutable report ID and must remain `noindex`; private leads, rate limits, budget state, and health responses remain `no-store`. Never cache authenticated admin responses in a shared cache.
7. **Observability and backpressure:** Track request latency/error rate, DB pool saturation, RPC conflicts, report write latency, email queue age, and OpenRouter reserved/spent amounts without logging prompts, email addresses, or secrets. Apply bounded timeouts and return clear retry/manual-fallback states under overload.
8. **Load-test gate:** Before claiming 10,000/day readiness, run a representative test with burst traffic, realistic snapshot sizes, report reads/writes, and concurrent RPC reservations. Record p50/p95/p99 latency, error rate, DB CPU/connection use, and queue depth. No such production load test is currently claimed.
