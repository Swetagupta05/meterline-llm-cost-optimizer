# Security Review — Meterline LLM Cost Optimizer

**Review Date:** 2026-12-20  
**Scope:** White-box code & configuration review of routes, database migrations (`0001`–`0005`), stores, OpenRouter/Resend boundaries, public report projection, and automated security tests. *(Note: this is a static/unit verification review, not an external authorized penetration test.)*

---

## 1. Confirmed Controls & Hardening Applied

| Control Area | Verification Evidence | Status |
|---|---|---|
| **Server-Only Secrets & Client Boundary** | `src/lib/supabase/admin.ts` imports `server-only`; `tests/supabase/admin.test.ts` scans every `NEXT_PUBLIC_*` check & `"use client"` file to forbid secret/admin imports and verifies errors never echo secret strings or URLs. | **VERIFIED LOCALLY** |
| **HTTP Defense-in-Depth Headers** | `next.config.ts` sets `poweredByHeader: false`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `/api/*` `Cache-Control: no-store`. | **VERIFIED LOCALLY** |
| **Request Hygiene (`415` / Byte Caps / `.strict()` Zod)** | `src/lib/server/http.ts` enforces `8 KB` caps on `/api/intake` & `/api/leads`, `32 KB` on `/api/calculate` & `/api/reports`, rejects non-JSON `Content-Type` with `415`, and rejects invalid schemes on `NEXT_PUBLIC_APP_URL`. | **VERIFIED LOCALLY** |
| **Trusted IP Rate Limiting & Abuse Bounds** | `extractTrustedClientIp()` reads ONLY Vercel's `x-vercel-forwarded-for` (ignoring spoofable `x-forwarded-for`/`x-real-ip`), routes absent headers to a stricter shared fallback bucket hashed with `IP_HASH_SALT`, and enforces Postgres limits + `/api/leads` `3/hr` email & `RESEND_DAILY_SEND_CAP`. | **VERIFIED LOCALLY** |
| **Prompt Injection & AI Spend Protection** | `/api/intake` wraps user text inside escaped `<user_workload_description>` delimiters, enforces `.strict()` JSON schemas, fails closed before calling OpenRouter if model/pricing is unpermitted/expired/`> $0.10/call` (`503 AI_INTAKE_MISCONFIGURED`), validates OpenRouter `usage.cost <= $50.00`, and locks ambiguous failures conservatively under `$5.00/day` (`0005`). | **VERIFIED LOCALLY** |
| **Public Report Privacy (`/report/[id]`)** | UUID v4 regex gate + `projectPublicReport` strict allowlist projection strip any injected emails, company names, or free-text labels; tested recursively across nested projection keys (`tests/reports/snapshot-and-leads.test.tsx`). | **VERIFIED LOCALLY** |
| **Error & Log Scrubbing** | `src/lib/server/logger.ts` emits only structured fields (`requestId`, `route`, `operation`, `status`, `durationMs`, `errorCategory`, `providerCategory`, `reservationId`) and returns safe client messages without stack traces, SQL errors, or file paths. | **VERIFIED LOCALLY** |

---

## 2. Unverified / Pending External Security Checks (`NOT VERIFIED`)

1. **Live Supabase RLS & `service_role` Grants:** `0001`–`0005` define RLS deny policies and `REVOKE ALL FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ... TO service_role`, and `scripts/concurrency-test.sql` tests non-empty tables—awaiting live execution on Supabase.
2. **Offline `npm audit --omit=dev`:** Package registry unreachable inside sandbox (`exit code 1`); CVE scan must run in connected CI or local terminal prior to production cutover.
3. **OpenRouter Account Hard Credit Limit:** Code caps reservations (`<= $0.10/call`, `$5.00/day`), but provider-side spend capping requires configuring the hard credit limit on `OPENROUTER_API_KEY` in OpenRouter settings.
4. **CSP Header Consideration (Unresolved Low Risk):** No strict `Content-Security-Policy` header is set yet in `next.config.ts` to avoid breaking inline Next.js hydration scripts without per-request nonces; recommended post-MVP enhancement once deployed.
