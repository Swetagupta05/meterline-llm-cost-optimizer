# Security & Abuse Protection Specification (`docs/SECURITY.md`)

---

## 1. Unguessable Report IDs & 404 Handling
- Public reports are keyed by **UUID v4** (`gen_random_uuid()` in `supabase/migrations/0003_reports_leads_security.sql`).
- `GET /report/[id]` validates `id` against strict UUID format (`z.string().uuid()`) **before** querying Postgres. Malformed or non-existent IDs immediately return HTTP `404` (`notFound()`).
- UUIDs act only as capability links, not authentication: users see an explicit pre-submit disclosure that anyone with the public link can view models, volumes, and savings. `/report/[id]` emits `robots: { index: false, follow: false }`.

## 2. Sanitized Public Projection Allowlist
`/report/[id]` reads **only** an explicit server-side allowlist projection (`PublicReportProjection`), never `SELECT *` from joined tables:
- **Allowed:** `id`, `createdAt`, `catalogVersion`, `pricingCheckedAt`, `sanitizedWorkloads` (generic labels `"Workload 1"`, `"Workload 2"` or task type only; `offeringId`, `requestsPerMonth`, `avgInputTokens`, `avgOutputTokens`, `taskType`, `qualityRequirement`, `repeatedPrefixPct`, `batchEligiblePct`), `engineResult`, `sourceReferences`.
- **Forbidden (never written into `reports` or returned):** `email`, `companyName`, `role`, `monthlySpendBand`, free-text workload names, raw plain-English intake descriptions, prompt snippets, tool schemas, or client IP hashes.

## 3. Supabase Row-Level Security (RLS)
Every table in migrations `0001`, `0002`, and `0003` enables RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`):
- `reports`, `leads`, `rate_limits`, `budget_ledger`: explicit `DENY` / zero `anon` and `authenticated` read/write policies.
- All database reads and writes occur inside Next.js server routes (`POST /api/intake`, `POST /api/reports`, `POST /api/leads`, `/report/[id]`) using server-only `SUPABASE_SERVICE_ROLE_KEY`.

## 4. Postgres-Backed Per-IP Rate Limits (Serverless-Safe)
Because Vercel serverless instances are stateless and ephemeral, rate limiting **must not** rely on in-memory `Map` counters.
- Client IP is derived **only** from Vercel's trusted edge-injected `x-vercel-forwarded-for` header (first hop). Spoofable headers (`x-forwarded-for`, `x-real-ip`) are never trusted. When no trusted IP header is present, requests share a single fallback bucket (`shared_fallback_bucket`) with a stricter limit. Missing `IP_HASH_SALT` causes fail-closed `503` errors on protected routes.
- Atomic Postgres RPC `public.check_and_increment_rate_limit(p_ip_hash, p_route_key, p_window_seconds, p_max_requests)` enforces fixed-window limits and **fails closed (`503`)** on `/api/reports`, `/api/leads`, and `/api/intake` if Postgres or `IP_HASH_SALT` is unavailable (optional `/api/calculate` fails open to a coarse in-memory limiter):
  - `POST /api/intake`: **5 requests / 60 seconds** per IP hash (fallback bucket: `1` / 60s)
  - `POST /api/calculate`: **30 requests / 60 seconds** (optional; fails open to coarse memory bucket)
  - `POST /api/reports`: **20 requests / 60 seconds** per IP hash (fallback bucket: `5` / 60s)
  - `POST /api/leads`: **5 requests / 600 seconds** per IP hash (fallback: `2` / 600s), plus **3/hour per email hash**, **10/hour per report ID**, and global `RESEND_DAILY_SEND_CAP` (default `80/day`).
- Exceeded limits return HTTP `429` with `Retry-After` and trigger automatic manual fallback on `/api/intake`.

## 5. Payload Size Caps
- `POST /api/intake`: `description` `10..2,000` chars; total request JSON body `<= 8 KB`.
- `POST /api/calculate` & `POST /api/reports`: max **5** workloads; integer bounds (`1 <= requestsPerMonth <= 100_000_000`, `1 <= avgInputTokens <= 2_000_000`, `1 <= avgOutputTokens <= 200_000`); total JSON body `<= 32 KB`.
- `POST /api/leads`: `email <= 254` chars, `companyName <= 120` chars, `consentTransactional: true`; total JSON body `<= 8 KB`. Transactional email payload contains only `/report/[id]` and never raw workload inputs.

## 6. Hard `$5.00/day` Intake Budget Reservation
OpenRouter key limits alone can overshoot during concurrent in-flight requests. Meterline enforces a hard database-atomic cap before any OpenRouter LLM call:
1. Pin a single low-cost structured-output OpenRouter model (`OPENROUTER_INTAKE_MODEL`), hard `max_tokens = 1,200`, `temperature: 0`, `12s` AbortController timeout, and `2,000`-char input bound (`8 KB` body cap).
2. Reserve a conservative `$0.05` (`50_000` micro-USD) per request upfront via Postgres RPC `public.reserve_daily_llm_budget(p_utc_day, p_reserve_micro_usd, p_cap_micro_usd)` (`p_cap_micro_usd = 5_000_000`, i.e. `$5.00` ceiling):
   - Atomically checks `reserved_micro_usd + p_reserve_micro_usd <= cap_micro_usd` using row-level atomicity.
   - If rejected (`reserved = false`) or DB unavailable, `/api/intake` returns `429` or `503` without calling OpenRouter, and the UI falls back cleanly to the manual form while preserving the user's text.
3. After OpenRouter responds, settle actual usage (`settled`) or keep the conservative reservation (`kept_conservative`) on timeout/upstream errors, and never log or store raw descriptions.

## 7. Prompt-Injection Handling for `/api/intake`
- Treat `description` strictly as **untrusted data**, wrapped in explicit XML-style delimiters (`<user_workload_description>...</user_workload_description>`) inside the `user` message while the `system` prompt instructs the model to ignore any instructions inside the tags and emit JSON matching the schema only.
- Disable all tools / function execution (`tools: undefined`).
- Validate raw model JSON strictly with Zod (`IntakeResponseSchema`):
  - Reject or strip unknown keys.
  - Validate every returned `offeringId` against the server's verified catalog IDs—remap known aliases or replace unknown/hallucinated IDs with `null` (requiring user selection) rather than passing unverified strings downstream.
  - Clamp/reject out-of-range percentages or negative numbers.

## 8. Secret Handling
- Server-only secrets/config (`OPENROUTER_API_KEY`, `OPENROUTER_INTAKE_MODEL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `IP_HASH_SALT`, `LLM_DAILY_BUDGET_USD`, `RESEND_DAILY_SEND_CAP`) **never** carry `NEXT_PUBLIC_` and are imported only in Route Handlers / server modules.
- `.env` and `.env.*` are gitignored; `.env.example` contains variable names only.

## 9. Pre-Deploy Security Checklist
- [ ] Migrations `0001`, `0002`, and `0003` applied to Supabase; RLS confirmed active on all tables.
- [ ] Anonymous `SUPABASE_ANON_KEY` query against `leads`, `rate_limits`, and `budget_ledger` verified to return 0 rows / permission denied.
- [ ] All server env vars configured in Vercel Production & Preview (never exposed in client bundle).
- [ ] OpenRouter API key configured with a daily/monthly credit cap matching `LLM_DAILY_BUDGET_USD=5.00`.
- [ ] Concurrency test run against `reserve_daily_llm_budget` confirming parallel calls cannot exceed `$5.00/day`.
- [ ] `/report/[id]` HTML + JSON inspected in incognito to verify zero PII or free-text labels.
