# Meterline Deterministic Cost Engine Specification (`docs/ENGINE_SPEC.md`)

**Scope:** Pure TypeScript library (`src/lib/engine/`). Zero database, network, browser, or LLM calls inside calculation functions.

---

## a) Engine Function Contract, Assumptions & Fixed Lever Order

The deterministic engine **never imports assumptions globally**. Every engine entrypoint must accept `assumptions: EngineAssumptions` (see [src/lib/engine/assumptions.ts](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/src/lib/engine/assumptions.ts)) and `runDate: string` (`YYYY-MM-DD`) as explicit input parameters:

- `routingEasySharePct = 40` — labelled **`estimate`**
- `cacheReadHitPct = 90` — labelled **`estimate`**
- `cacheWritePct = 10` — labelled **`estimate`**
- `commitmentDiscountPct = 20` — labelled **`Meterline assumption (fixed)`**
- `lowTrafficMinRequests = 1_000` (optional override on `EngineAssumptions`) — labelled **`estimate`**
- `lowTrafficMinPrefixTokens = 1_024` (optional override on `EngineAssumptions`) — labelled **`estimate`**

**UI & Snapshot Requirement:** All four `EngineAssumptions` values, labels, categories (`estimate` vs. `Meterline assumption (fixed)`), and rationales **must be shown in the Results UI as visible/editable assumptions** and **stored inside every saved report snapshot (`/report/[id]`)** and every test fixture.

Every workload is evaluated as a coherent allocation of its monthly requests $N$. Later levers operate **strictly on the cost remaining after earlier levers**:

1. **Routing Partition** (only if `qualityRequirement !== "must_stay_frontier"` and a strictly cheaper qualified small model exists):
   - Partitions $N$ into $N_{\text{easy}} = \lfloor (\text{routingEasySharePct}/100) \cdot N \rfloor$ routed to the cheapest qualified task-eligible model and $N_{\text{primary}} = N - N_{\text{easy}}$ on the primary pool (if `qualityRequirement === "cheapest_that_works"` and primary itself downgrades to that same cheapest model, routing split collapses to `0%` so Routing never double-counts Downgrade).
2. **Model Downgrade** (applied **only** to $N_{\text{primary}}$):
   - Evaluates models passing requirement-based gating (Section d) whose cost on $N_{\text{primary}}$ is $\le$ baseline on $N_{\text{primary}}$.
3. **Prompt Caching** (applied **only** to post-routing, post-downgrade allocated models):
   - Subject to the **Low-Traffic Cache Rule** (Section g).
   - Uses each allocated model's tri-state `cachedInputUsdPer1m` and `cacheWriteUsdPer1m` (`cacheReadHitPct` / `cacheWritePct`), clamped $\ge 0$ so write surcharges never inflate spend.
4. **Batch Pricing** (applied **only** to `batchEligiblePct` of post-routing, post-downgrade, post-caching cost):
   - Uses `batchInputUsdPer1m` / `batchOutputUsdPer1m` when `"offered"`; respects non-stacking rules (Section f).
5. **Meterline 20% Committed-Capacity Assumption** (applied **last**):
   - $\text{roundHalfUp}(\text{postBatchCost} \times (\text{commitmentDiscountPct}/100))$ on eligible post-optimization token spend.

---

## b) The 20% Meterline Commitment Assumption

- Included in `optimizedMonthlyUsd` and the lever sum (`sum(levers 1..5) === currentMonthlyUsd - optimizedMonthlyUsd`), and prominently labelled **`Meterline assumption (fixed)`** alongside the pre-Meterline `independentOptimizedMonthlyUsd` subtotal.
- **"Eligible spend"**: Post-batch monthly token spend (`postBatchMicroUsd`) on active API workloads with known base pricing (`inputUsdPer1m !== null && outputUsdPer1m !== null`). Zero-volume lines, unknown-priced lines, and any non-token/third-party surcharges are excluded.

---

## c) Existing Optimizations (Never Counted as New Savings)

If a workload already uses caching (`existingCacheHitPct > 0`) or batch (`existingBatchPct > 0`), reconstruct `currentMonthlyUsd` using those existing discounts first and measure all new savings relative to `currentMonthlyUsd` (not list price):
- List-price reference: `$1,000`
- Current modeled baseline (with existing discounts): `$700`
- Optimized scenario: `$400` -> Net monthly savings = **`$300/month`** (`$3,600/year`), **never `$600`**.

---

## d) Requirement-Based Gating, Runtime Expiry & Edge Cases

Entry-level `verificationStatus` (`"verified" | "unverified"`) is for **display/provenance badges only**. A model is excluded **only** if a field the workload **actually requires** is `"unknown"`, `"not_supported"`, or incompatible (or if base `inputUsdPer1m`/`outputUsdPer1m` is `null`):

