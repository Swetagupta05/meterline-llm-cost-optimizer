# Live Credentials & Production Verification Checklist (`docs/LIVE_CHECKLIST.md`)

Everything below requires live external credentials (**Supabase**, **Resend**, **OpenRouter**, **Vercel**) that cannot run inside offline unit tests. Record real `PASS` or `FAIL` results on each step before final submission.

---

## 1. Required Vercel Environment Variables (Each Listed Once)

- **Must NOT be `NEXT_PUBLIC_*`:** all 9 server-only variables marked **"Server-only"** in the table below must never carry the `NEXT_PUBLIC_` prefix.
- **Supabase URL rule:** existing REST stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, `health.ts`) explicitly require the server-side Supabase URL row below, not only the client-safe public Supabase URL variable.
- **Client-safe `NEXT_PUBLIC_*`:** only the 3 rows marked **"Client-safe public"** below belong in browser-accessible config.

| Environment Variable | Classification | Verification Check | Result |
|---|---|---|---|
| `SUPABASE_URL` *(listed once)* | Server-only (required by existing stores, not only the public URL) | Set project URL in Vercel Production & Preview | `[ ] PASS  [ ] FAIL` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set legacy `service_role` JWT or newer `sb_secret_...` key | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_SUPABASE_URL` | Client-safe public | Set Supabase project URL | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client-safe public | Set `anon` JWT or `sb_publishable_...` key (RLS blocks private tables) | `[ ] PASS  [ ] FAIL` |
| `IP_HASH_SALT` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set random high-entropy salt for rate-limit IP hashing | `[ ] PASS  [ ] FAIL` |
| `RESEND_API_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set Resend sending API key | `[ ] PASS  [ ] FAIL` |
| `EMAIL_FROM` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set verified Resend sender address | `[ ] PASS  [ ] FAIL` |
| `RESEND_DAILY_SEND_CAP` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set daily email send cap (e.g. `80`, under Resend free limit) | `[ ] PASS  [ ] FAIL` |
| `OPENROUTER_API_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set dedicated OpenRouter key with hard credit cap | `[ ] PASS  [ ] FAIL` |
| `OPENROUTER_INTAKE_MODEL` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set pinned structured-output OpenRouter model ID | `[ ] PASS  [ ] FAIL` |
| `LLM_DAILY_BUDGET_USD` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set `5.00` hard daily global intake ceiling | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_APP_URL` | Client-safe public | Set canonical production URL (`https://...vercel.app`) | `[ ] PASS  [ ] FAIL` |

---

## 2. Supabase Database & Row-Level Security

| Check | Command / Verification Action | Result | Notes |
|---|---|---|---|
| Migrations `0001`–`0003` applied | Apply `supabase/migrations/0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`, `0003_reports_leads_security.sql` in Supabase SQL Editor / CLI | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `reports` | Query `REST /rest/v1/reports?select=*` using the public anon/publishable key (`apikey` + `Bearer`) -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `leads` | Query `REST /rest/v1/leads?select=*` using the public anon/publishable key -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `rate_limits` | Query `REST /rest/v1/rate_limits?select=*` using the public anon/publishable key -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| Anon-key access denied on `budget_ledger` | Query `REST /rest/v1/budget_ledger?select=*` using the public anon/publishable key -> confirm `0` rows or permission denied | `[ ] PASS  [ ] FAIL` | |
| RPC `check_and_increment_rate_limit` smoke check | Call RPC `5+` times with same `p_ip_hash` + `p_route_key = 'intake'` -> confirm requests `1..5` return `allowed=true` and `6` returns `allowed=false` | `[ ] PASS  [ ] FAIL` | |
| RPC `reserve_daily_llm_budget` concurrency check (10 concurrent calls near `$5.00` cap) | Pre-seed today's `utc_day` near cap (`4_850_000` microUSD) or run 10 concurrent `Promise.all` RPC calls (`50_000` each) -> confirm `<= 3` succeed and `total_reserved_micro_usd <= 5_000_000` | `[ ] PASS  [ ] FAIL` | |

---

## 3. OpenRouter Credentials & `/api/intake`

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| OpenRouter hard credit limit configured | Set a hard monthly/daily dollar credit limit on the OpenRouter API key matching the `$5.00/day` safety threshold | `[ ] PASS  [ ] FAIL` | |
| Live `POST /api/intake` happy path | Submit a plain-English multi-workload prompt -> verify pre-fill shows `AI-drafted, please check` markers and does not auto-calculate until clicked | `[ ] PASS  [ ] FAIL` | |
| Client bundle key scan | Inspect browser DevTools Network/Sources -> confirm no server secret/salt/key appears in client JS bundles | `[ ] PASS  [ ] FAIL` | |

---

## 4. Resend Email Delivery & Lead Capture

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| Resend sending domain verified | Verify SPF/DKIM records for the configured verified sender address in Resend dashboard | `[ ] PASS  [ ] FAIL` | |
| Live email delivery test | Save a `/report/[id]` snapshot, submit Lead Capture form to an external inbox -> confirm delivery + email contains ONLY report link (no raw workload volumes/prompts) | `[ ] PASS  [ ] FAIL` | |
| Duplicate lead / per-email 3/hr guard | Confirm `429` after 3 distinct submissions/hour per email or clean retry when prior row had `email_status='failed'` | `[ ] PASS  [ ] FAIL` | |

---

## 5. Vercel Deployment & Public Report Sanity

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| `GET /api/health` production check | Visit `https://<app>/api/health` -> confirm HTTP `200`, `databaseReachable: true`, all expected `envConfigured` booleans `true`, and zero values/hostnames leaked | `[ ] PASS  [ ] FAIL` | |
| Static catalog availability on serverless | Compute a report on deployed Vercel site -> confirm all 19 verified models load via static import | `[ ] PASS  [ ] FAIL` | |
| Incognito `/report/[id]` privacy audit | Open saved `/report/[id]` in incognito -> verify generic labels (`Workload 1`), stored assumptions, checkedAt dates, `noindex`, and `404` on invalid/unknown UUID | `[ ] PASS  [ ] FAIL` | |
