import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAllEngineFixtures,
  type EngineScenarioFixture,
} from "../../scripts/reference-calc";

describe("reference calculator sanity check (not real engine)", () => {
  it("loads at least 15 scenarios from tests/engine/fixtures.json and records EngineAssumptions on every fixture", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };

    expect(parsed.fixtures.length).toBeGreaterThanOrEqual(15);
    for (const fixture of parsed.fixtures) {
      expect(fixture.assumptions).toBeDefined();
      expect(fixture.assumptions.routingEasySharePct).toBeTypeOf("number");
      expect(fixture.assumptions.cacheReadHitPct).toBeTypeOf("number");
      expect(fixture.assumptions.cacheWritePct).toBeTypeOf("number");
      expect(fixture.assumptions.commitmentDiscountPct).toBeTypeOf("number");
    }
  });

  it("verifies reference fixture self-consistency: sum(marginal savings) === current - optimized and annual === 12x monthly", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };

    for (const fixture of parsed.fixtures) {
      const current = BigInt(fixture.expected.currentMonthlyMicroUsd);
      const optimized = BigInt(fixture.expected.optimizedMonthlyMicroUsd);
      const monthlySavings = BigInt(fixture.expected.monthlySavingsMicroUsd);
      const annualSavings = BigInt(fixture.expected.annualSavingsMicroUsd);

      const levers = fixture.expected.leversMicroUsd;
      const leverSum =
        BigInt(levers.routing) +
        BigInt(levers.downgrade) +
        BigInt(levers.caching) +
        BigInt(levers.batch) +
        BigInt(levers.meterline20Pct);

      expect(
        leverSum,
        `${fixture.id}: reference lever sum must equal current - optimized`
      ).toBe(current - optimized);
      expect(monthlySavings, `${fixture.id}: monthly savings`).toBe(
        current - optimized
      );
      expect(annualSavings, `${fixture.id}: annual = 12 * monthly`).toBe(
        monthlySavings * 12n
      );
      expect(optimized <= current, `${fixture.id}: never increase spend`).toBe(
        true
      );
      expect(
        BigInt(levers.routing) >= 0n &&
          BigInt(levers.downgrade) >= 0n &&
          BigInt(levers.caching) >= 0n &&
          BigInt(levers.batch) >= 0n &&
          BigInt(levers.meterline20Pct) >= 0n,
        `${fixture.id}: non-negative marginal levers`
      ).toBe(true);
    }
  });

  it("matches deterministic re-execution of scripts/reference-calc.ts", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const stored = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };
    const recomputed = buildAllEngineFixtures();

    expect(recomputed).toEqual(stored.fixtures);
  });
});

describe("real deterministic engine contract (pending engine — Stage 02)", () => {
  /*
   * Acceptance criteria when Stage 02 engine (`src/lib/engine/`) is implemented:
   * 1. Accept `assumptions: EngineAssumptions` and `runDate: string` as explicit
   *    function parameters (never reading global defaults silently).
   * 2. Run the real engine against all 15 scenarios in `tests/engine/fixtures.json`,
   *    passing `fixture.assumptions` into the engine call.
   * 3. Assert every scenario's `currentMonthlyMicroUsd`, `optimizedMonthlyMicroUsd`,
   *    individual `leversMicroUsd`, `monthlySavingsMicroUsd`, `annualSavingsMicroUsd`,
   *    and `excludedReasons` match `fixture.expected` exactly.
   * 4. Assert `sum(marginal savings) === currentMonthlyMicroUsd - optimizedMonthlyMicroUsd`
   *    for every single fixture using the real engine output (not reference-calc).
   */
  it.todo(
    "runs the real deterministic engine with explicit EngineAssumptions against every fixture in tests/engine/fixtures.json and matches expected outputs + lever-sum invariant"
  );

  /*
   * Acceptance criteria for requirement-based gating (replaces entry-level blocking):
   * 1. Entry-level `verificationStatus` is display-only metadata and MUST NOT
   *    globally block an offering if every field required by the workload is known.
   * 2. Exclude an offering ONLY when a field the workload actually needs is
   *    `"unknown"` or incompatible, using exact reason codes from `docs/ENGINE_SPEC.md`:
   *    - `EXCLUDED_UNKNOWN_BASE_PRICING` (missing inputUsdPer1m / outputUsdPer1m)
   *    - `EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN` (requiresToolCalling && toolCalling.status !== "supported")
   *    - `EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN` (requiresStructuredOutput && structuredOutput.status !== "supported")
   *    - `EXCLUDED_UNKNOWN_CONTEXT_WINDOW` (contextWindow.status === "unknown")
   *    - `EXCLUDED_CONTEXT_WINDOW_EXCEEDED` (avgInputTokens + avgOutputTokens > contextWindow.value)
   *    - `EXCLUDED_MAX_OUTPUT_EXCEEDED` (avgOutputTokens > maxOutputTokens.value)
   *    - `long_context_pricing_unverified` (shortContextMaxInputTokens !== null && avgInputTokens > shortContextMaxInputTokens)
   * 3. Lever-level gates skip ONLY that lever without excluding the model:
   *    - `EXCLUDED_UNKNOWN_CACHE_PRICING` / `EXCLUDED_CACHE_NOT_OFFERED` (repeatedPrefixPct > 0)
   *    - `EXCLUDED_UNKNOWN_BATCH_PRICING` / `EXCLUDED_BATCH_NOT_OFFERED` (batchEligiblePct > 0)
   */
  it.todo(
    "applies requirement-based gating (verificationStatus is display-only; excludes only on needed unknown/unsupported fields with exact reason codes)"
  );

  /*
   * Acceptance criteria for long-context exclusion rule:
   * 1. When `entry.shortContextMaxInputTokens !== null` and
   *    `workload.avgInputTokens > entry.shortContextMaxInputTokens`, the engine
   *    MUST exclude that model with reason code `"long_context_pricing_unverified"`
   *    unless a verified long-context rate exists on the entry.
   */
  it.todo(
    "excludes models when workload.avgInputTokens exceeds shortContextMaxInputTokens with reason 'long_context_pricing_unverified'"
  );

  /*
   * Acceptance criteria for runtime validUntil expiry rule:
   * 1. Pass `runDate` explicitly into the engine evaluation.
   * 2. When `entry.validUntil !== null` and `runDate > entry.validUntil` (YYYY-MM-DD),
   *    treat expiring promotional fields (`cacheWriteUsdPer1m`, and if applicable
   *    promo rates) as `{ status: "unknown", value: null }` during calculation.
   * 3. Flag `pricingMayHaveChanged: true` / warning code `PRICING_MAY_HAVE_CHANGED`
   *    on the result so UI and `/report/[id]` render `"Pricing may have changed since last verification"`.
   */
  it.todo(
    "treats expiring fields as unknown and sets pricingMayHaveChanged warning when runDate > entry.validUntil"
  );

  /*
   * Acceptance criteria for conservative low-traffic cache rule:
   * 1. When `workload.requestsPerMonth < 1_000` OR
   *    `repeatedPrefixTokens < 1_024` (where repeatedPrefixTokens = avgInputTokens * repeatedPrefixPct / 100),
   *    the caching lever MUST yield `$0` (`0n` micro-USD) and emit reason
   *    `CACHE_SKIPPED_BELOW_LOW_TRAFFIC_THRESHOLD` while still evaluating
   *    downstream downgrade, batch, and 20% commitment levers normally.
   */
  it.todo(
    "returns $0 caching savings under low-traffic cache threshold (requestsPerMonth < 1000 or repeatedPrefixTokens < 1024)"
  );
});
