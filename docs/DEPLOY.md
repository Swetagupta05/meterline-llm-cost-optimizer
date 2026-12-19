# Deployment Guide (`docs/DEPLOY.md`)

**Target Platform:** Vercel (`vercel.json` configured for Next.js App Router) + Supabase Postgres + Resend + OpenRouter.

---

## Required Vercel Environment Variables (Names Only — Never Commit Values)

Set all 12 variables in Vercel Project Settings -> Environment Variables.

- **Important:** Do **not** only configure the public URL row—existing server stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, and `health.ts`) explicitly require the server-side Supabase URL row in the first table below.
- **Must NOT be `NEXT_PUBLIC_*`:** every variable in the **Server-Only Variables** section (9 variables) is privileged server configuration/secrets and must never be prefixed with `NEXT_PUBLIC_`.
- **Client-safe `NEXT_PUBLIC_*`:** only the 3 variables in the **Client-Safe Public Variables** section belong in browser-exposed config.

### Server-Only Variables (NEVER prefix with `NEXT_PUBLIC_`)
| Variable | Purpose & Requirement Notes |
|---|---|
| `SUPABASE_URL` *(listed once here)* | Server-side Supabase project URL **explicitly required** by existing REST stores (`rate-limit.ts`, `reports-store.ts`, `leads-store.ts`, `budget-ledger.ts`, `health.ts`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server key bypassing RLS inside Route Handlers (accepts legacy `service_role` JWTs or newer `sb_secret_...` secret keys) |
| `IP_HASH_SALT` | Random server-only salt used for SHA-256 hashing client IPs in Postgres `rate_limits` |
| `RESEND_API_KEY` | Transactional email API key for `POST /api/leads` |
| `EMAIL_FROM` | Verified Resend sender email address for transactional report links |
| `RESEND_DAILY_SEND_CAP` | Daily UTC transactional email cap (default `80`, well under Resend free daily limits) |
| `OPENROUTER_API_KEY` | Dedicated server-only OpenRouter key for `POST /api/intake` (app continues working manually if unset) |
| `OPENROUTER_INTAKE_MODEL` | Pinned server-side structured-output OpenRouter model ID for `/api/intake` |
| `LLM_DAILY_BUDGET_USD` | Hard UTC daily global LLM spend safety ceiling in USD (`5.00` max enforced) |

### Client-Safe Public Variables
| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client-safe Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon/publishable key (accepts `anon` JWT or `sb_publishable_...`; RLS denies all private tables) |
| `NEXT_PUBLIC_APP_URL` | Deployed canonical base URL (e.g. `https://meterline.vercel.app`) for `/report/[id]` links & static metadata |

---

## Day 4 (Dec 18) — Database & OpenRouter Setup Steps
1. **Apply all Supabase migrations:** run `0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`, and **`0003_reports_leads_security.sql`** in order against your Supabase project.
2. **Verify RLS:** confirm `anon` and `authenticated` roles receive permission denied / 0 rows on `reports`, `leads`, `rate_limits`, and `budget_ledger`.
3. **Set a hard credit limit on the OpenRouter API key:**
   - Create a dedicated OpenRouter key exclusively for Meterline.
   - In OpenRouter Key Settings, configure a **hard daily/total credit limit** matching your `$5.00` daily budget ceiling so OpenRouter rejects spend above cap even outside the app.
4. **Verify Resend sending domain** matching your configured verified sender email.

---

## Postgres RPC Smoke-Test Checklist (Run After Applying `0003`)

- [ ] **`check_and_increment_rate_limit` smoke test:**
  - Call `public.check_and_increment_rate_limit('test-ip-hash', 'intake', 60, 5)` 6 times in a row using the server service-role key.
  - Confirm calls 1–5 return `allowed = true` (`current_count` = `1..5`) and call 6 returns `allowed = false` (`current_count = 6`).
- [ ] **`reserve_daily_llm_budget` single-call & cap-exhaustion smoke test:**
  - Against a test UTC date (e.g., `'2099-01-01'`), reserve `4_500_000` micro-USD (`$4.50`) with `p_cap_micro_usd = 5_000_000` -> confirm `reserved = true`.
  - Attempt another `600_000` micro-USD (`$0.60`) reservation -> confirm `reserved = false` and `total_reserved_micro_usd = 4_500_000`.
- [ ] **`reserve_daily_llm_budget` 10-concurrent-calls race test near the cap:**
  - Against a fresh test UTC date (e.g., `'2099-01-02'`) pre-seeded to `4_500_000` micro-USD (`$4.50`), fire **10 concurrent calls** (`Promise.all`) each requesting `100_000` micro-USD (`$0.10`) under `p_cap_micro_usd = 5_000_000`.
  - Confirm **at most 5** calls return `reserved = true`, **at least 5** return `reserved = false`, and final `budget_ledger.reserved_micro_usd === 5_000_000` (never `> 5_000_000`).
  - Clean up synthetic `'2099-01-*'` and `'test-ip-hash'` test rows afterwards.

---

## Vercel Deployment Steps
1. Add all 12 environment variables above in Vercel Project Settings -> Environment Variables (never prefix server secrets with `NEXT_PUBLIC_`).
2. Deploy from `main` (uses `vercel.json`).
3. Verify live URL: `/`, manual calculation -> `/report/[id]`, incognito `/report/[id]` 404 & sanitization, `POST /api/leads` email delivery, and `POST /api/intake` fallback.
