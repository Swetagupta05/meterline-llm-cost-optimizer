import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAllEngineFixtures,
  type EngineScenarioFixture,
} from "../../scripts/reference-calc";

describe("reference calculator sanity check (not real engine)", () => {
  it("loads at least 14 scenarios from tests/engine/fixtures.json", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };

    expect(parsed.fixtures.length).toBeGreaterThanOrEqual(14);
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
   * 1. Run the real engine against all 14 scenarios in `tests/engine/fixtures.json`.
   * 2. Assert every scenario's `currentMonthlyMicroUsd`, `optimizedMonthlyMicroUsd`,
   *    individual `leversMicroUsd`, `monthlySavingsMicroUsd`, `annualSavingsMicroUsd`,
   *    and `excludedReasons` match `fixture.expected` exactly.
   * 3. Assert `sum(marginal savings) === currentMonthlyMicroUsd - optimizedMonthlyMicroUsd`
   *    for every single fixture using the real engine output (not reference-calc).
   */
  it.todo(
    "runs the real deterministic engine against every fixture in tests/engine/fixtures.json and matches expected outputs + lever-sum invariant"
  );

  /*
   * Acceptance criteria for unverified-offering exclusion:
   * 1. Any catalog entry with `verificationStatus !== "verified"` (e.g. Mistral,
   *    Groq llama-3.3-70b-versatile, Together entries in verified-catalog.json)
   *    MUST NEVER be selected as a recommended replacement or included in top-3
   *    alternatives, even if its listed input/output price is cheaper than current.
   * 2. Any offering with missing required fields for an invoked lever (e.g.,
   *    `cachedInputUsdPer1m === null` when claiming cache savings, or
   *    `batchInputUsdPer1m === null` / `batchOutputUsdPer1m === null` when claiming
   *    batch savings) MUST NOT receive caching/batch discount credit on missing fields.
   * 3. Excluded offerings must be recorded with explicit structured reason codes
   *    (`EXCLUDED_UNVERIFIED_OFFERING`, `EXCLUDED_UNKNOWN_PRICING`).
   */
  it.todo(
    "never recommends unverified offerings (verificationStatus !== 'verified' or missing batch/cache fields)"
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
});
