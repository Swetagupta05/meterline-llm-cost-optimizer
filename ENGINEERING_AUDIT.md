# Engineering Audit — Meterline LLM Cost Optimizer

**Audit Date:** 2026-12-20  
**Scope:** Full-stack engineering review of application routes, deterministic cost engine (`src/lib/engine/`), verified & Stage 01 catalogues (`src/lib/catalog/`, `src/lib/pricing/`), Postgres migrations (`0001`–`0005`), server stores (`src/lib/server/`), OpenRouter & Resend boundaries, performance baselines, and test suites.

---

## Baseline Measurements (Pre-Hardening)

- **`npm run lint` (`eslint .`):** `0` errors
- **`npm run typecheck` (`tsc --noEmit`):** `0` errors
- **`npm test` (`vitest run`):** `15` test files, `91` tests passed (`0` failed, `0` skipped)
- **`npm run build` (`next build`):** Compiled cleanly (`/` `16.7 kB` page / `143 kB` First Load JS; `/report/[id]` `2.32 kB` / `129 kB`; shared chunks `103 kB`)
- **In-process latency benchmark (`npx tsx`):**
  - `loadVerifiedCatalog()` cold Zod parse (19 models): `7.637 ms`
  - `loadVerifiedCatalog()` cached hit: `0.013 ms`
  - `computeReport()` 1-workload full optimization across 19 models: `7.467 ms`
- **`psql` / local Postgres / Docker CLI:** Not installed on host (`Get-Command psql` and `Get-Command docker` empty); live Supabase migrations `0001`–`0005` not applied here.

---

## Findings Matrix

