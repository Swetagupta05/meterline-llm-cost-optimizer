# Live Credentials & Production Verification Checklist (`docs/LIVE_CHECKLIST.md`)

Everything below requires live external credentials (**Supabase**, **Resend**, **OpenRouter**, **Vercel**) that cannot run inside offline unit tests. Record real `PASS` or `FAIL` results on each step before final submission.

---

## 1. Supabase Database & Row-Level Security

| Check | Command / Verification Action | Result | Notes |
|---|---|---|---|
| Migrations `0001`–`0003` applied | Apply `supabase/migrations/0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`, `0003_reports_leads_security.sql` in Supabase SQL Editor / CLI | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `reports` | Query `REST /rest/v1/reports?select=*` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` (`apikey` + `Bearer`) -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `leads` | Query `REST /rest/v1/leads?select=*` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `rate_limits` | Query `REST /rest/v1/rate_limits?select=*` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `budget_ledger` | Query `REST /rest/v1/budget_ledger?select=*` using `NEXT_PUBLIC_SUPABASE_ANON_KEY` -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| RPC `check_and_increment_rate_limit` smoke check | Call RPC `5+` times with same `p_ip_hash` + `p_route_key = 'intake'` -> confirm requests `1..5` return `allowed=true` and `6` returns `allowed=false` | `[ ] PASS  [ ] FAIL` | |
| RPC `reserve_daily_llm_budget` concurrency check (10 concurrent calls near `$5.00` cap) | Pre-seed today's `utc_day` near cap (`4_850_000` microUSD) or run 10 concurrent `Promise.all` RPC calls (`50_000` each) -> confirm `<= 3` succeed and `total_reserved_micro_usd <= 5_000_000` | `[ ] PASS  [ ] FAIL` | |

---

## 2. OpenRouter Credentials & `/api/intake`

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| OpenRouter hard credit limit configured | Set a hard monthly/daily dollar credit limit on the OpenRouter API key matching `$5.00/day` safety threshold | `[ ] PASS  [ ] FAIL` | |
| Pinned intake model configured | Set server-only `OPENROUTER_API_KEY` and `OPENROUTER_INTAKE_MODEL` (never `NEXT_PUBLIC_*`) | `[ ] PASS  [ ] FAIL` | |
| Live `POST /api/intake` happy path | Submit a plain-English multi-workload prompt -> verify pre-fill shows `AI-drafted, please check` markers and does not auto-calculate until clicked | `[ ] PASS  [ ] FAIL` | |
| Client bundle key scan | Inspect browser DevTools Network/Sources -> confirm `OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `IP_HASH_SALT` never appear in JS bundles | `[ ] PASS  [ ] FAIL` | |

---

## 3. Resend Email Delivery & Lead Capture

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| Resend sending domain verified | Verify SPF/DKIM records for `EMAIL_FROM` domain in Resend dashboard | `[ ] PASS  [ ] FAIL` | |
| Daily email cap env set | Configure `RESEND_DAILY_SEND_CAP` (e.g. `80`, well under Resend free daily tier) | `[ ] PASS  [ ] FAIL` | |
| Live email delivery test | Save a `/report/[id]` snapshot, submit Lead Capture form to an external inbox -> confirm delivery + email contains ONLY report link (no raw workload volumes/prompts) | `[ ] PASS  [ ] FAIL` | |
| Duplicate lead / per-email 3/hr guard | Confirm `429` after 3 distinct submissions/hour per email or clean retry when prior row had `email_status='failed'` | `[ ] PASS  [ ] FAIL` | |

---

## 4. Vercel Deployment & Public Report Sanity

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| All production env vars set | Set `OPENROUTER_API_KEY`, `OPENROUTER_INTAKE_MODEL`, `LLM_DAILY_BUDGET_USD`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_DAILY_SEND_CAP`, `IP_HASH_SALT`, `NEXT_PUBLIC_APP_URL` in Vercel | `[ ] PASS  [ ] FAIL` | |
| `GET /api/health` production check | Visit `https://<app>/api/health` -> confirm HTTP `200`, `databaseReachable: true`, all expected `envConfigured` booleans `true`, and zero values/hostnames leaked | `[ ] PASS  [ ] FAIL` | |
| Static catalog availability on serverless | Compute a report on deployed Vercel site -> confirm all 19 verified models load via static import | `[ ] PASS  [ ] FAIL` | |
| Incognito `/report/[id]` privacy audit | Open saved `/report/[id]` in incognito -> verify generic labels (`Workload 1`), stored assumptions, checkedAt dates, `noindex`, and `404` on invalid/unknown UUID | `[ ] PASS  [ ] FAIL` | |
