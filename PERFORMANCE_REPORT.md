# Performance Report — Meterline LLM Cost Optimizer

**Updated:** 2026-12-22  
**Latest main-branch CI verification:** GitHub Actions run [#39](https://github.com/Swetagupta05/meterline-llm-cost-optimizer/actions/runs/50909280291), commit `48321deed279d1bf2009b29065360a46a149a724`, completed successfully on 2026-12-21. This was a documentation-only commit; the detailed test count and build-size measurements below are from run #36 on the unchanged application-code commit `78c1cff`.  
**Methodology:** CI ran `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` on Node.js 22 / Ubuntu. The production build and test counts below are taken from that workflow's actual logs. Live Vercel edge TTFB, mobile Lighthouse, and production integration health remain **NOT VERIFIED**.

---

## 1. Latest CI Verification

| Check | Latest observed result | Evidence |
|---|---|---|
| Dependency install (`npm ci`) | **PASS** | CI run #36 |
| ESLint (`npm run lint`) | **PASS** | CI run #36 |
| TypeScript (`npm run typecheck`) | **PASS** | CI run #36 |
| Vitest (`npm test`) | **17 test files, 103 tests passed; 0 failed** | CI run #36 |
| Next.js production build (`npm run build`) | **PASS**, compiled successfully | CI run #36 |
| Production build compile time | **8.1 seconds** | CI run #36 build log |

CI is evidence of reproducible code quality in a clean GitHub-hosted environment. It does **not** establish that Supabase migrations, OpenRouter, Resend, or the deployed Vercel environment are correctly configured.

## 2. Latest Production Build Measurements

Captured from the successful `next build` in CI run #36:

| Route / bundle | Route size | First Load JS |
|---|---:|---:|
| `/` (Landing + Workspace) | 20.8 kB | 168 kB |
| `/report/[id]` | 2.64 kB | 150 kB |
| `/api/calculate` | 138 B | 103 kB |
| `/api/health` | 138 B | 103 kB |
| `/api/intake` | 138 B | 103 kB |
| `/api/leads` | 138 B | 103 kB |
| `/api/reports` | 138 B | 103 kB |
| `/report/[id]/opengraph-image` | 138 B | 103 kB |
| Shared client JS | — | 103 kB |

The route sizes above supersede the earlier pre-final-hardening measurements in the historical baseline below. They are build output sizes, not real-user performance or Lighthouse scores.

## 3. Historical Local Baseline (2026-12-20)

These are retained as historical measurements and should not be mistaken for the latest build:

| Metric | Pre-hardening baseline | Post-hardening local baseline |
|---|---:|---:|
| Production compile time | 7.0 s | 7.0 s |
| Shared client JS | 103 kB | 103 kB |
| `/` route / First Load JS | 16.7 kB / 143 kB | 16.7 kB / 143 kB |
| `/report/[id]` route / First Load JS | 2.32 kB / 129 kB | 2.32 kB / 129 kB |
| `loadVerifiedCatalog()` cold parse | 7.637 ms | 7.981 ms |
| `loadVerifiedCatalog()` warm cached hit | 0.013 ms | 0.013 ms |
| `computeReport()` full workload + gating + 5 levers | 7.467 ms | 6.928 ms |

The in-process micro-benchmarks are historical local measurements; they have not been re-run as part of CI run #36.

## 4. Caching Design, Keys & Safety Rules

1. **Verified Catalogue (`src/lib/pricing/load-verified-catalog.ts`):**
   - Static JSON import cached in module memory (`cachedCatalog`).
   - Cache invalidates on each deploy/cold boot.
   - `validUntil` expiry is evaluated at calculation time, not frozen in the catalogue cache.
2. **Dynamic API Routes (`/api/*`):**
   - `next.config.ts` sets `Cache-Control: no-store` so user workloads, budget state, leads, and health readiness are not shared-cached.
3. **Public Reports (`/report/[id]`):**
   - Dynamic server rendering with `noindex`; report data is read from immutable database snapshots keyed by UUID.
4. **In-Memory Fallback Rate Limiter (`src/lib/server/rate-limit.ts`):**
   - Bounded to `MAX_IN_MEMORY_BUCKETS = 5_000` with expired-entry sweeping.

## 5. Production Performance Checks Still Required

| Check | Status |
|---|---|
| Vercel production TTFB / real-user latency | **NOT VERIFIED** |
| Mobile Lighthouse for landing, workspace, and report | **NOT VERIFIED** |
| Mobile layout / interaction walkthrough on deployed build | **NOT VERIFIED** |
| Live Supabase-backed report persistence latency | **NOT VERIFIED** |
| Live OpenRouter intake latency and billing | **NOT VERIFIED** |
| Live Resend delivery latency | **NOT VERIFIED** |

Target mobile Lighthouse thresholds remain: Performance ≥85, Accessibility ≥90, Best Practices ≥90. Do not report these targets as achieved until real deployed audits are captured.

## 6. Deliberately Avoided Optimizations

- No Redis dependency was added; Postgres atomic RPCs are the primary shared limiter and budget ledger.
- No client-side calculation cache was added that could mix workloads or stale editable assumptions.
- No performance score or production latency claim is inferred from unit tests or build output.
