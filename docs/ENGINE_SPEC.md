# Meterline Deterministic Cost Engine Specification (`docs/ENGINE_SPEC.md`)

**Scope:** Pure TypeScript library (`src/lib/engine/`). Zero database, network, browser, or LLM calls inside calculation functions.

---

## a) Fixed Lever Order, Assumptions & Non-Double-Counting Rule

Every workload is evaluated as a coherent allocation of its monthly requests $N$. Later levers operate **strictly on the cost remaining after earlier levers**, guaranteeing that savings never overlap or double-count.

All default engine percentages live in the single typed `ASSUMPTIONS` object ([src/lib/engine/assumptions.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/engine/assumptions.ts)):
- `routingEasySharePct = 40`
- `cacheReadHitPct = 90`
- `cacheWritePct = 10`
- `commitmentDiscountPct = 20`

**UI & Report Visibility Requirement:** All four `ASSUMPTIONS` (values, labels, and rationales) **must be displayed in the Results UI as visible/editable assumptions** and **persisted visibly in the public `/report/[id]` snapshot** so any engineer can inspect and challenge every parameter.

Exact lever order:
1. **Routing Partition** (only if `qualityRequirement !== "must_stay_frontier"` and a strictly cheaper qualified small model exists):
   - Partitions $N$ into non-overlapping segments: $N_{\text{easy}} = \lfloor r \cdot N \rfloor$ routed to the cheapest qualified task-eligible model, and $N_{\text{primary}} = N - N_{\text{easy}}$ remaining on the primary path (default assumed split $r = 0.40$ when eligible, state explicitly why: ~40% of general/chat/RAG traffic consists of short/routine queries; if `qualityRequirement === "cheapest_that_works"` and the primary model itself downgrades to that same cheapest model, $r = 0$ so Routing does not claim credit separately from Downgrade).
   - `routingSavings` = baseline cost on $N_{\text{easy}}$ minus routed list cost on $N_{\text{easy}}$.
2. **Model Downgrade** (applied **only** to $N_{\text{primary}}$):
   - Filters verified offerings by hard capability gates + task quality tier matching `qualityRequirement`.
   - Selects the cheapest qualified candidate whose cost on $N_{\text{primary}}$ is $\le$ the current baseline on $N_{\text{primary}}$ (never increases spend by default).
   - `downgradeSavings` = baseline cost on $N_{\text{primary}}$ minus downgraded list cost on $N_{\text{primary}}$.
3. **Prompt Caching** (applied **only** to the **post-routing, post-downgrade** allocated models):
   - Uses each allocated model's verified `cachedInputUsdPer1m` and `cacheWriteUsdPer1m` (if `cachingSupport === "true"` and rates are non-null).
   - Repeated prefix tokens per call = $\lfloor \text{avgInputTokens} \times (\text{repeatedPrefixPct} / 100) \rfloor$.
   - Conservative steady-state assumption (documented): 1 cache write per 10 calls (90% read hit rate on repeated prefix) when `repeatedPrefixPct > 0`, **never** claiming caching savings on a replaced model and **never** assuming free caching if `cachedInputUsdPer1m === null`.
   - `cachingSavings` = post-downgrade cost minus post-caching cost (clamped $\ge 0$ so write surcharges on low-reuse prefixes never inflate costs silently—instead caching is marked ineligible/not recommended!).
4. **Batch Pricing** (applied **only** to the `batchEligiblePct` share of **post-routing, post-downgrade, post-caching** cost):
   - Uses each allocated model's verified `batchInputUsdPer1m` / `batchOutputUsdPer1m` (when `batchSupport === "true"` and batch rates are non-null).
   - **Non-stacking rule**: Unless the provider's official documentation explicitly verifies that prompt caching and batch discounts stack on the same tokens, batch pricing applies only to **uncached** tokens (or is evaluated as `min(postCacheCost, postBatchCost)` without stacking both discounts on the same token!). See Section (f) below.
   - `batchSavings` = post-caching cost minus post-batch cost.
5. **Meterline 20% Committed-Capacity Assumption** (applied **last**):
   - Computed solely on **post-optimization eligible spend** remaining after Levers 1–4.
   - `meterlineSavings` = $\text{roundHalfUp}(\text{postBatchCost} \times 0.20)$.

---

## b) The 20% Meterline Commitment Assumption

- **Included in `optimizedMonthlyUsd`?**: **Yes**, applied as Lever 5 (last) on post-optimization eligible spend, included in the lever sum (`sum(levers 1..5) === currentMonthlyUsd - optimizedMonthlyUsd`), and **visibly labelled in the UI and report** as a **fictional Meterline committed-capacity assumption (20% off eligible post-optimization spend)** alongside the pre-Meterline `independentOptimizedMonthlyUsd` subtotal so engineers can inspect both numbers cleanly.
- **Definition of "Eligible Spend"**: Post-batch monthly token spend (`postBatchMicroUsd`) on active, verified API workloads (`verified_official` rates with valid non-null input/output pricing). Zero-volume lines, unknown-priced lines, and any non-token/third-party surcharges are excluded from the 20% base.

---

## c) Existing Optimizations (Never Counted as New Savings)

If a workload already uses prompt caching (`existingCacheHitPct > 0`) or batch processing (`existingBatchPct > 0`):
1. **Reconstruct actual current baseline first**: Compute `currentMonthlyUsd` using the current model's actual verified cached/batch rates on the *already-discounted* traffic shares, and record `listPriceReferenceUsd` separately as historical context.
2. **Incremental savings only**: All lever deltas (`routing + downgrade + caching + batch + meterline`) are measured relative to **`currentMonthlyUsd`**, never `listPriceReferenceUsd`.
3. **Worked invariant example**:
   - List-price reference: `$1,000`
   - Current modeled baseline (with existing cache/batch): `$700`
   - Optimized scenario (including Meterline or independent levers): `$400`
   - Reported net monthly savings = **`$700 - $400 = $300/month`** (`$3,600/year`), **never `$600`**. The `$300` already saved is shown only as historical baseline context.

