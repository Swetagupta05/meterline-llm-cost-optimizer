# Live Credentials & Production Verification Checklist (`docs/LIVE_CHECKLIST.md`)

Everything below requires live external credentials (**Supabase**, **Resend**, **OpenRouter**, **Vercel**) that cannot run inside offline unit tests. Record real `PASS` or `FAIL` results on each step before final submission.

---

## 1. Required Vercel Environment Variables (Each Listed Once)

- **Must NOT be `NEXT_PUBLIC_*`:** all 9 server-only variables marked **"Server-only"** below must never carry the `NEXT_PUBLIC_` prefix.
- **Supabase URL rule:** existing stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, `health.ts`) explicitly require `SUPABASE_URL`, not only `NEXT_PUBLIC_SUPABASE_URL`.
- **Client-safe `NEXT_PUBLIC_*`:** only the 3 rows marked **"Client-safe public"** belong in browser-accessible config.

| Environment Variable | Classification | Verification Check | Result |
|---|---|---|---|
| `SUPABASE_URL` | Server-only (required by existing stores, not only the public URL) | Set project URL in Vercel Production & Preview | `[ ] PASS  [ ] FAIL` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set legacy `service_role` JWT or newer `sb_secret_...` key | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_SUPABASE_URL` | Client-safe public | Set Supabase project URL | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client-safe public | Set `anon` JWT or `sb_publishable_...` key (RLS blocks private tables) | `[ ] PASS  [ ] FAIL` |
| `IP_HASH_SALT` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set random high-entropy salt for rate-limit IP hashing | `[ ] PASS  [ ] FAIL` |
| `RESEND_API_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set Resend sending API key | `[ ] PASS  [ ] FAIL` |
| `EMAIL_FROM` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set verified Resend sender address | `[ ] PASS  [ ] FAIL` |
| `RESEND_DAILY_SEND_CAP` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set daily email send cap (e.g. `80`, under Resend free limit) | `[ ] PASS  [ ] FAIL` |
| `OPENROUTER_API_KEY` | Server-only secret (do NOT use `NEXT_PUBLIC_`) | Set dedicated OpenRouter key with hard credit cap | `[ ] PASS  [ ] FAIL` |
| `OPENROUTER_INTAKE_MODEL` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set allowlisted verified model (e.g. `openai/gpt-6-luna`) | `[ ] PASS  [ ] FAIL` |
| `LLM_DAILY_BUDGET_USD` | Server-only config (do NOT use `NEXT_PUBLIC_`) | Set `5.00` hard daily global intake ceiling | `[ ] PASS  [ ] FAIL` |
| `NEXT_PUBLIC_APP_URL` | Client-safe public | Set canonical production URL (`https://...vercel.app`) | `[ ] PASS  [ ] FAIL` |

---

## 2. Supabase Migrations, RLS & Concurrency Verification

| Check | Command / Verification Action | Result | Notes |
|---|---|---|---|
| Migrations `0001`–`0005` applied in order | Apply `0001` -> `0002` -> `0003` -> `0004` -> `0005` per `docs/DEPLOY.md` | `[ ] PASS  [ ] FAIL` | |
| RPC privilege isolation (`Part A2` of `scripts/concurrency-test.sql`) | Verify `has_function_privilege` = `false` for `public`/`anon`/`authenticated`, `true` for `service_role` on active RPCs (`check_and_increment_rate_limit`, `reserve_daily_llm_budget_v2`, `settle_or_release_daily_budget`), and `false` for revoked v1 `reserve_daily_llm_budget` | `[ ] PASS  [ ] FAIL` | |
| Non-empty RLS isolation (`Part A3` & `Part B1` of `scripts/concurrency-test.sql`) | Verify `anon`/`authenticated` get `42501` or `0` rows across all 12 tables (including seeded `reports`, `leads`, `rate_limits`, `budget_ledger`, `budget_reservations`) | `[ ] PASS  [ ] FAIL` | |
| Rate limit RPC (`check_and_increment_rate_limit`) | Calls `1..5` allowed=`true`, call `6` allowed=`false` (`Part A4`) | `[ ] PASS  [ ] FAIL` | |
| Idempotent settlement & state guards (`Part A4`) | Verify `reserve_v2`, duplicate retry, terminal UUID `reserved=false`, overrun accounting, `released`, `kept_conservative`, `NULL` & `>50M` rejections | `[ ] PASS  [ ] FAIL` | |
| Parallel 10-call race near `$5.00` cap (`Part B2`) | Seed `4_750_000` on `'2099-01-02'`, run 10 concurrent `50_000` REST RPC calls, verify `spent + reserved === 5_000_000` | `[ ] PASS  [ ] FAIL` | |

---

## 3. Live Provider Integrations (OpenRouter & Resend)

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| OpenRouter hard credit limit configured | Configure `$5.00` hard cap on dedicated OpenRouter key | `[ ] PASS  [ ] FAIL` | |
| Live `POST /api/intake` happy path & fallback | Submit real plain-English prompts (including invalid/vague/injection); verify `AI-drafted, please check` markers and zero auto-calculation | `[ ] PASS  [ ] FAIL` | |
| Resend domain & live delivery | Verify SPF/DKIM in Resend; run `POST /api/leads` on a saved `/report/[id]` and verify inbox email contains link only | `[ ] PASS  [ ] FAIL` | |
| Duplicate lead / per-email 3/hr guard | Confirm `429` after 3/hr submissions per email and retry recovery when prior row had `email_status='failed'` | `[ ] PASS  [ ] FAIL` | |

---

## 4. Vercel Production, OG Sharing & Mobile Lighthouse

| Check | Verification Action | Result | Notes |
|---|---|---|---|
| `GET /api/health` & live endpoint checks | Verify `GET <BASE_URL>/api/health` (`ok: true`, `status: "ready"`), `/api/calculate` `200`, `/api/reports` -> `/report/[id]` `200`, random UUID `404`, and invalid payload `400` | `[ ] PASS  [ ] FAIL` | |
| Dynamic OG PNG & Twitter/X preview | Fetch `/report/<id>/opengraph-image` (`200 image/png`) and inspect Open Graph / Twitter `summary_large_image` tags containing savings figure without PII | `[ ] PASS  [ ] FAIL` | |
| Incognito `/report/[id]` privacy audit | Open saved `/report/[id]` logged out/incognito: generic labels, stored assumptions, `checkedAt`, `noindex`, zero emails/company/raw prompts | `[ ] PASS  [ ] FAIL` | |
| Mobile Lighthouse: `/` (Landing) | Record real score on deployed mobile audit (`Perf >= 85`, `A11y >= 90`, `BP >= 90`) | `Perf: __  A11y: __  BP: __  Date: ____` | `TODO(user)` |
| Mobile Lighthouse: Workspace / Onboarding | Record real score on deployed mobile audit (`Perf >= 85`, `A11y >= 90`, `BP >= 90`) | `Perf: __  A11y: __  BP: __  Date: ____` | `TODO(user)` |
| Mobile Lighthouse: `/report/[id]` | Record real score on deployed mobile audit (`Perf >= 85`, `A11y >= 90`, `BP >= 90`) | `Perf: __  A11y: __  BP: __  Date: ____` | `TODO(user)` |
