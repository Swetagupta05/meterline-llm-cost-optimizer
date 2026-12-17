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

## Pre-Deployment Steps
1. Apply Supabase migrations in order (`0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`, `0003_reports_leads_security.sql`).
2. Verify Resend sending domain or verified sender email.
3. Create a dedicated OpenRouter API key with a hard spending limit matching `LLM_DAILY_BUDGET_USD=5.00`.
4. Add all environment variables above in Vercel Project Settings -> Environment Variables.
5. Deploy from `main` and verify `/`, manual calculation -> `/report/[id]`, incognito `/report/[id]` 404 & sanitization, `POST /api/leads` email delivery, and `POST /api/intake` fallback.
