# Deployment Guide & Ordered Migration Runbook (`docs/DEPLOY.md`)

**Target Platform:** Vercel (`vercel.json` configured for Next.js App Router) + Supabase Postgres + Resend + OpenRouter.

---

## 1. Required Vercel Environment Variables (Names Only — Never Commit Values)

Set all 12 variables in Vercel Project Settings -> Environment Variables.

- **Important:** Do **not** only configure the public URL row—existing server stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, and `health.ts`) explicitly require `SUPABASE_URL` on the server.
- **Must NOT be `NEXT_PUBLIC_*`:** every variable in the **Server-Only Variables** table (9 variables) must never carry the `NEXT_PUBLIC_` prefix.
- **Client-safe `NEXT_PUBLIC_*`:** only the 3 variables in the **Client-Safe Public Variables** table belong in browser-exposed config.

### Server-Only Variables (NEVER prefix with `NEXT_PUBLIC_`)
| Variable | Purpose & Requirement Notes |
|---|---|
| `SUPABASE_URL` | Server-side Supabase project URL **explicitly required** by existing stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, `health.ts`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server key bypassing RLS inside Route Handlers (accepts legacy `service_role` JWT or newer `sb_secret_...` secret key) |
| `IP_HASH_SALT` | Random high-entropy server-only salt used for SHA-256 hashing client IPs in Postgres `rate_limits` |
| `RESEND_API_KEY` | Transactional email API key for `POST /api/leads` |
| `EMAIL_FROM` | Verified Resend sender email address for transactional report links |
| `RESEND_DAILY_SEND_CAP` | Daily UTC transactional email cap (default `80`, well under Resend free daily limits) |
| `OPENROUTER_API_KEY` | Dedicated server-only OpenRouter key for `POST /api/intake` (app remains usable manually if unset) |
| `OPENROUTER_INTAKE_MODEL` | Pinned verified OpenRouter intake model slug (`openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`, `deepseek/deepseek-v4.1-flash-1017`, or `google/gemini-3.5-flash-lite`) |
| `LLM_DAILY_BUDGET_USD` | Hard UTC daily global LLM spend safety ceiling in USD (`5.00` max enforced) |

### Client-Safe Public Variables
| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client-safe Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon/publishable key (accepts `anon` JWT or `sb_publishable_...`; RLS denies all private tables) |
| `NEXT_PUBLIC_APP_URL` | Deployed canonical base URL (e.g. `https://meterline.vercel.app`) for `/report/[id]` links & Open Graph metadata |

---

## 2. Safe Ordered Supabase Migration Runbook (Human-Approved Execution Only)

> **Important:** Do **not** auto-apply migrations without explicit human review. Migrations `0001`–`0004` are frozen; additive hardening lives in `0005`.

1. **Confirm Project & Environment:**
   - Verify target Supabase project ref and backup/branch snapshot status in the Supabase dashboard.
   - Confirm no conflicting un-tracked schema exists in `public`.
2. **Confirm Migration Dependencies & Order:**
   - `0001_stage01_catalog.sql`: creates Stage 01 catalogue & staging tables (`catalog_snapshots`, `canonical_models`, `model_offerings`, `pricing_rules`, `benchmark_results`, `prompt_guidelines`, `staging_import_runs`).
   - `0002_catalog_schema_alignment.sql`: depends on `0001`; adds multi-tier offering columns, index alignment, and non-token pricing columns.
   - `0003_reports_leads_security.sql`: creates `reports`, `leads`, `rate_limits`, `budget_ledger`, RLS deny policies, `check_and_increment_rate_limit`, and `reserve_daily_llm_budget`.
   - `0004_rpc_service_role_grants.sql`: depends on `0003`; explicitly revokes `PUBLIC`/`anon`/`authenticated` `EXECUTE` and grants `service_role` `EXECUTE` on `0003` RPCs.
   - `0005_budget_idempotency.sql`: depends on `0003` `budget_ledger`; adds `budget_reservations`, `reserve_daily_llm_budget_v2`, and `settle_or_release_daily_budget` with separated `reserved_micro_usd` + `spent_micro_usd` accounting, `(v_spent + v_reserved + new) <= cap` enforcement, `$50.00` SQL settlement ceiling, `NULL` rejection, and `service_role`-only grants.
3. **Apply Migrations Strictly in Numeric Order (`0001 -> 0002 -> 0003 -> 0004 -> 0005`):**
   - Run each migration file sequentially in Supabase SQL Editor or `supabase db push` / `psql` and confirm exit/execution succeeds before proceeding to the next file.