| Condition | Exact Exclusion Reason Code |
|---|---|
| `inputUsdPer1m === null \|\| outputUsdPer1m === null` | `EXCLUDED_UNKNOWN_BASE_PRICING` |
| `requiresToolCalling && toolCalling !== "supported"` | `EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN` |
| `requiresStrictJson && structuredOutput !== "supported"` | `EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN` |
| `contextWindow.status !== "offered"` | `EXCLUDED_UNKNOWN_CONTEXT_WINDOW` |
| `avgInputTokens + avgOutputTokens > contextWindow.value` | `EXCLUDED_CONTEXT_WINDOW_EXCEEDED` |
| `maxOutputTokens.status === "offered" && avgOutputTokens > maxOutputTokens.value` | `EXCLUDED_MAX_OUTPUT_EXCEEDED` |
| `shortContextMaxInputTokens !== null && avgInputTokens > shortContextMaxInputTokens` (unless verified long-context rate exists) | `long_context_pricing_unverified` |
| `repeatedPrefixPct > 0 && (cachedInputUsdPer1m.status === "unknown" \|\| cacheWriteUsdPer1m.status === "unknown")` | `EXCLUDED_UNKNOWN_CACHE_PRICING` |
| `repeatedPrefixPct > 0 && cacheStorageUsdPer1mPerHour.status === "offered" && cacheStorageUsdPer1mPerHour.value > 0` | `EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE` |
| `batchEligiblePct > 0 && (batchInputUsdPer1m.status === "unknown" \|\| batchOutputUsdPer1m.status === "unknown")` | `EXCLUDED_UNKNOWN_BATCH_PRICING` |
| Quality tier below `qualityRequirement` for `taskType` | `EXCLUDED_BELOW_QUALITY_TIER` |

*(Distinction: `"not_offered"` — e.g. DeepSeek has no Batch API or Mistral Small 4 has no prompt cache — does NOT exclude a model from downgrade; it simply contributes `$0` savings on that specific lever unless the workload relies on `"unknown"` pricing. Similarly, `gemini-3.5-flash-lite` charges a `$1.00/1M tokens/hour` explicit storage fee not captured by per-request token inputs, so explicit caching is excluded with `EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE` when `repeatedPrefixPct > 0`.)*

### Runtime-Expiry Rule (`validUntil` + `validUntilAppliesTo`)
- If `entry.validUntil !== null && runDate > entry.validUntil`, **only** the pricing fields listed in `entry.validUntilAppliesTo` (e.g. `["cacheWriteUsdPer1m"]` for Gemini 4 starting `2027-01-12` when writes change from `1.0x` to `1.25x`) are downgraded at runtime to `{ status: "unknown", value: null }`.
- Engine flags `pricingMayHaveChanged: true` (`PRICING_EXPIRED_AFTER_VALID_UNTIL`), and the UI & `/report/[id]` display **"Pricing may have changed since last verification."**

### Zero Requests & Zero Input Tokens
- `requestsPerMonth === 0`: cost = `$0.00`, savings = `$0.00`, `savingsPct = 0` (no `0/0` `NaN`), status `"zero_volume"` with notice code `ZERO_REQUESTS`.
- `avgInputTokens === 0`: input token cost = `$0.00`, caching lever = `$0.00` (with notice code `ZERO_INPUT_TOKENS`), output token cost billed normally.

---

## e) Arithmetic & Rounding Policy

- All internal currency math uses exact **`bigint` fixed-scale integer arithmetic** (`1 USD = 1_000_000n microUsd`, intermediate products scaled to `10n ** 36n` integer sub-units — zero floats in any money path).
- **Round only at display / output conversion:** Intermediate lever stages retain full integer precision without intermediate float truncation; USD cents (`$0.01`) rounding (`microUsdToCents`, half-up) happens **only at display formatting**, while integer micro-dollar stage outputs convert half-up once from exact integer sub-units.
- Each marginal lever saving is the exact difference of consecutive stage micro-dollar values so `sum(levers) === currentMonthlyMicroUsd - finalMonthlyMicroUsd` holds identically with zero rounding drift.
- Annual = `monthly * 12n`.

---

## f) Cache & Batch Stacking Policy

- Default: **NON-STACKING** unless official provider docs explicitly confirm stacking (`verified_stacking` on OpenAI, Anthropic, Google Gemini; `non_stacking` on DeepSeek & Groq; `stacking_unverified` treated as non-stacking on Mistral & Together).

---

## g) Low-Traffic Cache Rule *(Explicit Assumption)*

- **Assumption (not a universal provider rule):** Prompt caching requires **both** `requestsPerMonth >= 1_000` (~33 calls/day) **and** `repeatedPrefixTokens >= 1_024` (`Math.floor(avgInputTokens * repeatedPrefixPct / 100) >= 1024`) to generate modelled savings.
- **Rationale:** Below `1,000` requests/month, volatile/short provider cache TTLs (`5m`–`2h`) typically expire between requests before reuse occurs, and below `1,024` prefix tokens major providers (OpenAI/Anthropic) do not trigger cache hits.
- **Behavior:** When either threshold is not met, `cachingSavingsMicroUsd = 0n` (labelled `CACHE_BELOW_LOW_TRAFFIC_THRESHOLD`).
