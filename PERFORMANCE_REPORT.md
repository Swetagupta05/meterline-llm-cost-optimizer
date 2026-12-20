# Performance Report — Meterline LLM Cost Optimizer

**Date:** 2026-12-20  
**Methodology:** Measured locally on clean Next.js `15.5.31` production builds (`next build`) and Node/TSX micro-benchmarks (`node:perf_hooks`) before and after hardening. External Vercel edge TTFB and mobile Lighthouse remain `NOT VERIFIED` until production deployment.

---

## 1. Bundle & Build Measurements (`next build`)

| Metric | Baseline (Pre-Hardening) | Post-Hardening | Delta |
|---|---|---|---|
| Production compile time | `7.0s` | `7.0s` | Unchanged |
| Shared client JS (`First Load JS`) | `103 kB` | `103 kB` | `0 kB` |
| `/` (`Landing + Workspace`) route / First Load | `16.7 kB` / `143 kB` | `16.7 kB` / `143 kB` | `0 kB` |
| `/report/[id]` route / First Load | `2.32 kB` / `129 kB` | `2.32 kB` / `129 kB` | `0 kB` |
| All API routes + `/report/[id]/opengraph-image` | `138 B` / `103 kB` | `138 B` / `103 kB` | `0 kB` |
| Client UI runtime dependencies added | `0` (`@supabase/ssr`, `@supabase/supabase-js`, `next`, `react`, `react-dom`, `server-only`, `zod`) | `0` | Zero client bloat |

---

## 2. In-Process Latency Benchmarks (`npx tsx`, 19 Verified Offerings)

| Operation | Baseline | Post-Hardening | Notes |
|---|---|---|---|
| `loadVerifiedCatalog()` cold parse (Zod validation) | `7.637 ms` | `7.981 ms` | Parsed once per cold serverless instance via static JSON import |
| `loadVerifiedCatalog()` warm cached hit | `0.013 ms` | `0.013 ms` | Module-scoped singleton (`cachedCatalog`) |
| `computeReport()` full workload + gating + 5 levers | `7.467 ms` | `6.928 ms` | Synchronous in-process UI calculation; zero network roundtrips |
| Full Vitest suite (`vitest run`) | `16.15s` (`91` tests) | `13.46s` (`94` tests) | Faster cold transform / parallel execution cleanly maintained |

---

## 3. Caching Design, Keys & Safety Rules

1. **Verified Catalogue (`src/lib/pricing/load-verified-catalog.ts`):**
   - **Key / Source:** Static build-time import (`verified-catalog.json`) cached in module memory (`cachedCatalog`).
   - **Invalidation:** Automatic on every Next.js deploy/cold boot; zero risk of runtime staleness between versions.
   - **Financial correctness check:** `validUntil` runtime expiry is evaluated dynamically inside `computeReport(..., runDate)` on every run, never cached across dates.
2. **Dynamic API Routes (`/api/*`):**
   - `next.config.ts` explicitly enforces `Cache-Control: no-store` on `/api/:path*` so user workloads, budget state, leads, and `/api/health` readiness are never shared-cached across users.
3. **Public Reports (`/report/[id]`):**
   - Marked `export const dynamic = "force-dynamic"` with `noindex` so immutable database snapshots load cleanly from Postgres keyed by UUID primary key without serving stale edits or non-existent UUID cache hits.
4. **In-Memory Fallback Rate Limiter (`src/lib/server/rate-limit.ts`):**
   - Bounded to `MAX_IN_MEMORY_BUCKETS = 5_000` with expired-entry sweeping so degraded fallback mode cannot leak heap memory.

---

## 4. What Was Deliberately NOT Changed

- No Redis dependency was added (`inMemoryBuckets` fallback + Postgres atomic RPCs suffice cleanly without extra infrastructure).
- No client-side calculation cache was added that could risk mixing user workloads or stale editable assumptions (`computeReport` already executes in `~7 ms` synchronously).
