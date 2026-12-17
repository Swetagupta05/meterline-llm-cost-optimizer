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
  type EngineScenarioFixture,
  type FixtureModelRate,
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

  it("holds sum(levers) === currentMonthlyMicroUsd - finalMonthlyMicroUsd across 50 seeded randomized scenarios", async () => {
    const models = await loadVerifiedCatalogModels();
    const pricedIds = models
      .filter((m) => m.inputUsdPer1m !== null && m.outputUsdPer1m !== null)
      .map((m) => m.id);

    // Deterministic Mulberry32 PRNG for reproducible fuzz testing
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
    const runDates = ["2026-12-17", "2027-01-12", "2027-01-13"] as const;

    for (let trial = 0; trial < 50; trial += 1) {
      const cacheReadHitPct = randInt(0, 95);
      const cacheWritePct = randInt(0, 100 - cacheReadHitPct);
      const assumptions: EngineAssumptions = {
        routingEasySharePct: randInt(0, 80),
        cacheReadHitPct,
        cacheWritePct,
        commitmentDiscountPct: randInt(0, 50),
        lowTrafficMinRequests: pick([0, 100, 1_000, 5_000]),
        lowTrafficMinPrefixTokens: pick([0, 512, 1_024]),
      };

      const workloadCount = randInt(1, 3);
      const workloads: EngineWorkloadInput[] = Array.from(
        { length: workloadCount },
        (_, i) => ({
          label: `Seeded Workload ${trial}-${i}`,
          requestsPerMonth: pick([0, 50, 500, randInt(1_000, 2_000_000)]),
          avgInputTokens: pick([0, 250, randInt(500, 150_000)]),
          avgOutputTokens: randInt(1, 32_000),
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

      const report = computeReport(
        models,
        workloads,
        assumptions,
        pick(runDates)
      );

      const leverSum =
        report.totals.leversMicroUsd.routing +
        report.totals.leversMicroUsd.downgrade +
        report.totals.leversMicroUsd.caching +
        report.totals.leversMicroUsd.batch +
        report.totals.leversMicroUsd.meterline20Pct;

      expect(leverSum, `trial ${trial}: leverSum`).toBe(
        report.totals.currentMonthlyMicroUsd - report.totals.finalMonthlyMicroUsd
      );
      expect(report.totals.monthlySavingsMicroUsd).toBe(leverSum);
      expect(report.totals.annualSavingsMicroUsd).toBe(leverSum * 12n);
      expect(
        report.totals.finalMonthlyMicroUsd <= report.totals.currentMonthlyMicroUsd
      ).toBe(true);
    }
  });
});
