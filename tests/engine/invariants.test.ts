import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAllEngineFixtures,
  type EngineScenarioFixture,
} from "../../scripts/reference-calc";

describe("cost engine fixture invariants (rational reference)", () => {
  it("loads at least 14 engine scenarios from tests/engine/fixtures.json", async () => {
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

  it("enforces sum(marginal savings) === currentMonthlyMicroUsd - optimizedMonthlyMicroUsd for every fixture", async () => {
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

      // Core non-double-counting invariant
      expect(leverSum, `${fixture.id}: lever sum must equal current - optimized`).toBe(
        current - optimized
      );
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

  it("matches deterministic re-execution of scripts/reference-calc.ts across all fixtures", async () => {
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
