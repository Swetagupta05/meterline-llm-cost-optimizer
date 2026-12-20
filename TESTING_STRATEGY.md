# Testing Strategy — Meterline LLM Cost Optimizer

**Command:** `npm test` (`vitest run`) — **15 test files, 94 automated tests passing (`0` skipped)** cleanly with no `.env.local` required.

---

## 1. Layered Test Architecture

| Layer | Purpose & Coverage | Verification Status | Evidence |
|---|---|---|---|
| **1. Cost Engine & Rational Differential Fuzzing** | Verifies all `16` spec fixtures, `BigInt` (`10^-48`) math, `0` requests / `0` input / `0` output tokens, tiny sub-cent bounds, equal-cost & strictly-more-expensive candidate safety, incomplete metadata, `shortContextMaxInputTokens`, `validUntilAppliesTo` expiry, and **125 seeded differential trials** comparing `computeReport()` against independent rational `scripts/reference-calc.ts`. | **VERIFIED LOCALLY** | [tests/engine/invariants.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/engine/invariants.test.ts) (`11` tests) |
| **2. Catalogue & Verified Pricing Schema** | Verifies decimal string normalization, bounded exponents, underflow safety, `unknown` vs `$0`, duplicate JSON key checks, and Stage 01 OpenRouter CLI snapshot preservation on API outages. | **VERIFIED LOCALLY** | `tests/catalog/*` (`21` tests), `tests/pricing/verified-catalog.test.ts` (`6` tests) |
| **3. API Security, Validation & Leads** | Tests `x-vercel-forwarded-for` strict IP extraction, `415` non-JSON rejection, bounded `inMemoryBuckets`, `NEXT_PUBLIC_APP_URL` validation, `/api/calculate` fail-open vs `/api/reports` fail-closed + tampered-total ignoring, `/api/leads` email/report/daily caps & retry-on-failed-email, and `/api/health` readiness states. | **VERIFIED LOCALLY / MOCKED STORES** | [tests/workloads/validation.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/workloads/validation.test.ts) (`10` tests) |
| **4. OpenRouter Intake & Billing Guard** | Tests `resolveVerifiedIntakeModelPolicy` fail-closed checks, `.strict()` schema bounds, XML prompt-injection isolation, `400`/`401`/`403`/`429`/`500`/empty/timeout/oversized `usage.cost` fetch paths, zero raw-prompt logging, and budget reserve/settle transitions. | **MOCKED HTTP / BUDGET** | [tests/intake/intake.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/intake/intake.test.ts) (`12` tests) |
| **5. Supabase Admin & Budget Concurrency Simulator** | Tests lazy env validation & client-bundle isolation (`admin.test.ts`), mocked DB errors/network failures across all 5 stores, and promise-mutex simulated `0005` transitions (`stores.test.ts`: duplicate reservation IDs, amount mismatch, lost ACK retry, terminal reuse, overrun accounting, `$5.00` cap). | **MOCKED / SIMULATED ONLY** | [tests/supabase/admin.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/supabase/admin.test.ts) (`6` tests), [tests/supabase/stores.test.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/supabase/stores.test.ts) (`10` tests) |
| **6. React UI, Reload Persistence & Dynamic OG** | jsdom tests for max-5 workload cap, zero validation, `localStorage` reload hydration without clobbering, `batchEligiblePct < existingBatchPct` prompt, threshold CTA states (`>= $1,000/mo` & `< $50/mo`), public allowlist key scan, `LeadCaptureForm` honest failure, and PNG `opengraph-image.tsx` + metadata output. | **VERIFIED LOCALLY (jsdom)** | `tests/ui/*` (`10` tests), [tests/reports/snapshot-and-leads.test.tsx](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/tests/reports/snapshot-and-leads.test.tsx) (`5` tests) |
| **7. Live Postgres & Deployed Endpoint Verification** | Real SQL RLS (`anon`/`authenticated`), `service_role` RPC grant checks, parallel 10-connection `$5.00/day` race SQL, and live deployed HTTP checks per `docs/LIVE_CHECKLIST.md`. | **NOT VERIFIED LIVE** | [scripts/concurrency-test.sql](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/scripts/concurrency-test.sql), [docs/LIVE_CHECKLIST.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/docs/LIVE_CHECKLIST.md) |

---

## 2. Explicit Testing Boundaries

- Mocked RPC & promise-mutex simulator tests prove TypeScript logic and SQL contract equivalence cleanly in CI **without** claiming real PostgreSQL row-lock concurrency (`FOR UPDATE`), real Resend inbox delivery, or real OpenRouter router billing.
- CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` in an environment free of `.env.local` and live paid API credentials.
