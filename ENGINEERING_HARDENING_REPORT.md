# Engineering Hardening Report — Meterline LLM Cost Optimizer

**Date:** 2026-12-20  
**Scope:** Engineering-hardening completion across cost math, PostgreSQL ledger invariants, API security, OpenRouter billing safety, catalogue integrity, performance, reliability, observability, and testing.

---

## A. Architecture Summary

Meterline runs as a Next.js 15 App Router + strict TypeScript application backed by four clear runtime boundaries:
1. **Browser UI (`src/components/meterline/`):** Landing hero, AI plain-English intake (`IntakeExtractor`), manual 1–5 workload editor (`WorkloadEditor` with `localStorage` draft persistence), live editable `AssumptionsPanel`, and `ResultsDashboard` running `computeReport()` **in-process** with zero external dependencies.
2. **Deterministic Cost Engine (`src/lib/engine/`):** Pure `BigInt` (`10^-42` / `10^-48 USD`) calculation module with fixed 5-lever order, requirement gating, short-context limits, runtime `validUntilAppliesTo` expiry, low-traffic cache thresholds, and non-stacking defaults.
3. **Server API Layer (`src/app/api/*`):** Stateless Zod-validated Route Handlers with bounded JSON parsing (`src/lib/server/http.ts`), structured privacy-safe logging (`src/lib/server/logger.ts`), Postgres-backed rate limiting, and server-only keys (`OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `IP_HASH_SALT`).
4. **PostgreSQL Persistence (`supabase/migrations/0001`–`0005`):** Catalogue snapshot schema (`0001`–`0002`), immutable reports/leads/rate-limits/ledger (`0003`), `service_role` RPC grants (`0004`), and UUID-idempotent budget reservations (`0005`).

---

## B. Cost-Engine Correctness & Financial Invariants

- **Arithmetic & Rounding:** All intermediate money values scale to `10^-42 USD` (per-pool) and `10^-48 USD` (aggregation/lever diffs) using `BigInt`, rounded half-up to integer micro-USD at report fields and to USD cents strictly at UI display strings (`formatMicroUsd`).
- **Non-Double-Counting Fixed Order:** `existing baseline -> routing partition -> model downgrade -> prompt caching -> batch pricing -> Meterline 20% commitment`. Existing cache and batch usage are excluded from new savings (`minBigInt` ensures no lever increases spend).
- **Recommendation Safety:** Candidate primary selection (`cCost42 < primaryBestFullCost42`) requires strictly lower list cost than the current effective baseline; equal-cost or more expensive alternatives retain `currentModelId`. Missing/expired/incomplete capabilities trigger explicit exclusion codes (`BASELINE_UNKNOWN_PRICING`, `long_context_pricing_unverified`, `EXCLUDED_UNKNOWN_*`, etc.).
- **Added Coverage:** Added regression assertions in [tests/engine/invariants.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/engine/invariants.test.ts) covering `avgOutputTokens === 0`, sub-cent tiny workloads, equal-cost / strictly-more-expensive candidates, incomplete metadata (`unknown` context / exceeded max output), and deterministic output equality.

---

## C. Database & Budget Ledger Reliability

- **Verified SQL/TS Invariants ([0005_budget_idempotency.sql](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/supabase/migrations/0005_budget_idempotency.sql) & [budget-ledger.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/budget-ledger.ts)):**
  - `MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD = 100_000` (`$0.10/call`).
  - `DEFAULT_DAILY_BUDGET_CAP_MICRO_USD = 5_000_000` (`$5.00/day` hard ceiling).
  - `MAX_SINGLE_SETTLEMENT_MICRO_USD = 50_000_000` (`$50.00` ceiling enforced in both TS and Postgres).
  - `budget_ledger.reserved_micro_usd` tracks outstanding `'reserved'`/`'kept_conservative'` rows; `spent_micro_usd` tracks cumulative `'settled'` actual expenditure (without clamping overruns).
  - New reservations enforce `spent_micro_usd + reserved_micro_usd + new <= cap_micro_usd`; terminal UUID reuse returns `reserved = false, already_exists = true`; consistent lock order (`budget_ledger` before `budget_reservations`) prevents deadlocks.
- **Live PostgreSQL Status (`NOT VERIFIED`):** Local host lacks `psql`/`docker`, and live Supabase migrations `0001`–`0005` await human approval. In-memory promise-mutex simulation proves TypeScript/SQL state-transition semantics only; live concurrency & RLS verification must follow [scripts/concurrency-test.sql](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/scripts/concurrency-test.sql) & [docs/DEPLOY.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/docs/DEPLOY.md).

---

## D. Catalogue Integrity Summary (`data/pricing/verified-catalog.json`)

Measured directly from repository dataset (`schemaVersion: "2.0"`, `generatedAt: 2026-12-17T17:45:00.000Z`):
- **Offerings / Distinct Canonical Models:** `19` offerings across `19` canonical entries
- **Verified Offerings vs. Unverified Offerings:** `11` verified, `8` unverified (Mistral/Groq/Together partial fields tracked in [docs/PRICING_GAPS.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/docs/PRICING_GAPS.md))
- **Base Input/Output Pricing:** `18` priced, `1` missing (`groq::meta-llama/llama-3.3-70b-versatile` `"Contact Sales"` -> `null`)
- **Expiring Promotional Entries (`validUntil` set):** `2` (`gemini-4-carbon`, `gemini-4-hydrogen` at `2027-01-12`; `0` expired as of `2026-12-20`)
- **Entries with Unknown Capabilities or Partial Fields:** `8`
- **Host Coverage:** `openai: 3`, `anthropic: 3`, `google: 3`, `mistral: 3`, `deepseek: 2`, `groq: 3`, `together: 2`

---

## E. Key Hardening Changes Shipped Today

1. **OpenRouter Billing Settlement Fix (`HIGH`):** Bounded & validated `usage.cost` (`0 <= cost <= $50.00`) in [openrouter-intake.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/openrouter-intake.ts) (`parseOpenRouterUsageCostMicroUsd`) so corrupted/oversized upstream costs never throw `BudgetValidationError` inside a swallowed catch and strand rows in `'reserved'`; instead they fall back to conservative reservation settlement with structured warnings. Classified HTTP `400`/`401`/`403`/`429`/`5xx`/`TIMEOUT` explicitly.
2. **HTTP Security & Caching Headers (`HIGH`):** Configured `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `/api/*` `Cache-Control: no-store` in [next.config.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/next.config.ts).
3. **Request Hygiene & Bounded Memory (`MEDIUM`):** Created [http.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/http.ts) (`415` on explicit non-JSON `Content-Type`, safe `resolveSafeAppOrigin` URL scheme check) and bounded `inMemoryBuckets` (`MAX_IN_MEMORY_BUCKETS = 5_000`) in [rate-limit.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/rate-limit.ts).
4. **Structured Observability & Health States (`MEDIUM`):** Created [logger.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/logger.ts) (`X-Request-Id`, `durationMs`, `errorCategory`, `providerCategory`, `reservationId` — zero raw emails/prompts/secrets) and extended [health/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/health/route.ts) with `appReady` and `status` (`ready` vs `degraded_config` vs `degraded_dependencies`).

---

## F. Changed Files Summary (Current Hardening Pass)

- Added: [ENGINEERING_AUDIT.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/ENGINEERING_AUDIT.md), [ENGINEERING_HARDENING_REPORT.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/ENGINEERING_HARDENING_REPORT.md), [PERFORMANCE_REPORT.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/PERFORMANCE_REPORT.md), [SECURITY_REVIEW.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/SECURITY_REVIEW.md), [TESTING_STRATEGY.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/TESTING_STRATEGY.md), [src/lib/server/logger.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/logger.ts), [src/lib/server/http.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/http.ts)
- Modified: [next.config.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/next.config.ts), [src/lib/server/openrouter-intake.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/openrouter-intake.ts), [src/lib/server/rate-limit.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/rate-limit.ts), [src/app/api/intake/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/intake/route.ts), [src/app/api/calculate/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/calculate/route.ts), [src/app/api/reports/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/reports/route.ts), [src/app/api/leads/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/leads/route.ts), [src/app/api/health/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/health/route.ts), [tests/engine/invariants.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/engine/invariants.test.ts), [tests/intake/intake.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/intake/intake.test.ts), [tests/workloads/validation.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/workloads/validation.test.ts), [TESTS.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/TESTS.md), [BUILD_LOG.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/BUILD_LOG.md)

---

## G. Remaining Blockers Requiring Human Action / Credentials

1. Applying migrations `0001`–`0005` cleanly in Supabase and executing live PostgreSQL verification (`scripts/concurrency-test.sql`).
2. Running live HTTP smoke checks against deployed Vercel + OpenRouter (with hard credit cap) + Resend (verified domain) per `docs/LIVE_CHECKLIST.md`.
3. Offline `npm audit --omit=dev` (blocked inside networkless sandbox) + mobile Lighthouse measurements (`Perf >= 85`, `A11y >= 90`, `BP >= 90`) on live deployment.
4. Human deliverables (`CUSTOMER_CONVERSATIONS.md`, `RETRO.md`, real `BUILD_LOG.md` hours, screenshots/demo video, commit/push approval).

---

## H. Realistic Engineering Score Card (Evidence-Backed)

- **Mathematical correctness (19 / 20):** Deterministic `10^-48 USD` `BigInt` math, 16 fixtures, `125` differential fuzz trials, monotonicity & gating proven; `-1` until user completes manual verification of 4 flagged hand fixtures in `TESTS.md`.
- **Backend & database reliability (16 / 20):** Strong SQL/TS idempotency (`0005`), consistent lock order, bounded retries, conservative fallback; `-4` because real PostgreSQL `FOR UPDATE` contention and live Supabase RPC calls are `NOT VERIFIED` here.
- **Security (13 / 15):** Server-only secrets, trusted `x-vercel-forwarded-for`, bounded `inMemoryBuckets`, `415`/byte caps, HTTP security headers, `projectPublicReport` allowlist, OpenRouter billing cap; `-2` for offline unverified `npm audit` and live RLS/CSP checks.
- **Architecture & maintainability (14 / 15):** Clean engine/AI/API/UI boundaries, strict TypeScript, minimal dependencies (`7` runtime deps).
- **Performance (8 / 10):** Sub-8ms cold catalog parse & compute, cached catalog `0.013 ms`, lean `143 kB` / `129 kB` Next.js bundles; `-2` pending live Lighthouse & P95 production latency telemetry.
- **Testing quality (9 / 10):** `94` automated tests across 15 files including differential fuzzing, failure/http/DOM tests; `-1` until live Postgres & provider smoke tests pass.
- **Observability & operational readiness (8 / 10):** Structured zero-PII logging + `X-Request-Id`, readiness-separated `/api/health`, ordered runbook & smoke scripts; `-2` pending live dashboard/alert verification.
- **Total Honest Score:** **87 / 100** (strong local/architectural engineering foundation; remaining points explicitly held back until live Supabase, Resend, OpenRouter, `npm audit`, and Lighthouse verification complete).


---

## G. Latest CI Verification (2026-12-22)

The latest main-branch commit verified at this update, `48321deed279d1bf2009b29065360a46a149a724`, passed GitHub Actions CI run [#39](https://github.com/Swetagupta05/meterline-llm-cost-optimizer/actions/runs/50909280291). This run re-executed dependency installation, lint, TypeScript, tests, and the production build after the documentation updates. The latest detailed test/build measurements remain from run #36 on application-code commit `78c1cff`; the later commit changed documentation only.

Verified workflow steps:
- `npm ci` — passed
- `npm run lint` — passed
- `npm run typecheck` — passed
- `npm test` — 17 test files and 103 tests passed
- `npm run build` — passed; Next.js production compilation completed in 8.1 seconds

The latest CI build reported `/` at 20.8 kB / 168 kB First Load JS and `/report/[id]` at 2.64 kB / 150 kB First Load JS. See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) for the complete route table.

**Scope limitation:** This CI run does not execute live Supabase migrations/RLS/concurrency checks, provider-side OpenRouter credit-cap verification, Resend delivery, Vercel production smoke tests, or mobile Lighthouse. Those remain explicitly NOT VERIFIED until performed against the real external accounts and deployed site.