4. **Verify `service_role` RPC Privileges (`Part A2` of `scripts/concurrency-test.sql`):**
   - Confirm `has_function_privilege` returns `false` across `public`, `anon`, and `authenticated` for all 4 RPCs.
   - Confirm `service_role` returns `true` for `check_and_increment_rate_limit`, `reserve_daily_llm_budget_v2`, and `settle_or_release_daily_budget`, and **`false`** for legacy `reserve_daily_llm_budget` (revoked in `0005` so no caller can bypass separated `spent + reserved` accounting or UUID idempotency).
5. **Verify RLS Against Non-Empty Tables (`Part A3` + `Part B1` of `scripts/concurrency-test.sql`):**
   - Run `Part A3` (seeds synthetic `'2099-01-03'` probe rows across `budget_ledger`/`budget_reservations` before cleaning up) and verify `anon` and `authenticated` receive `42501 permission denied` or `count = 0` across all 12 tables.
   - Confirm via live PostgREST `curl` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`Part B1`) that seeded rows in `reports`, `leads`, `rate_limits`, `budget_ledger`, and `budget_reservations` are hidden (`[]` or `401/403`).
6. **Verify Live Endpoints (Manual HTTP / Browser Smoke Checks):**
   - Using `curl` and a clean/incognito browser against the deployed `BASE_URL`, verify:
     - `GET /api/health` returns `200` with `ok: true`, `appReady: true`, `status: "ready"`, and `dbReachable: true` (booleans only).
     - `POST /api/calculate` returns `200` for a valid workload payload and `400` for invalid inputs.
     - `POST /api/reports` creates a UUID v4 snapshot (`201`), `GET /report/<id>` renders `200` with sanitized labels & dynamic Open Graph/X tags, and a random UUID returns `404`.
     - Submitting a lead on `/report/<id>` (`POST /api/leads`) saves to `public.leads` and sends a link-only Resend email.
7. **Verify Concurrency & Idempotency (`Part A4` + `Part B2` of `scripts/concurrency-test.sql`):**
   - Execute `Part A4` inside a rolled-back `SET LOCAL ROLE service_role` transaction to confirm `reserve_v2`, duplicate retry, terminal UUID rejection (`reserved = false`), overrun tracking, `released`, `kept_conservative`, and `$5.00` cap enforcement.
   - Execute `Part B2` from a local Node script firing 10 concurrent REST RPC calls near the `$5.00/day` cap (`4_750_000` pre-reserved + `10 × 50_000`) and verify `(spent_micro_usd + reserved_micro_usd) === 5_000_000` afterwards before deleting synthetic `'2099-01-02'` test rows.
8. **Rollback / Recovery Approach:**
   - Migrations `0001`–`0005` are additive and isolated; never run destructive `DROP TABLE` against production data. If a defect is found after applying `0005`, deploy a forward additive `0006` migration (or temporarily unset `OPENROUTER_API_KEY` on Vercel so `/api/intake` cleanly disables itself while the rest of the app stays 100% functional). Clean up only synthetic test rows keyed to `'2099-01-*'` or `'sql-smoke-ip-hash'`.

---

## 3. OpenRouter & Resend Setup Steps
1. **Dedicated OpenRouter key with hard credit cap:**
   - Create a dedicated OpenRouter key for Meterline and configure a hard daily/monthly credit limit matching `$5.00/day` in OpenRouter Key Settings.
   - Set `OPENROUTER_INTAKE_MODEL` strictly to one of the allowlisted verified models (`openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`, `deepseek/deepseek-v4.1-flash-1017`, or `google/gemini-3.5-flash-lite`); other models fail closed (`503 AI_INTAKE_MISCONFIGURED`).
2. **Verified Resend domain:**
   - Configure SPF/DKIM DNS records for your verified sending domain and set `EMAIL_FROM` + `RESEND_API_KEY` + `RESEND_DAILY_SEND_CAP=80` in Vercel.

---

## 4. Vercel Deployment & Post-Deploy Checks
1. Configure all 12 environment variables in Vercel (`vercel.json` is included).
2. Deploy `main` and verify `GET /api/health` returns HTTP `200` with all expected booleans `true` and zero leaked values/hostnames.
3. Run mobile Lighthouse on `/`, main workspace flow, and a saved `/report/[id]` URL (`Performance >= 85`, `Accessibility >= 90`, `Best Practices >= 90`) and record real scores in `docs/LIVE_CHECKLIST.md`.
