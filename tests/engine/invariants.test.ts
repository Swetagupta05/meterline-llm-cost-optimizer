import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeReport,
  DEFAULT_ENGINE_ASSUMPTIONS,
  type EngineAssumptions,
  type EngineCatalogModelInput,
  type EngineWorkloadInput,
} from "@/lib/engine";
import {
  VerifiedCatalogFileSchema,
  type TriStatePriceField,
  type VerifiedCatalogEntry,
} from "@/lib/pricing/verified-schema";
import {
  buildAllEngineFixtures,
  evaluateScenarioWithRationalRef,
  type EngineScenarioFixture,
  type FixtureModelRate,
  type FixtureWorkloadInput,
} from "../../scripts/reference-calc";

function adaptFixtureModel(m: FixtureModelRate): EngineCatalogModelInput {
  // On Groq/fixture models that offer cachedInputUsdPer1m with null cacheWriteUsdPer1m,
  // null means no extra write surcharge (`not_offered`), whereas null cachedInputUsdPer1m is `unknown`.
  const hasCachedInput = m.cachedInputUsdPer1m !== null;
  const toPrice = (val: number | null): TriStatePriceField =>
    val !== null
      ? { status: "offered", value: val }
      : { status: "unknown", value: null };

  return {
    id: m.id,
    creator: m.id.split("::")[0] ?? "fixture",
    hostProvider: m.id.split("::")[0] ?? "fixture",
    modelId: m.id.split("::")[1] ?? m.id,
    qualityTier: m.qualityTier,
    inputUsdPer1m: m.inputUsdPer1m,
    outputUsdPer1m: m.outputUsdPer1m,
    cachedInputUsdPer1m: toPrice(m.cachedInputUsdPer1m),
    cacheWriteUsdPer1m:
      m.cacheWriteUsdPer1m !== null
        ? { status: "offered", value: m.cacheWriteUsdPer1m }
        : hasCachedInput
          ? { status: "not_offered", value: null }
          : { status: "unknown", value: null },
    cacheStorageUsdPer1mPerHour: { status: "not_offered", value: null },
    batchInputUsdPer1m: toPrice(m.batchInputUsdPer1m),
    batchOutputUsdPer1m: toPrice(m.batchOutputUsdPer1m),
    batchCachedInputUsdPer1m:
      m.batchCachedInputUsdPer1m !== null
        ? { status: "offered", value: m.batchCachedInputUsdPer1m }
        : m.cacheBatchStacking === "non_stacking"
          ? { status: "not_offered", value: null }
          : { status: "unknown", value: null },
    cacheBatchStacking: m.cacheBatchStacking,
    shortContextMaxInputTokens: null,
    contextWindow:
      m.contextWindow !== null
        ? { status: "offered", value: m.contextWindow }
        : { status: "unknown", value: null },
    maxOutputTokens: { status: "unknown", value: null },
    toolCalling: m.toolCalling,
    structuredOutput: m.structuredOutput,
    verificationStatus: m.verificationStatus,
    sourceUrl: "https://fixture.local/pricing",
    checkedAt: "2026-12-17",
    validUntil: null,
    validUntilAppliesTo: [],
  };
}

function buildCatalogFromFixture(
  fixture: EngineScenarioFixture
): EngineCatalogModelInput[] {
  const map = new Map<string, EngineCatalogModelInput>();
  for (const w of fixture.workloads) {
    if (!map.has(w.currentModel.id)) {
      map.set(w.currentModel.id, adaptFixtureModel(w.currentModel));
    }
    for (const cand of w.candidates) {
      if (!map.has(cand.id)) {
        map.set(cand.id, adaptFixtureModel(cand));
      }
    }
  }
  return Array.from(map.values());
}

async function loadVerifiedCatalogModels(): Promise<VerifiedCatalogEntry[]> {
  const filePath = path.join(
    process.cwd(),
    "data",
    "pricing",
    "verified-catalog.json"
  );
  const raw = await readFile(filePath, "utf8");
  return VerifiedCatalogFileSchema.parse(JSON.parse(raw)).models;
}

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

      expect(leverSum).toBe(current - optimized);
      expect(monthlySavings).toBe(current - optimized);
      expect(annualSavings).toBe(monthlySavings * 12n);
      expect(optimized <= current).toBe(true);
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