| Area | Existing Implementation | Identified Risk | Evidence | Severity | Proposed Fix |
|---|---|---|---|---|---|
| **OpenRouter Billing Settlement** | `usage.cost` is converted via `Math.ceil(usageCost * 1_000_000)` and passed into `settleOrReleaseDailyBudget(...).catch(() => {})`. | If upstream OpenRouter returns `usage.cost > $50.00` (e.g. `99`), `settleOrReleaseDailyBudget` throws `BudgetValidationError` which is silently swallowed by `.catch(() => {})`, stranding the row in `status = 'reserved'` instead of settling conservatively. Also HTTP `400/401/403/429` collapse into generic `UPSTREAM_ERROR` without structured classification. | [openrouter-intake.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/openrouter-intake.ts#L257-L290), [intake/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/intake/route.ts#L218-L226) | **HIGH** | Validate `usage.cost` bounds (`0 <= cost <= 50.00`), ignore malformed/out-of-range upstream values with structured warning (`actualSpentMicroUsd` omitted so SQL settles conservatively to reserved amount), and classify `400`/`401`/`403`/`429`/`5xx`/`TIMEOUT` distinctly. |
| **HTTP Security & API Cache Headers** | `next.config.ts` sets `poweredByHeader: false` and `outputFileTracingIncludes` only. | Missing `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and explicit `Cache-Control: no-store` on `/api/*` responses. | [next.config.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/next.config.ts#L1-L12) | **HIGH** | Add defense-in-depth `headers()` config in `next.config.ts` for all routes and `no-store` for `/api/*`. |
| **API Content-Type & Redirect/Origin Hygiene** | API `POST` handlers call `request.text()` -> `JSON.parse()` directly without inspecting non-JSON `Content-Type` headers; `/api/leads` uses `process.env.NEXT_PUBLIC_APP_URL` via raw string replacement. | Requests with explicit wrong MIME types (e.g. `text/plain` or `multipart/form-data` form posts) reach JSON parsing; malformed `NEXT_PUBLIC_APP_URL` (e.g. missing scheme or bad host) can yield invalid email links in `/api/leads`. | [calculate/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/calculate/route.ts#L57-L81), [leads/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/leads/route.ts#L192-L196) | **MEDIUM** | Reject explicit non-JSON `Content-Type` (`415`) cleanly while remaining compatible with omitted `Content-Type`; validate `NEXT_PUBLIC_APP_URL` via `new URL()` restricting to `http:`/`https:`. |
| **In-Memory Fallback Limiter Growth** | `inMemoryBuckets` Map in `rate-limit.ts` inserts entries per key on `/api/calculate` DB fallback without eviction or capacity cap. | Under sustained spoofed-header traffic while DB is degraded, `inMemoryBuckets` can grow unboundedly in long-lived Node workers. | [rate-limit.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/server/rate-limit.ts#L177-L220) | **MEDIUM** | Prune expired buckets when size exceeds threshold and cap max tracked keys (`MAX_IN_MEMORY_BUCKETS = 5_000`) to prevent unbounded memory growth. |
| **Observability & Health States** | Routes use ad-hoc `console.error("...", err)` without request IDs, durations, or error categories; `/api/health` returns `{ ok, dbReachable, envConfigured }` only. | Printing raw `err` objects risks leaking unexpected driver details to server logs, lacks `requestId`/timing correlation, and conflates app readiness with dependency configuration readiness. | [health/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/health/route.ts#L10-L41), [reports/route.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/app/api/reports/route.ts#L124-L154) | **MEDIUM** | Add privacy-safe structured logger (`src/lib/server/logger.ts`) emitting sanitized fields (`requestId`, `route`, `operation`, `status`, `durationMs`, `errorCategory`) + `X-Request-Id` header, and extend `/api/health` with `appReady`, `status` state enum, and `optionalIntegrations` booleans. |
| **Cost Engine Edge-Case Regression Coverage** | `compute-report.ts` passes all `16` fixtures and `125` seeded differential fuzz scenarios (`BigInt` precision, gating, monotonicity). | No dedicated test cases explicitly assert `avgOutputTokens === 0`, equal-cost alternative retention, strictly-more-expensive alternative rejection, or incomplete-metadata (`maxOutputTokens: unknown`) candidate handling on `computeReport`. | [compute-report.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/engine/compute-report.ts#L517-L535), [invariants.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/engine/invariants.test.ts) | **LOW** | Add targeted regression tests in `tests/engine/invariants.test.ts` proving these guarantees without altering verified engine math. |
| **Live PostgreSQL & External Provider Verification** | Migrations `0001`–`0005` and [concurrency-test.sql](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/scripts/concurrency-test.sql) are prepared; tests use in-memory mutex simulation and mocked OpenRouter/Resend adapters. | Real PostgreSQL `FOR UPDATE` contention, `service_role` live RPC grants, live OpenRouter billing variance, and live Resend SPF/DKIM delivery are not executed against live services in this environment (`psql`/`docker`/live secrets unavailable). | [0005_budget_idempotency.sql](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/supabase/migrations/0005_budget_idempotency.sql), [stores.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/supabase/stores.test.ts) | **INFORMATIONAL** | Preserve as `NOT VERIFIED` live; keep safe deterministic SQL test harness and mocked failure suite clean until human-approved Supabase execution. |
| **Offline Dependency Vulnerability Scan** | `npm audit --omit=dev --json` cannot query npm registry inside offline sandbox. | Dependency CVE status is unverified locally without registry access. | `package-lock.json` | **INFORMATIONAL** | Record honestly as `NOT VERIFIED` in `SECURITY_REVIEW.md` and run `npm audit --omit=dev` in connected CI/local shell. |

---

## Prioritized Implementation Plan

1. **Cost Engine Regression Coverage (`Phase 2`):** Add unit/invariant tests for zero output tokens, equal-cost alternative, more-expensive alternative, small/decimal costs, and incomplete metadata handling while keeping engine formulas untouched.
2. **OpenRouter Billing & Error Safety (`Phase 4`):** Validate & bound `usage.cost` (`0 <= cost <= 50.00` USD), classify HTTP `400`/`401`/`403`/`429`/`5xx`/`TIMEOUT` failures distinctly, and eliminate silent settlement error swallowing in `POST /api/intake`.
3. **API Hardening & Security Headers (`Phase 4`):** Enforce safe `Content-Type` (`415` on non-JSON) and bounded `inMemoryBuckets` pruning (`rate-limit.ts`), validate `NEXT_PUBLIC_APP_URL` in `/api/leads`, and configure HTTP security + `Cache-Control: no-store` headers in `next.config.ts`.
4. **Structured Privacy-Safe Observability & Health States (`Phase 7`):** Create `src/lib/server/logger.ts`, wire safe structured logs + `X-Request-Id` across API routes without exposing prompts/emails/secrets/DB messages, and upgrade `/api/health` readiness state reporting.
5. **Failure & Resilience Testing + Reports (`Phases 8–10`):** Add tests covering all hardened paths (`400`/`401`/`403`/`429`/`500`, empty choice, malformed/oversized `usage.cost`, `415`, bucket eviction, health states, log scrubbing), re-measure performance/build metrics, and write final engineering reports.


---

## Follow-up Review — 2026-12-22

The findings above are the **historical pre-hardening audit**, not a list of defects that should be assumed to remain open. The current `main` branch was re-inspected against those findings.

| Historical finding | Current repository evidence | Status |
|---|---|---|
| OpenRouter usage-cost settlement could silently strand an invalid/out-of-range amount | `src/lib/server/openrouter-intake.ts` parses and bounds provider usage cost; `src/app/api/intake/route.ts` selects conservative settlement when usage cost is missing/invalid and records structured failure categories. | **RESOLVED IN CODE; live billing still unverified** |
| Missing HTTP security and API cache headers | `next.config.ts` now sets security headers and `Cache-Control: no-store` for API routes. | **RESOLVED IN CODE** |
| Wrong content type and unbounded request parsing | Shared bounded JSON parsing is used by API handlers; intake explicitly returns `415` for unsupported content type. | **RESOLVED IN CODE** |
| In-memory fallback limiter could grow without bound | `src/lib/server/rate-limit.ts` defines `MAX_IN_MEMORY_BUCKETS = 5_000` and bounds the fallback map. | **RESOLVED IN CODE; not a substitute for shared Postgres limits** |
| Unstructured logs and missing request correlation | `src/lib/server/logger.ts` is used by health, intake, calculate, reports, and leads routes; responses attach request IDs. | **RESOLVED IN CODE** |
| Regression coverage for edge cases | `tests/engine/invariants.test.ts` now covers the 16 deterministic fixtures, boundary invariants, and differential fuzz scenarios documented in `TESTS.md`. | **AUTOMATED COVERAGE PRESENT; four hand-check scenarios remain marked for independent manual verification** |
| Live Postgres concurrency, RPC grants, OpenRouter billing, and Resend delivery | SQL runbooks and mocked tests exist, but the production health probe still reported `dbReachable: false`; OpenRouter and Resend were not configured in the observed deployment. | **BLOCKED / NOT VERIFIED LIVE** |
| Dependency vulnerability status | Connected CI reported zero vulnerabilities in the recorded `npm audit` checks; repeat the audit when dependency versions change. | **PASS AT LAST RECORDED AUDIT; RECHECK ON DEPENDENCY CHANGE** |

### Current release blockers

1. Apply and verify Supabase migrations `0001`–`0005` against the intended production project, then run the RLS, RPC privilege, and parallel reservation checks in `scripts/concurrency-test.sql`.
2. Configure the dedicated OpenRouter key, allowlisted intake model, and provider-side hard credit limit; test actual usage settlement.
3. Configure Resend with a verified sender and confirm receipt of a real link-only report email.
4. Re-run production smoke tests and confirm `GET /api/health` returns `200` with `dbReachable: true`.
5. Complete mobile Lighthouse audits and capture real screenshots/demo video.
6. Complete the three genuine customer interviews and the developer-authored retrospective/build-log fields.

**Interpretation:** Passing local tests and CI establish code-level evidence. They do not establish live database permissions, provider billing, email delivery, or production load capacity. Keep these claims separate in recruiter-facing material.