---

## d) Unknown Pricing, Long-Context Rule, Incompatible Capabilities, Zero Requests & Zero Input Tokens

- **Unknown or unverified pricing** (`inputUsdPer1m === null` or `outputUsdPer1m === null` or `verificationStatus !== "verified"`):
  - If an *alternative* candidate is unverified or missing required pricing/batch/cache fields: **excluded** from recommendations with reason code `EXCLUDED_UNKNOWN_PRICING` or `EXCLUDED_UNVERIFIED_OFFERING` (never treated as `$0`).
  - If the *current baseline* model has unknown pricing: return explicit `baselineStatus: "unknown_pricing"` with null/excluded dollar totals and a clear message (never silently `$0`).
- **Long-Context Rule (`shortContextMaxInputTokens`)**:
  - Every entry in `data/pricing/verified-catalog.json` carries `shortContextMaxInputTokens` (`number | null`, e.g., `272000` for OpenAI GPT-6.x, `100000` for Anthropic Claude Haiku 5.5, `null` where flat rate applies across the full context window).
  - If `entry.shortContextMaxInputTokens !== null` and `workload.avgInputTokens > entry.shortContextMaxInputTokens`, the model **must be excluded** with reason code **`long_context_pricing_unverified`** unless a verified long-context rate table entry exists for that model. Never apply short-context rates to long-context inputs.
- **Incompatible capabilities**:
  - If workload requires `requiresToolCalling === true` and candidate `toolCalling !== "true"`, exclude with `EXCLUDED_MISSING_TOOL_CALLING` (so `'unknown'` is treated conservatively as ineligible!).
  - If `requiresStrictJson === true` and candidate `structuredOutput !== "true"`, exclude with `EXCLUDED_MISSING_STRUCTURED_OUTPUT`.
  - If `(avgInputTokens + avgOutputTokens) > contextWindow` or `avgOutputTokens > maxOutputTokens`, exclude with `EXCLUDED_CONTEXT_OR_OUTPUT_LIMIT`.
  - If `qualityRequirement` exceeds candidate's verified tier for `taskType`, exclude with `EXCLUDED_BELOW_QUALITY_TIER`.
  - If **zero** candidates qualify, keep the current model and explain why (never fill top-3 slots with unsuitable models).
- **Zero requests (`requestsPerMonth === 0`)**:
  - Valid input; baseline and optimized monthly costs are `$0.00`, savings are `$0.00`, `savingsPct` is `0` (explicitly guarded against `0 / 0` `NaN`), and status reports `ZERO_VOLUME` (no fake optimization claims).
- **Zero input tokens (`avgInputTokens === 0`)**:
  - Valid only if handled cleanly: input token cost = `$0.00`, prompt caching lever is `N/A` (`$0.00` caching savings), and output token cost is still computed normally if `avgOutputTokens > 0`. If both `avgInputTokens === 0` and `avgOutputTokens === 0`, cost = `$0.00` and workload is flagged `ZERO_TOKENS`.

---

## e) Arithmetic & Rounding Policy

- **No floating-point money**: All internal cost math uses TypeScript **`bigint` integer micro-dollars** (`1 USD = 1_000_000n microUsd`), with intermediate per-token products computed in **`bigint` pico-dollars** (`1 USD = 1_000_000_000_000n picoUsd = requests * tokens * rateMicroUsdPer1m`) before dividing by `1_000_000n` using **deterministic half-up integer division**:
  ```ts
  // For non-negative numerator and positive denominator:
  (numerator + denominator / 2n) / denominator
  ```
- **Exact rounding & telescoping invariant**:
  1. Each workload's scenario stage (`baseline`, `afterRouting`, `afterDowngrade`, `afterCaching`, `afterBatch`, `afterMeterline`) is rounded half-up to integer **micro-dollars** (`microUsd`).
  2. Each lever's marginal saving is computed strictly as the difference of consecutive rounded stages:
     - `leverSaving_k = stageCost_{k-1} - stageCost_k`
  3. Because differences telescope (`(S0 - S1) + (S1 - S2) + ... + (S4 - S5) === S0 - S5`), the sum of marginal lever savings **always equals `currentMicroUsd - optimizedMicroUsd` identically** with zero rounding drift.
  4. **Annual cost/savings**: `annualMicroUsd = monthlyMicroUsd * 12n`.
  5. **Display rounding**: Round half-up from integer micro-dollars to USD cents (`$0.01`, dividing by `10_000n`) **only at the final UI / report formatting boundary**.

---

## f) Cache & Batch Stacking Policy

- **Default rule**: Treat cache and batch discounts as **NON-STACKING** unless official provider documentation explicitly verifies stacking on the same traffic.
- When `stackingVerified === false` (or `"stacking_unverified"`):
  - Compute caching savings on the unbatched share `(1 - batchEligiblePct/100)` or evaluate caching-only vs. batch-only on overlapping tokens and take the better non-stacking allocation—never multiplying cache discount × batch discount on the same tokens.
- Per-provider stacking rules are recorded in `PRICING_SOURCES.md` and `data/pricing/verified-catalog.json` (`cacheBatchStacking: "verified_stacking" | "non_stacking" | "stacking_unverified"`).
