# Architecture — Meterline LLM Cost Optimizer

## System Diagram

```mermaid
flowchart LR
  User["Visitor Browser (Next.js App Router + Tailwind CSS)"]
  IntakeAPI["Next.js Server Route: /api/intake (Zod + IP Rate Limit + $5/day Atomic Budget)"]
  OpenRouter["OpenRouter API (Intake LLM & Public /api/v1/models Catalogue)"]
  Engine["Pure TypeScript Cost Engine (Deterministic, No DB/LLM)"]
  Catalog["Versioned Model Catalogue (Canonical Models + Verified Offerings)"]
  ReportsAPI["Next.js Server Route: /api/reports & /api/leads"]
  Supabase["Supabase Postgres (Snapshots, Reports, Leads, Budget Ledger)"]
  Resend["Resend Transactional Email"]

  User -->|Plain-English Description| IntakeAPI
  IntakeAPI -->|Server-only Key| OpenRouter
  IntakeAPI -->|Validated Draft Workloads| User
  User -->|Confirmed Workloads| ReportsAPI
  ReportsAPI --> Engine
  Catalog --> Engine
  Engine -->|Immutable Sanitized Snapshot| ReportsAPI
  ReportsAPI --> Supabase
  ReportsAPI --> Resend
```

## Layers & Responsibilities

### 1. Frontend
- **Stack**: Next.js (App Router) + React + strict TypeScript + Tailwind CSS.
- **Why this stack**: Single cohesive codebase for server-rendered public report URLs (`/report/[id]`), dynamic Open Graph metadata/images, server-side API boundaries for secrets, and lean mobile bundles targeting Lighthouse thresholds (Performance ≥ 85, Accessibility ≥ 90, Best Practices ≥ 90).
- **UI Philosophy**: Progressive disclosure — core fields visible, optional context collapsed, explicit review/edit of any AI-inferred fields before calculation, and full usability with AI disabled.

### 2. Server-Side Architecture
- Next.js Route Handlers isolate all privileged credentials (`OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`).
- All external payloads (OpenRouter catalogue, LLM JSON extraction, form submissions) are validated server-side with **Zod**.
- Public `/report/[id]` routes read only an explicit public allowlist projection (never emails, company names, raw prompts, or uploaded files).

### 3. Catalogue Architecture
- **Canonical Models**: Underlying model identity (`creator`, `modelId`, `version`, `aliases`, `lifecycleStatus`).
- **Model Offerings**: Specific ways to access a model (`hostProvider`, `endpoint`, `apiSurface`, `inputModalities`, `outputModalities`, `contextWindow`, `maxOutputTokens`, and capabilities typed as `true | false | 'unknown'`).
- **Why separated**: A router rate (e.g., OpenRouter) or third-party host differs in pricing, cache rules, batch availability, and strict JSON/tool support from a direct provider API.
- **Staging vs. Verified**: Imported candidate records enter a staging layer with anomaly checks (duplicates, missing rates, large price swings) and never overwrite the last verified snapshot silently.

### 4. Pricing Data
- All prices are stored in original currency/unit alongside normalized **USD per 1M tokens** (`input`, `output`, `cachedInput`, `cacheWrite`, `batch`), `effectiveDate`, `sourceUrl`, and `verificationStatus`.
- Missing or unverified pricing remains `unknown` — never coerced to `0`.
- Direct-provider rates and router-hosted rates are stored separately and traced to `PRICING_SOURCES.md`.

### 5. Deterministic Cost Engine (Planned: Stages 02 & 04)
- Pure TypeScript library with zero database, network, browser, or LLM dependencies.
- Computes baseline cost (honoring existing cache/batch usage when supplied), model downgrades gated by hard capabilities and task-specific quality tiers (`MODEL_TIERS.md`), compatible prompt caching/batching, traffic-partitioned routing, and Meterline's stated flat 20% committed-capacity assumption.
- Enforces the accounting invariant: sum of marginal lever savings equals baseline cost minus final modeled cost (no double-counting).

### 6. AI Integration Boundary (Planned: Stage 05)
- **Single allowed LLM use**: Turning plain-English workload descriptions (and optional short audio transcription) into structured workload drafts.
- **Never used for**: Cost math, pricing lookup, or model ranking.
- **Guardrails**: Server-only dedicated OpenRouter key, per-IP rate limiting, bounded input length, strict Zod validation, explicit inferred-field markers, automatic manual fallback on timeout/error/invalid JSON, and an atomic database-backed global daily spend ledger capped below **$5.00/day**.

### 7. Database (Supabase Postgres)
- Migrations live in `supabase/migrations/`.
- Stage 01 defines `catalog_snapshots`, `canonical_models`, `model_offerings`, `pricing_rules`, `benchmark_results`, `prompt_guidelines`, and `staging_import_runs` with Row Level Security (RLS) enabled.
- Later stages add immutable `reports`, private `leads`, and `rate_limits` / daily budget reservation tables.

### 8. External Data Sources
- **Public discovery**: `GET https://openrouter.ai/api/v1/models` (no API key required) + pinned LiteLLM cost-map revisions for cross-checking.
- **Authoritative verification**: Official provider pricing and caching documentation (OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, Groq, Together AI) documented in `PRICING_SOURCES.md`.
- **Benchmarks**: Permitted public leaderboards/reports (BFCL, SWE-bench, tau-bench, general instruction benchmarks) documented with version, harness, and reuse terms.

## Scaling to 10,000 Reports / Day

1. **Catalogue caching**: Serve verified catalog snapshots from immutable in-memory/edge cache keyed by `snapshot_id` so report generation performs zero runtime external API calls.
2. **Database efficiency**: Index `reports(id)` UUIDs, store normalized workload + engine output in validated `jsonb`, and separate write-heavy `rate_limits` / budget ledger updates via atomic Postgres RPCs.
3. **Async side effects**: Keep report calculation synchronous and deterministic (<10ms), while offloading transactional emails (Resend) to a lightweight retry queue if volume warrants.
4. **LLM cost protection**: Enforce atomic pre-request budget reservations on `/api/intake` so traffic spikes fail gracefully to the zero-cost manual form without exceeding the daily budget.
