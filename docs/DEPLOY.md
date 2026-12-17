# Deployment Guide (`docs/DEPLOY.md`)

**Target Platform:** Vercel (`vercel.json` configured for Next.js App Router) + Supabase Postgres + Resend + OpenRouter.

---

## Required Environment Variables (Names Only — Never Commit Values)

### Server-Only Secrets (Vercel Production & Preview, NEVER prefix with `NEXT_PUBLIC_`)
| Variable | Purpose | Required For |
|---|---|---|
| `OPENROUTER_API_KEY` | Dedicated server-only OpenRouter key for `POST /api/intake` | Plain-English AI intake (app works without it via manual fallback) |
| `OPENROUTER_INTAKE_MODEL` | Pinned structured-output OpenRouter model ID for intake | `POST /api/intake` |
| `LLM_DAILY_BUDGET_USD` | Hard daily global LLM spend cap (`5.00`) | `$5/day` intake budget guard |
| `SUPABASE_URL` | Supabase project URL for server client | Reports, leads, rate limits, budget ledger |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server-only key bypassing RLS inside Route Handlers | DB writes & sanitized reads |
| `RESEND_API_KEY` | Transactional email API key | `POST /api/leads` email delivery |
| `EMAIL_FROM` | Authenticated Resend sender address (e.g. `reports@yourdomain.com`) | `POST /api/leads` email delivery |
| `IP_HASH_SALT` | Random server-only salt for SHA-256 hashing client IPs in `rate_limits` | Postgres per-IP rate limiting |

### Client-Safe Public Variables
| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public Supabase URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key (RLS denies all private table access) |
| `NEXT_PUBLIC_APP_URL` | Deployed canonical base URL (e.g. `https://meterline.vercel.app`) for `/report/[id]` links & static OG metadata |

---

## Day 4 (Dec 18) — Database & OpenRouter Setup Steps
1. **Apply all Supabase migrations on Day 4 (Dec 18):** run `0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`, and **`0003_reports_leads_security.sql`** in order against your Supabase project.
2. **Verify RLS:** confirm `anon` and `authenticated` roles receive permission denied / 0 rows on `reports`, `leads`, `rate_limits`, and `budget_ledger`.
3. **Set a hard credit limit on the OpenRouter API key:**
   - Create a dedicated OpenRouter key exclusively for Meterline.
   - In OpenRouter Key Settings, configure a **hard daily/total credit limit** matching `LLM_DAILY_BUDGET_USD=5.00` (so even in a worst-case bug outside the app, OpenRouter rejects spend above the key cap).
4. **Verify Resend sending domain** (or verified sender email) and set `EMAIL_FROM`.

---

## Postgres RPC Smoke-Test Checklist (Run After Applying `0003` on Day 4)

- [ ] **`check_and_increment_rate_limit` smoke test:**
  - Call `public.check_and_increment_rate_limit('test-ip-hash', 'intake', 60, 5)` 6 times in a row using `SUPABASE_SERVICE_ROLE_KEY`.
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
1. Add all environment variables above in Vercel Project Settings -> Environment Variables (never prefix secrets with `NEXT_PUBLIC_`).
2. Deploy from `main` (uses `vercel.json`).
3. Verify live URL: `/`, manual calculation -> `/report/[id]`, incognito `/report/[id]` 404 & sanitization, `POST /api/leads` email delivery, and `POST /api/intake` fallback.
