# Automated Tests & Engine Verification Plan (`TESTS.md`)

**Test runner:** `npm test` (`vitest run`)  
**Minimum assignment requirement:** ≥ 8 automated tests (≥ 5 cost engine including non-double-counting; ≥ 2 LLM intake validation).  
**Current implemented tests:** 22 Stage 01 catalogue/foundation tests + 5 verified-pricing tests + 3 reference-calculator sanity checks + 1 `check-todos` test = **31 passing** (plus 5 `it.todo` real-engine contracts marked **pending engine**).

---

## Implemented Test Suites (Currently Passing)

| File | Scope | Count | Type | How to Run |
|---|---|---|---|---|
| `tests/foundation.test.ts` | Strict TypeScript Vitest smoke check | 1 | Smoke check | `npx vitest run tests/foundation.test.ts` |
| `tests/catalog/pricing.test.ts` | Decimal-safe normalization, exponent bounds, underflow protection, `unknown` vs `0`, request/image/web-search separation, `-1` sentinels | 8 | Stage 01 unit | `npx vitest run tests/catalog/pricing.test.ts` |
| `tests/catalog/normalize.test.ts` | Creator vs. host separation, empty `canonical_slug` fallback, tri-state `unknown` caps, tag/tier/quantization, Zod rejection | 4 | Stage 01 unit | `npx vitest run tests/catalog/normalize.test.ts` |
| `tests/catalog/importer.test.ts` | Duplicate detection, price swings, idempotency, offline fallback, API outage/429 handling (mocked `fetch`) | 5 | Stage 01 unit | `npx vitest run tests/catalog/importer.test.ts` |
| `tests/catalog/import-cli.test.ts` | Outage CLI snapshot preservation (`live` & `verified`), missing/empty/corrupt file handling | 4 | Stage 01 CLI | `npx vitest run tests/catalog/import-cli.test.ts` |
| `tests/pricing/verified-catalog.test.ts` | Validates `data/pricing/verified-catalog.json` (`v2.0` tri-state), rejects missing `sourceUrl`/`checkedAt`, checks explicit `"not_offered"` vs `"unknown"`, validates `shortContextMaxInputTokens`, and verifies 30-day `validUntil` reporting in `docs/PRICING_GAPS.md` | 5 | Pricing data | `npx vitest run tests/pricing/verified-catalog.test.ts` |
| `tests/scripts/check-todos.test.ts` | Tests `scripts/check-todos.mjs` directory/doc filtering and marker decrement (`2 -> 1 -> 0`) | 1 | Tooling CLI | `npx vitest run tests/scripts/check-todos.test.ts` |
| `tests/engine/invariants.test.ts` | **Reference sanity check (not real engine):** checks `tests/engine/fixtures.json` (15 scenarios + `EngineAssumptions`) against `scripts/reference-calc.ts` | 3 pass, 5 `it.todo` | Reference sanity check | `npx vitest run tests/engine/invariants.test.ts` |

### Pending Tests (`it.todo` / Planned for Days 4–5)
- `tests/engine/invariants.test.ts` (**pending engine** — `it.todo`): Run real deterministic engine with explicit `EngineAssumptions` against all 15 scenarios in `tests/engine/fixtures.json` and enforce exact output + lever-sum invariant.
- `tests/engine/invariants.test.ts` (**pending engine** — `it.todo`): Apply requirement-based gating (`verificationStatus` is display-only; exclude only when workload-required fields are `"unknown"` / `"not_offered"` / `"not_supported"` / insufficient, with exact reason codes).
- `tests/engine/invariants.test.ts` (**pending engine** — `it.todo`): Verify long-context exclusion (`avgInputTokens > shortContextMaxInputTokens` -> `"long_context_pricing_unverified"`).
- `tests/engine/invariants.test.ts` (**pending engine** — `it.todo`): Verify runtime `validUntil` expiry rule (`runDate > validUntil` -> expiring fields treated as `"unknown"` and `pricingMayHaveChanged` warning).
- `tests/engine/invariants.test.ts` (**pending engine** — `it.todo`): Verify conservative low-traffic cache rule (`requestsPerMonth < 1000` or `repeatedPrefixTokens < 1024` -> `$0` caching savings).
- `TODO(user)`: Add `tests/intake/intake.test.ts` covering valid multi-workload JSON, malformed JSON fallback, unknown model ID remapping, and `$5/day` budget cap concurrency (Day 5).

---

## Independent Reference Engine Fixtures (15 Scenarios)