describe("real deterministic engine (`src/lib/engine/`)", () => {
  it("runs computeReport with explicit EngineAssumptions against every fixture in tests/engine/fixtures.json and enforces exact lever-sum invariant", async () => {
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
      const catalog = buildCatalogFromFixture(fixture);
      const workloads: EngineWorkloadInput[] = fixture.workloads.map((w) => ({
        label: w.label,
        requestsPerMonth: w.requestsPerMonth,
        avgInputTokens: w.avgInputTokens,
        avgOutputTokens: w.avgOutputTokens,
        repeatedPrefixPct: w.repeatedPrefixPct,
        batchEligiblePct: w.batchEligiblePct,
        existingCacheHitPct: w.existingCacheHitPct,
        existingBatchPct: w.existingBatchPct,
        qualityRequirement: w.qualityRequirement,
        requiresToolCalling: w.requiresToolCalling,
        requiresStrictJson: w.requiresStrictJson,
        applyMeterline20Pct: w.applyMeterline20Pct,
        currentModelId: w.currentModel.id,
        candidateModelIds: w.candidates.map((c) => c.id),
      }));

      const report = computeReport(
        catalog,
        workloads,
        fixture.assumptions,
        "2026-12-17"
      );

      expect(report.status, `${fixture.id}: status`).toBe(
        fixture.expected.status
      );
      expect(
        report.totals.listReferenceMicroUsd.toString(),
        `${fixture.id}: listReferenceMicroUsd`
      ).toBe(fixture.expected.listReferenceMicroUsd);
      expect(
        report.totals.currentMonthlyMicroUsd.toString(),
        `${fixture.id}: currentMonthlyMicroUsd`
      ).toBe(fixture.expected.currentMonthlyMicroUsd);
      expect(
        report.totals.afterRoutingMicroUsd.toString(),
        `${fixture.id}: afterRoutingMicroUsd`
      ).toBe(fixture.expected.afterRoutingMicroUsd);
      expect(
        report.totals.afterDowngradeMicroUsd.toString(),
        `${fixture.id}: afterDowngradeMicroUsd`
      ).toBe(fixture.expected.afterDowngradeMicroUsd);
      expect(
        report.totals.afterCachingMicroUsd.toString(),
        `${fixture.id}: afterCachingMicroUsd`
      ).toBe(fixture.expected.afterCachingMicroUsd);
      expect(
        report.totals.afterBatchMicroUsd.toString(),
        `${fixture.id}: afterBatchMicroUsd`
      ).toBe(fixture.expected.afterBatchMicroUsd);
      expect(
        report.totals.finalMonthlyMicroUsd.toString(),
        `${fixture.id}: finalMonthlyMicroUsd`
      ).toBe(fixture.expected.optimizedMonthlyMicroUsd);
      expect(
        report.totals.leversMicroUsd.routing.toString(),
        `${fixture.id}: routing`
      ).toBe(fixture.expected.leversMicroUsd.routing);
      expect(
        report.totals.leversMicroUsd.downgrade.toString(),
        `${fixture.id}: downgrade`
      ).toBe(fixture.expected.leversMicroUsd.downgrade);
      expect(
        report.totals.leversMicroUsd.caching.toString(),
        `${fixture.id}: caching`
      ).toBe(fixture.expected.leversMicroUsd.caching);
      expect(
        report.totals.leversMicroUsd.batch.toString(),
        `${fixture.id}: batch`
      ).toBe(fixture.expected.leversMicroUsd.batch);
      expect(
        report.totals.leversMicroUsd.meterline20Pct.toString(),
        `${fixture.id}: meterline20Pct`
      ).toBe(fixture.expected.leversMicroUsd.meterline20Pct);
      expect(
        report.totals.monthlySavingsMicroUsd.toString(),
        `${fixture.id}: monthlySavingsMicroUsd`
      ).toBe(fixture.expected.monthlySavingsMicroUsd);
      expect(
        report.totals.annualSavingsMicroUsd.toString(),
        `${fixture.id}: annualSavingsMicroUsd`
      ).toBe(fixture.expected.annualSavingsMicroUsd);
      expect(report.totals.display.currentMonthlyUsd).toBe(
        fixture.expected.display.currentMonthlyUsd
      );
      expect(report.totals.display.finalMonthlyUsd).toBe(
        fixture.expected.display.optimizedMonthlyUsd
      );
      expect(report.totals.display.monthlySavingsUsd).toBe(
        fixture.expected.display.monthlySavingsUsd
      );
      expect(report.totals.display.annualSavingsUsd).toBe(
        fixture.expected.display.annualSavingsUsd
      );

      // Exact lever-sum invariant on real engine totals & per workload
      const sumLevers =
        report.totals.leversMicroUsd.routing +
        report.totals.leversMicroUsd.downgrade +
        report.totals.leversMicroUsd.caching +
        report.totals.leversMicroUsd.batch +
        report.totals.leversMicroUsd.meterline20Pct;
      expect(sumLevers).toBe(
        report.totals.currentMonthlyMicroUsd - report.totals.finalMonthlyMicroUsd
      );

      const mergedExcluded: Record<string, string> = {};
      for (const wr of report.workloads) {
        Object.assign(mergedExcluded, wr.excludedReasons);
      }
      expect(mergedExcluded, `${fixture.id}: excludedReasons`).toEqual(
        fixture.expected.excludedReasons
      );
    }
  });

  it("applies requirement-based gating (verificationStatus is display-only) and returns exact exclusion reason codes", async () => {
    const models = await loadVerifiedCatalogModels();

    // 1. Custom minimal workload where toolCalling=false, structuredOutput=false, caching=0, batch=0:
    //    `groq::openai/gpt-oss-120b` has `verificationStatus: "unverified"` solely because
    //    toolCalling/structuredOutput are unknown -> MUST STILL BE ELIGIBLE (not excluded!)
    //    while `groq::meta-llama/llama-3.3-70b-versatile` (null base price) -> EXCLUDED_UNKNOWN_BASE_PRICING,
    //    `mistral::mistral-large-4` (unknown contextWindow) -> EXCLUDED_UNKNOWN_CONTEXT_WINDOW.
    const reportBasic = computeReport(
      models,
      [
        {
          label: "Simple Q&A",
          requestsPerMonth: 100_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: [
            "groq::openai/gpt-oss-120b",
            "groq::meta-llama/llama-3.3-70b-versatile",
            "mistral::mistral-large-4",
          ],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-17"
    );

    const wBasic = reportBasic.workloads[0]!;
    expect(wBasic.recommendedPrimaryModelId).toBe("groq::openai/gpt-oss-120b");
    expect(wBasic.excludedReasons).toEqual({
      "groq::meta-llama/llama-3.3-70b-versatile": "EXCLUDED_UNKNOWN_BASE_PRICING",
      "mistral::mistral-large-4": "EXCLUDED_UNKNOWN_CONTEXT_WINDOW",
    });
    expect(wBasic.qualifiedAlternatives[0]?.verificationStatus).toBe(
      "unverified"
    );

    // 2. Workload needing tools, strict JSON, caching, and batch excludes models missing those specific fields,
    //    and excludes `google::gemini-3.5-flash-lite` explicit caching via `EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE`.
    const reportStrict = computeReport(
      models,
      [
        {
          label: "Strict cached batch agent",
          requestsPerMonth: 100_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 70_000,
          repeatedPrefixPct: 50,
          batchEligiblePct: 50,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "good_enough",
          requiresToolCalling: true,
          requiresStrictJson: true,
          applyMeterline20Pct: false,
          currentModelId: "openai::gpt-6.3-astra",
          candidateModelIds: [
            "groq::openai/gpt-oss-20b", // toolCalling=unknown -> excluded
            "google::gemini-3.5-flash-lite", // maxOutputTokens 65536 < 70000 -> EXCLUDED_MAX_OUTPUT_EXCEEDED
            "anthropic::claude-haiku-5-5", // basic -> EXCLUDED_BELOW_QUALITY_TIER
            "openai::gpt-6.2-sol", // passes everything
          ],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-17"
    );

    expect(reportStrict.workloads[0]!.excludedReasons).toEqual({
      "groq::openai/gpt-oss-20b": "EXCLUDED_MAX_OUTPUT_EXCEEDED",
      "google::gemini-3.5-flash-lite": "EXCLUDED_MAX_OUTPUT_EXCEEDED",
      "anthropic::claude-haiku-5-5": "EXCLUDED_BELOW_QUALITY_TIER",
    });

    // Directly test EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN, EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN,
    // EXCLUDED_CONTEXT_WINDOW_EXCEEDED, EXCLUDED_UNKNOWN_BATCH_PRICING, EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE,
    // BASELINE_MODEL_NOT_FOUND, ZERO_REQUESTS, and ZERO_INPUT_TOKENS:
    const customSynthetic: EngineCatalogModelInput = {
      id: "synthetic::no-json",
      creator: "synthetic",
      hostProvider: "synthetic",
      modelId: "no-json",
      qualityTier: "adequate",
      inputUsdPer1m: 0.5,
      outputUsdPer1m: 1.0,
      cachedInputUsdPer1m: { status: "offered", value: 0.05 },
      cacheWriteUsdPer1m: { status: "offered", value: 0.6 },
      cacheStorageUsdPer1mPerHour: { status: "not_offered", value: null },
      batchInputUsdPer1m: { status: "offered", value: 0.25 },
      batchOutputUsdPer1m: { status: "offered", value: 0.5 },
      batchCachedInputUsdPer1m: { status: "offered", value: 0.025 },
      cacheBatchStacking: "verified_stacking",
      shortContextMaxInputTokens: null,
      contextWindow: { status: "offered", value: 32000 },
      maxOutputTokens: { status: "offered", value: 8192 },
      toolCalling: "supported",
      structuredOutput: "not_supported",
      verificationStatus: "verified",
    };

    const customUnknownBatch: EngineCatalogModelInput = {
      ...customSynthetic,
      id: "synthetic::unknown-batch",
      modelId: "unknown-batch",
      contextWindow: { status: "offered", value: 128000 },
      maxOutputTokens: { status: "offered", value: 16384 },
      structuredOutput: "supported",
      batchInputUsdPer1m: { status: "unknown", value: null },
      batchOutputUsdPer1m: { status: "unknown", value: null },
    };

    const reportCodes = computeReport(
      [...models, customSynthetic, customUnknownBatch],
      [
        {
          label: "Gate check",
          requestsPerMonth: 10_000,
          avgInputTokens: 20_000,
          avgOutputTokens: 20_000, // exceeds 32K context & 8K output on synthetic::no-json
          repeatedPrefixPct: 40,
          batchEligiblePct: 20,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: true,
          requiresStrictJson: true,
          applyMeterline20Pct: false,
          currentModelId: "openai::gpt-6.3-astra",
          candidateModelIds: [
            "groq::openai/gpt-oss-120b", // contextWindow 131K >= 40K, maxOut 65K >= 20K, toolCalling unknown -> EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN
            "google::gemini-3.5-flash-lite", // contextWindow 1M, maxOut 65K, tools/json ok -> hits EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE!
            "synthetic::no-json", // 40K > 32K -> EXCLUDED_CONTEXT_WINDOW_EXCEEDED
          ],
        },
        {
          label: "Json check & batch unknown",
          requestsPerMonth: 10_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 0,
          batchEligiblePct: 20,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: false,
          requiresStrictJson: true,
          applyMeterline20Pct: false,
          currentModelId: "openai::gpt-6.3-astra",
          candidateModelIds: ["synthetic::no-json", "synthetic::unknown-batch"],
        },
        {
          label: "Missing baseline & zero-volume notices",
          requestsPerMonth: 0,
          avgInputTokens: 0,
          avgOutputTokens: 100,
          repeatedPrefixPct: 50,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "must_stay_frontier",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "nonexistent::model",
          candidateModelIds: [],
        },
        {
          label: "Zero requests & zero input notices",
          requestsPerMonth: 0,
          avgInputTokens: 0,
          avgOutputTokens: 100,
          repeatedPrefixPct: 50,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "must_stay_frontier",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "openai::gpt-6.3-astra",
          candidateModelIds: [],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-17"
    );

    expect(reportCodes.workloads[0]!.excludedReasons).toEqual({
      "groq::openai/gpt-oss-120b": "EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN",
      "google::gemini-3.5-flash-lite": "EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE",
      "synthetic::no-json": "EXCLUDED_CONTEXT_WINDOW_EXCEEDED",
    });
    expect(reportCodes.workloads[1]!.excludedReasons).toEqual({
      "synthetic::no-json": "EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN",
      "synthetic::unknown-batch": "EXCLUDED_UNKNOWN_BATCH_PRICING",
    });
    expect(reportCodes.workloads[2]!.excludedReasons).toEqual({
      "nonexistent::model": "BASELINE_MODEL_NOT_FOUND",
    });
    expect(reportCodes.workloads[3]!.notices).toEqual([
      "ZERO_REQUESTS",
      "ZERO_INPUT_TOKENS",
    ]);
    expect(reportCodes.pricingCheckedAtDates["openai::gpt-6.3-astra"]).toBe(
      "2026-12-17"
    );
  });

  it("excludes models when workload.avgInputTokens exceeds shortContextMaxInputTokens with reason 'long_context_pricing_unverified'", async () => {
    const models = await loadVerifiedCatalogModels();
    const report = computeReport(
      models,
      [
        {
          label: "Long-context RAG",
          requestsPerMonth: 10_000,
          avgInputTokens: 300_000, // exceeds gpt-6-luna (272k) and haiku-5-5 (100k)
          avgOutputTokens: 500,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: [
            "openai::gpt-6-luna",
            "anthropic::claude-haiku-5-5",
            "google::gemini-4-hydrogen",
          ],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-17"
    );

    expect(report.workloads[0]!.excludedReasons).toEqual({
      "openai::gpt-6-luna": "long_context_pricing_unverified",
      "anthropic::claude-haiku-5-5": "long_context_pricing_unverified",
    });
    expect(report.workloads[0]!.recommendedPrimaryModelId).toBe(
      "google::gemini-4-hydrogen"
    );
  });

  it("treats only validUntilAppliesTo fields as unknown and sets pricingMayHaveChanged when runDate > validUntil", async () => {
    const models = await loadVerifiedCatalogModels();
    const workload: EngineWorkloadInput = {
      label: "Cached Gemini workload",
      requestsPerMonth: 100_000,
      avgInputTokens: 4_000,
      avgOutputTokens: 500,
      repeatedPrefixPct: 50,
      batchEligiblePct: 0,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
      qualityRequirement: "good_enough",
      requiresToolCalling: true,
      requiresStrictJson: true,
      applyMeterline20Pct: false,
      currentModelId: "anthropic::claude-opus-5-5",
      candidateModelIds: ["google::gemini-4-hydrogen"],
    };

    // On validUntil boundary ("2027-01-12"): cacheWriteUsdPer1m (1.0x = $1.50) is still active!
    const beforeExpiry = computeReport(
      models,
      [workload],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2027-01-12"
    );
    expect(beforeExpiry.pricingMayHaveChanged).toBe(false);
    expect(beforeExpiry.expiredPricingModels).toEqual([]);
    expect(beforeExpiry.workloads[0]!.recommendedPrimaryModelId).toBe(
      "google::gemini-4-hydrogen"
    );
    expect(beforeExpiry.workloads[0]!.leversMicroUsd.caching).toBeGreaterThan(0n);

    // One day after validUntil ("2027-01-13"): cacheWriteUsdPer1m expires -> unknown!
    const afterExpiry = computeReport(
      models,
      [workload],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2027-01-13"
    );
    expect(afterExpiry.pricingMayHaveChanged).toBe(true);
    expect(afterExpiry.expiredPricingModels.map((m) => m.modelId)).toEqual([
      "google::gemini-4-carbon",
      "google::gemini-4-hydrogen",
    ]);
    expect(afterExpiry.expiredPricingModels[1]!.expiredFields).toEqual([
      "cacheWriteUsdPer1m",
    ]);
    expect(afterExpiry.workloads[0]!.excludedReasons).toEqual({
      "google::gemini-4-hydrogen": "EXCLUDED_UNKNOWN_CACHE_PRICING",
    });

    // When workload does NOT need caching (repeatedPrefixPct: 0), expired cacheWrite does NOT exclude Gemini 4:
    const uncachedAfterExpiry = computeReport(
      models,
      [{ ...workload, repeatedPrefixPct: 0 }],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2027-01-13"
    );
    expect(uncachedAfterExpiry.pricingMayHaveChanged).toBe(true);
    expect(
      uncachedAfterExpiry.workloads[0]!.recommendedPrimaryModelId
    ).toBe("google::gemini-4-hydrogen");
  });

  it("enforces low-traffic cache rule and changes output dynamically when EngineAssumptions change", async () => {
    const models = await loadVerifiedCatalogModels();
    const lowTrafficWorkload: EngineWorkloadInput = {
      label: "Low volume prompt",
      requestsPerMonth: 500, // below default 1,000
      avgInputTokens: 4_000,
      avgOutputTokens: 500,
      repeatedPrefixPct: 50, // 2,000 prefix tokens (>= 1,024), only request count is low
      batchEligiblePct: 0,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
      qualityRequirement: "must_stay_frontier",
      requiresToolCalling: true,
      requiresStrictJson: true,
      applyMeterline20Pct: true,
      currentModelId: "anthropic::claude-opus-5-5",
      candidateModelIds: [],
    };

    const withDefaultAssumptions = computeReport(
      models,
      [lowTrafficWorkload],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-17"
    );
    expect(withDefaultAssumptions.workloads[0]!.leversMicroUsd.caching).toBe(0n);
    expect(withDefaultAssumptions.workloads[0]!.notices).toContain(
      "CACHE_BELOW_LOW_TRAFFIC_THRESHOLD"
    );

    // Passing modified assumptions via parameter alters caching, routing, and commitment savings:
    const customAssumptions: EngineAssumptions = {
      routingEasySharePct: 25,
      cacheReadHitPct: 80,
      cacheWritePct: 20,
      commitmentDiscountPct: 10,
      lowTrafficMinRequests: 100, // lowered threshold enables caching at 500 req/mo
      lowTrafficMinPrefixTokens: 1_024,
    };
    const withCustomAssumptions = computeReport(
      models,
      [lowTrafficWorkload],
      customAssumptions,
      "2026-12-17"
    );
    expect(withCustomAssumptions.workloads[0]!.leversMicroUsd.caching).toBeGreaterThan(
      0n
    );
    expect(
      withCustomAssumptions.workloads[0]!.leversMicroUsd.meterline20Pct
    ).toBeLessThan(
      withDefaultAssumptions.workloads[0]!.leversMicroUsd.meterline20Pct
    );
    expect(withCustomAssumptions.assumptions.commitmentDiscountPct).toBe(10);
  });

  it("differential test: 50 seeded randomized scenarios agree between computeReport and reference-calc across every monetary field and compute finalMonthly independently", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };
    // Collect clean FixtureModelRate catalog models from existing fixtures
    const rateById = new Map<string, FixtureModelRate>();
    for (const f of parsed.fixtures) {
      for (const w of f.workloads) {
        if (w.currentModel.inputUsdPer1m !== null) {
          rateById.set(w.currentModel.id, w.currentModel);
        }
        for (const c of w.candidates) {
          if (c.inputUsdPer1m !== null) {
            rateById.set(c.id, c);
          }
        }
      }
    }
    const fixtureModels = Array.from(rateById.values());
    const engineCatalog = fixtureModels.map(adaptFixtureModel);

    // Deterministic Mulberry32 PRNG for reproducible differential testing
    let seed = 20261218;
    const nextRand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const randInt = (min: number, max: number) =>
      Math.floor(nextRand() * (max - min + 1)) + min;
    const pick = <T,>(arr: readonly T[]): T => arr[randInt(0, arr.length - 1)]!;

    const qualities = [
      "must_stay_frontier",
      "good_enough",
      "cheapest_that_works",
    ] as const;

    // Differential fuzzing across TWO independent seeds (50 trials each = 100 total scenarios)
    for (const initialSeed of [20261218, 987654321]) {
      seed = initialSeed;
      for (let trial = 0; trial < 50; trial += 1) {
        const cacheReadHitPct = randInt(0, 95);
        const cacheWritePct = randInt(0, 100 - cacheReadHitPct);
        const assumptions: EngineAssumptions = {
          routingEasySharePct: randInt(0, 80),
          cacheReadHitPct,
          cacheWritePct,
          commitmentDiscountPct: randInt(0, 50),
        };

        const current = pick(fixtureModels);
        const candidates = fixtureModels.filter((m) => m.id !== current.id);
        const qualityRequirement = pick(qualities);
        const requiresToolCalling = nextRand() > 0.5;
        const requiresStrictJson = nextRand() > 0.5;
        const requestsPerMonth = pick([0, 50, 500, randInt(1_000, 2_000_000)]);
        const avgInputTokens = pick([0, 250, randInt(500, 100_000)]);
        const avgOutputTokens = randInt(1, 32_000);
        const repeatedPrefixPct = randInt(0, 90);
        const batchEligiblePct = randInt(0, 100);
        const existingCacheHitPct = randInt(0, 40);
        const existingBatchPct = randInt(0, 40);
        const applyMeterline20Pct = nextRand() > 0.2;

        const refWorkload: FixtureWorkloadInput = {
          label: `Diff ${initialSeed}-${trial}`,
          requestsPerMonth,
          avgInputTokens,
          avgOutputTokens,
          repeatedPrefixPct,
          batchEligiblePct,
          existingCacheHitPct,
          existingBatchPct,
          qualityRequirement,
          requiresToolCalling,
          requiresStrictJson,
          applyMeterline20Pct,
          currentModel: current,
          candidates,
        };

        const ref = evaluateScenarioWithRationalRef(
          `diff_${initialSeed}_${trial}`,
          `Diff ${initialSeed}-${trial}`,
          "Differential fuzz check",
          false,
          [refWorkload],
          assumptions
        );

        const engineReport = computeReport(
          engineCatalog,
          [
            {
              label: refWorkload.label,
              requestsPerMonth,
              avgInputTokens,
              avgOutputTokens,
              repeatedPrefixPct,
              batchEligiblePct,
              existingCacheHitPct,
              existingBatchPct,
              qualityRequirement,
              requiresToolCalling,
              requiresStrictJson,
              applyMeterline20Pct,
              currentModelId: current.id,
              candidateModelIds: candidates.map((c) => c.id),
            },
          ],
          assumptions,
          "2026-12-18"
        );

        const label = `seed ${initialSeed} trial ${trial}`;
        expect(
          engineReport.totals.listReferenceMicroUsd.toString(),
          `${label}: listReference`
        ).toBe(ref.expected.listReferenceMicroUsd);
        expect(
          engineReport.totals.currentMonthlyMicroUsd.toString(),
          `${label}: currentMonthly`
        ).toBe(ref.expected.currentMonthlyMicroUsd);
        expect(
          engineReport.totals.afterRoutingMicroUsd.toString(),
          `${label}: afterRouting`
        ).toBe(ref.expected.afterRoutingMicroUsd);
        expect(
          engineReport.totals.afterDowngradeMicroUsd.toString(),
          `${label}: afterDowngrade`
        ).toBe(ref.expected.afterDowngradeMicroUsd);
        expect(
          engineReport.totals.afterCachingMicroUsd.toString(),
          `${label}: afterCaching`
        ).toBe(ref.expected.afterCachingMicroUsd);
        expect(
          engineReport.totals.afterBatchMicroUsd.toString(),
          `${label}: afterBatch`
        ).toBe(ref.expected.afterBatchMicroUsd);
        expect(
          engineReport.totals.finalMonthlyMicroUsd.toString(),
          `${label}: finalMonthly`
        ).toBe(ref.expected.optimizedMonthlyMicroUsd);
        expect(
          engineReport.totals.monthlySavingsMicroUsd.toString(),
          `${label}: monthlySavings`
        ).toBe(ref.expected.monthlySavingsMicroUsd);
        expect(
          engineReport.totals.annualSavingsMicroUsd.toString(),
          `${label}: annualSavings`
        ).toBe(ref.expected.annualSavingsMicroUsd);

        const leverSum =
          engineReport.totals.leversMicroUsd.routing +
          engineReport.totals.leversMicroUsd.downgrade +
          engineReport.totals.leversMicroUsd.caching +
          engineReport.totals.leversMicroUsd.batch +
          engineReport.totals.leversMicroUsd.meterline20Pct;

        expect(
          engineReport.totals.finalMonthlyMicroUsd,
          `${label}: finalMonthly equals independent workload cost`
        ).toBe(engineReport.workloads[0]!.finalMonthlyMicroUsd);
        expect(leverSum, `${label}: sum(levers) === current - final`).toBe(
          engineReport.totals.currentMonthlyMicroUsd -
            engineReport.totals.finalMonthlyMicroUsd
        );
      }
    }

    seed = 20261218;

    // Multi-workload differential invariant across 25 seeded randomized multi-workload runs
    const models = await loadVerifiedCatalogModels();
    const pricedIds = models
      .filter((m) => m.inputUsdPer1m !== null && m.outputUsdPer1m !== null)
      .map((m) => m.id);

    for (let trial = 0; trial < 25; trial += 1) {
      const cacheReadHitPct = randInt(0, 95);
      const cacheWritePct = randInt(0, 100 - cacheReadHitPct);
      const assumptions: EngineAssumptions = {
        routingEasySharePct: randInt(0, 80),
        cacheReadHitPct,
        cacheWritePct,
        commitmentDiscountPct: randInt(0, 50),
        lowTrafficMinRequests: pick([0, 100, 1_000]),
        lowTrafficMinPrefixTokens: pick([0, 512, 1_024]),
      };
      const workloads: EngineWorkloadInput[] = Array.from(
        { length: randInt(2, 4) },
        (_, i) => ({
          label: `Multi ${trial}-${i}`,
          requestsPerMonth: pick([0, 500, randInt(1_000, 500_000)]),
          avgInputTokens: pick([0, randInt(500, 80_000)]),
          avgOutputTokens: randInt(1, 20_000),
          repeatedPrefixPct: randInt(0, 90),
          batchEligiblePct: randInt(0, 100),
          existingCacheHitPct: randInt(0, 40),
          existingBatchPct: randInt(0, 40),
          qualityRequirement: pick(qualities),
          requiresToolCalling: nextRand() > 0.5,
          requiresStrictJson: nextRand() > 0.5,
          applyMeterline20Pct: nextRand() > 0.2,
          currentModelId: pick(pricedIds),
        })
      );

      const multiReport = computeReport(
        models,
        workloads,
        assumptions,
        pick(["2026-12-17", "2027-01-13"])
      );
      const multiLeverSum =
        multiReport.totals.leversMicroUsd.routing +
        multiReport.totals.leversMicroUsd.downgrade +
        multiReport.totals.leversMicroUsd.caching +
        multiReport.totals.leversMicroUsd.batch +
        multiReport.totals.leversMicroUsd.meterline20Pct;

      expect(multiLeverSum).toBe(
        multiReport.totals.currentMonthlyMicroUsd -
          multiReport.totals.finalMonthlyMicroUsd
      );
      // Independent sum of per-workload costs agrees with totals within < workloads.length micro-USD rounding boundary
      const sumPerWorkloadFinal = multiReport.workloads.reduce(
        (acc, w) => acc + w.finalMonthlyMicroUsd,
        0n
      );
      const drift =
        sumPerWorkloadFinal >= multiReport.totals.finalMonthlyMicroUsd
          ? sumPerWorkloadFinal - multiReport.totals.finalMonthlyMicroUsd
          : multiReport.totals.finalMonthlyMicroUsd - sumPerWorkloadFinal;
      expect(drift <= BigInt(multiReport.workloads.length)).toBe(true);
    }
  });

  it("handles modeled cache hit above, equal to, and below existingCacheHitPct while retaining existingBatchPct (including batchEligiblePct < existingBatchPct)", async () => {
    const filePath = path.join(
      process.cwd(),
      "tests",
      "engine",
      "fixtures.json"
    );
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      fixtures: EngineScenarioFixture[];
    };
    const opusRef = parsed.fixtures[0]!.workloads[0]!.currentModel;
    const engineCatalog = [adaptFixtureModel(opusRef)];

    const runPair = (params: {
      name: string;
      repeatedPrefixPct: number;
      existingCacheHitPct: number;
      existingBatchPct: number;
      batchEligiblePct: number;
    }) => {
      const assumptions: EngineAssumptions = {
        routingEasySharePct: 40,
        cacheReadHitPct: 80,
        cacheWritePct: 10,
        commitmentDiscountPct: 20,
      };
      const wBase = {
        label: params.name,
        requestsPerMonth: 100_000,
        avgInputTokens: 4_000,
        avgOutputTokens: 500,
        repeatedPrefixPct: params.repeatedPrefixPct,
        batchEligiblePct: params.batchEligiblePct,
        existingCacheHitPct: params.existingCacheHitPct,
        existingBatchPct: params.existingBatchPct,
        qualityRequirement: "must_stay_frontier" as const,
        requiresToolCalling: false,
        requiresStrictJson: false,
        applyMeterline20Pct: false,
      };
      const ref = evaluateScenarioWithRationalRef(
        params.name,
        params.name,
        params.name,
        false,
        [{ ...wBase, currentModel: opusRef, candidates: [] }],
        assumptions
      );
      const eng = computeReport(
        engineCatalog,
        [{ ...wBase, currentModelId: opusRef.id, candidateModelIds: [] }],
        assumptions,
        "2026-12-18"
      );
      expect(eng.totals.currentMonthlyMicroUsd.toString()).toBe(
        ref.expected.currentMonthlyMicroUsd
      );
      expect(eng.totals.afterCachingMicroUsd.toString()).toBe(
        ref.expected.afterCachingMicroUsd
      );
      expect(eng.totals.finalMonthlyMicroUsd.toString()).toBe(
        ref.expected.optimizedMonthlyMicroUsd
      );
      return { eng, ref };
    };

    // 1. Modeled hit (50% * 80% = 40%) ABOVE existingCacheHitPct (20%), with batchEligiblePct (10%) < existingBatchPct (30%):
    //    Caching expands & saves > 0; Batch retains 30% so batch savings = 0 (no regression)!
    const above = runPair({
      name: "modeled_above_existing_and_smaller_batch",
      repeatedPrefixPct: 50,
      existingCacheHitPct: 20,
      existingBatchPct: 30,
      batchEligiblePct: 10,
    });
    expect(above.eng.totals.leversMicroUsd.caching).toBeGreaterThan(0n);
    expect(above.eng.totals.leversMicroUsd.batch).toBe(0n);

    // 2. Modeled hit (50% * 80% = 40%) EQUAL TO existingCacheHitPct (40%), existingBatchPct = 20%:
    //    Caching does NOT trigger write surcharges -> caching savings === 0n, batch increments 20% -> 50%!
    const equal = runPair({
      name: "modeled_equal_existing",
      repeatedPrefixPct: 50,
      existingCacheHitPct: 40,
      existingBatchPct: 20,
      batchEligiblePct: 50,
    });
    expect(equal.eng.totals.leversMicroUsd.caching).toBe(0n);
    expect(equal.eng.totals.leversMicroUsd.batch).toBeGreaterThan(0n);

    // 3. Modeled hit (25% * 80% = 20%) BELOW existingCacheHitPct (35%), existingBatchPct = 25%:
    //    Caching stays at existing 35% -> caching savings === 0n!
    const below = runPair({
      name: "modeled_below_existing",
      repeatedPrefixPct: 25,
      existingCacheHitPct: 35,
      existingBatchPct: 25,
      batchEligiblePct: 60,
    });
    expect(below.eng.totals.leversMicroUsd.caching).toBe(0n);
    expect(below.eng.totals.leversMicroUsd.batch).toBeGreaterThan(0n);
  });

  it("handles zero output tokens, sub-cent tiny costs, equal/more-expensive alternatives, incomplete metadata, and strict determinism", async () => {
    const models = await loadVerifiedCatalogModels();
    const baseOpus = models.find((m) => m.id === "anthropic::claude-opus-5-5")!;
    const tinyModels: EngineCatalogModelInput[] = [
      baseOpus,
      {
        ...baseOpus,
        id: "synthetic::equal-cost",
        creator: "synthetic",
        modelId: "equal-cost",
      },
      {
        ...baseOpus,
        id: "synthetic::more-expensive",
        creator: "synthetic",
        modelId: "more-expensive",
        inputUsdPer1m: 12.0,
        outputUsdPer1m: 60.0,
      },
      {
        ...baseOpus,
        id: "synthetic::unknown-context",
        creator: "synthetic",
        modelId: "unknown-context",
        inputUsdPer1m: 0.05,
        outputUsdPer1m: 0.05,
        contextWindow: { status: "unknown", value: null },
      },
      {
        ...baseOpus,
        id: "synthetic::tiny-max-output",
        creator: "synthetic",
        modelId: "tiny-max-output",
        inputUsdPer1m: 0.05,
        outputUsdPer1m: 0.05,
        maxOutputTokens: { status: "offered", value: 10 },
      },
    ];

    const report = computeReport(
      tinyModels,
      [
        {
          label: "Zero output & tiny sub-cent cost",
          requestsPerMonth: 1,
          avgInputTokens: 10,
          avgOutputTokens: 0,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "must_stay_frontier",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: ["synthetic::equal-cost", "synthetic::more-expensive"],
        },
        {
          label: "Incomplete metadata & max-output exclusions",
          requestsPerMonth: 10_000,
          avgInputTokens: 1_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: [
            "synthetic::unknown-context",
            "synthetic::tiny-max-output",
            "nonexistent::ignored-candidate",
          ],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-20"
    );

    // Zero output tokens & equal/more-expensive alternatives never change model or increase cost
    const w0 = report.workloads[0]!;
    expect(w0.status).toBe("ok");
    expect(w0.recommendedPrimaryModelId).toBe("anthropic::claude-opus-5-5");
    expect(w0.finalMonthlyMicroUsd).toBeLessThanOrEqual(w0.currentMonthlyMicroUsd);
    expect(w0.currentMonthlyMicroUsd).toBeGreaterThanOrEqual(0n);

    // Incomplete metadata candidates are cleanly excluded with reason codes
    const w1 = report.workloads[1]!;
    expect(w1.recommendedPrimaryModelId).toBe("anthropic::claude-opus-5-5");
    expect(w1.excludedReasons).toEqual({
      "synthetic::unknown-context": "EXCLUDED_UNKNOWN_CONTEXT_WINDOW",
      "synthetic::tiny-max-output": "EXCLUDED_MAX_OUTPUT_EXCEEDED",
    });

    // Strict reproducibility: identical inputs -> identical output
    const repeat = computeReport(
      tinyModels,
      [
        {
          label: "Zero output & tiny sub-cent cost",
          requestsPerMonth: 1,
          avgInputTokens: 10,
          avgOutputTokens: 0,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "must_stay_frontier",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: ["synthetic::equal-cost", "synthetic::more-expensive"],
        },
        {
          label: "Incomplete metadata & max-output exclusions",
          requestsPerMonth: 10_000,
          avgInputTokens: 1_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: false,
          requiresStrictJson: false,
          applyMeterline20Pct: false,
          currentModelId: "anthropic::claude-opus-5-5",
          candidateModelIds: [
            "synthetic::unknown-context",
            "synthetic::tiny-max-output",
            "nonexistent::ignored-candidate",
          ],
        },
      ],
      DEFAULT_ENGINE_ASSUMPTIONS,
      "2026-12-20"
    );
    expect(repeat.totals).toEqual(report.totals);
  });
});