Expected values in `tests/engine/fixtures.json` were computed by `scripts/reference-calc.ts` using exact `BigInt` rational arithmetic (`Rational { num, den }`, rounded half-up to micro-dollars at each lever stage and to cents at display).

**Manual Verification Required:** Please independently re-check by hand the **3 marked scenarios** below (`03_existing_cache_discount`, `07_multiple_workloads_summed`, and `08_routing_split_partitions_correctly`).

| ID | Manual Check? | Inputs Summary | Formula Steps | Expected Monthly Current -> Optimized | Expected Savings (Monthly / Annual) | Lever Breakdown (Micro-USD) | Why Tested |
|---|---|---|---|---|---|---|---|
| `01_zero_requests` | No | 0 req, 2,000 in / 500 out, Opus 5.5, 50% prefix, 50% batch, 20% Meterline | $N=0 \Rightarrow \text{all tokens}=0$ | `$0.00 -> $0.00` | `$0.00/mo ($0.00/yr)` | All `0` | Prevents `0/0` `NaN` & fake savings |
| `02_zero_input_tokens` | No | 100k req, 0 in / 1,000 out, Opus 5.5 ($20/1M out), 80% prefix, `must_stay_frontier` | $100\text{M out} \times \$20 = \$2{,}000$; caching $N/A$ | `$2000.00 -> $2000.00` | `$0.00/mo ($0.00/yr)` | All `0` | Output billed normally; caching skipped |
| `03_existing_cache_discount` | **YES (Manual #1)** | 100k req, 2,000 in / 500 out, Opus 5.5 ($4 in / $20 out / $0.20 cached), **50% existing cache hit**, 50% prefix, `must_stay_frontier`, 20% Meterline | List ref = `200M*$4 + 50M*$20 = $1,800`. Existing baseline = `100M*$4 + 100M*$0.20 + 50M*$20 = $400+$20+$1000 = $1,420`. No new downgrade/cache; Meterline 20% off `$1,420` = `$284` -> `$1,136`. | `$1420.00 -> $1136.00` | `$284.00/mo ($3408.00/yr)` | `meterline20Pct=284000000`; others `0` | Proves existing cache discounts are not counted as new savings (`$284`, not `$664`) |
| `04_existing_batch_discount` | No | 50k req, 1,000 in / 500 out, Opus 5.5, **100% existing batch**, 100% batch-eligible, `must_stay_frontier` | `50M*$2 + 25M*$10 = $100 + $250 = $350`; batch lever adds `$0` | `$350.00 -> $350.00` | `$0.00/mo ($0.00/yr)` | All `0` | Existing batch usage is baseline, not new savings |
| `05_incompatible_model_excluded` | No | 100k req, 2k in / 500 out, Opus 5.5, `requiresToolCalling=true`, candidates: `cheap-no-tools` (`toolCalling=false`, $0.50/$1.50) & `gpt-6.2-sol` ($2/$10) | `cheap-no-tools` rejected (`EXCLUDED_MISSING_TOOL_CALLING`); `gpt-6.2-sol` chosen (`200M*$2 + 50M*$10 = $900`) | `$1800.00 -> $900.00` | `$900.00/mo ($10800.00/yr)` | `downgrade=900000000` | Hard capability gate blocks cheaper incompatible model |
| `06_unknown_pricing_excluded` | No | 100k req, `groq::llama-3.3-70b-versatile` (`null` price, `unverified`) | Baseline `null` -> `status="unknown_pricing"`, `BASELINE_UNKNOWN_PRICING` | `$0.00 -> $0.00` | `$0.00/mo ($0.00/yr)` | All `0` | Missing pricing never treated as free (`$0`) |
| `07_multiple_workloads_summed` | **YES (Manual #2)** | W1: 100k req, 1k/500, Opus 5.5 -> `gpt-6.2-sol` (`good_enough`). W2: 200k req, 500/100, Opus 5.5 -> `gpt-6-luna` (`cheapest_that_works`). | W1: `100M*$4+50M*$20=$1,400` -> `100M*$2+50M*$10=$700` (save `$700`). W2: `100M*$4+20M*$20=$800` -> `100M*$0.10+20M*$0.50=$20` (save `$780`). Sum: `$2,200 -> $720`. | `$2200.00 -> $720.00` | `$1480.00/mo ($17760.00/yr)` | `downgrade=1480000000` | Multi-line aggregation + `annual = 12 * monthly` |
| `08_routing_split_partitions_correctly` | **YES (Manual #3)** | 100k req, 2k/500, Opus 5.5 (`$1,800`), `good_enough`, candidates `gpt-6.2-sol` (`adequate`, `$900` full) & `gpt-6-luna` (`basic`, `$45` full) | 40% easy (`40k` req) -> `gpt-6-luna`: `0.4*$45=$18` (vs `0.4*$1,800=$720` -> routing saves `$702`). 60% primary (`60k` req) -> `gpt-6.2-sol`: `0.6*$900=$540` (vs `0.6*$1,800=$1,080` -> downgrade saves `$540`). Final = `$18+$540=$558`. | `$1800.00 -> $558.00` | `$1242.00/mo ($14904.00/yr)` | `routing=702000000`, `downgrade=540000000` | Verifies 40/60 traffic partition without double-counting |
| `09_cache_and_batch_overlap` | No | 1M req, 2k/500, Groq `gpt-oss-120b` (`non_stacking`, $0.33/$0.71, cache $0.165, batch $0.165/$0.355), 60% prefix, 50% batch | Baseline `$660+$355=$1,015`. Caching (54% of 2,000M = 1,080M × $0.165 = `$178.20`) -> `$836.80`. Batch 50% non-stacking (`0.5*$836.80 + $165+$88.75 = $672.15`) -> batch saves `$164.65`. | `$1015.00 -> $672.15` | `$342.85/mo ($4114.20/yr)` | `caching=178200000`, `batch=164650000` | Non-stacking policy prevents double discount |
| `10_meterline_20pct_applied_once` | No | 100k req, 2k/500, Opus 5.5 -> `gpt-6-luna`, 50% prefix, 40% batch, `cheapest_that_works`, 20% Meterline | Base `$1,800` -> downgrade `$45` (`-$1,755`) -> cache (`-9.42` w/ `gpt-6-luna` cached `$0.005`/1M, write `$0.10`/1M) `$35.58` -> batch (`-7.116`) `$28.464` -> 20% Meterline (`-5.6928`) `$22.7712` (`$22.77`). | `$1800.00 -> $22.77` | `$1777.23/mo ($21326.75/yr)` | `downgrade=1755000000`, `caching=9420000`, `batch=7116000`, `meterline20Pct=5692800` | Full 5-lever pipeline + Meterline applied once last |
| `11_annual_equals_12x_monthly` | No | 250k req, 1.2k/300, Opus 5.5 -> `gpt-6-luna`, `cheapest_that_works` | Base `300M*$4+75M*$20=$2,700` -> `300M*$0.1+75M*$0.5=$67.50`; `2632.50 * 12 = 31590.00` | `$2700.00 -> $67.50` | `$2632.50/mo ($31590.00/yr)` | `downgrade=2632500000` | Exact `12x` annual multiplier |
| `12_already_optimal_zero_savings` | No | 100k req, 2k/500, `gpt-6-luna` already current, 0% prefix/batch, Meterline off | Current = `$45.00`; no cheaper qualified model | `$45.00 -> $45.00` | `$0.00/mo ($0.00/yr)` | All `0` | Honest zero-savings setup |
| `13_very_large_workload` | No | 50M req, 4k/1k, Opus 5.5 -> `gpt-6-luna`, 20% Meterline | `200B in / 50B out`: `$1.8M` -> `$45k` -> 20% off `$36k` | `$1800000.00 -> $36000.00` | `$1764000.00/mo ($21168000.00/yr)` | `downgrade=1755000000000`, `meterline20Pct=9000000000` | `BigInt` handles huge volumes without overflow |
| `14_rounding_edge_case` | No | 333 req, 777/111, Opus 5.5, 33% prefix, 25% batch, `good_enough`, 20% Meterline | Low-traffic cache (`333 < 1,000`) -> `caching=0`; remaining routing, downgrade, batch, 20% rational fractions rounded half-up per stage to integer micro-USD | `$1.77 -> $0.39` | `$1.39/mo ($16.67/yr)` | `routing=691947`, `downgrade=532268`, `caching=0`, `batch=68751`, `meterline20Pct=96251` | Exact micro-USD telescoping invariant under odd ratios + low-traffic cache |
| `15_low_traffic_cache_threshold` | No | 500 req (`< 1,000`), 2,000/500 tokens, Opus 5.5, 50% prefix (`1,000 < 1,024`), `must_stay_frontier`, Meterline off | `500*(2k*$4 + 500*$20)/1M = $9.00`; caching yields `$0.00` because requests (`500 < 1,000`) & prefix (`1,000 < 1,024`) are below conservative low-traffic assumption | `$9.00 -> $9.00` | `$0.00/mo ($0.00/yr)` | All `0` | Prevents overstating cache ROI on low-volume or short-prefix workloads |
