import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_ENGINE_ASSUMPTIONS,
  type EngineAssumptions,
} from "../src/lib/engine/assumptions";

/**
 * Independent BigInt Exact-Rational Reference Calculator for Meterline Stage 02 Fixtures.
 *
 * Uses exact Rational { num: bigint; den: bigint } fractions internally, accepts
 * `assumptions: EngineAssumptions` as an explicit parameter, and rounds half-up to
 * integer micro-dollars (1 USD = 1_000_000n microUsd) at each lever stage.
 *
 * Never uses floating-point arithmetic for currency.
 */

export const LOW_TRAFFIC_CACHE_MIN_REQUESTS = 1_000;
export const LOW_TRAFFIC_CACHE_MIN_PREFIX_TOKENS = 1_024;

export interface Rational {
  num: bigint;
  den: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function rat(num: bigint, den = 1n): Rational {
  if (den === 0n) throw new Error("Division by zero in Rational");
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcd(n, d);
  return { num: n / g, den: d / g };
}

export function ratFromPct(pct: number): Rational {
  const scaled = BigInt(Math.round(pct * 10_000));
  return rat(scaled, 1_000_000n);
}

export function ratFromUsdPer1m(usdPer1m: number): Rational {
  const microPer1m = BigInt(Math.round(usdPer1m * 1_000_000));
  return rat(microPer1m, 1_000_000_000_000n);
}

export function addRat(a: Rational, b: Rational): Rational {
  return rat(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function subRat(a: Rational, b: Rational): Rational {
  return rat(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function mulRat(a: Rational, b: Rational): Rational {
  return rat(a.num * b.num, a.den * b.den);
}

export function minRat(a: Rational, b: Rational): Rational {
  return a.num * b.den <= b.num * a.den ? a : b;
}

export function ratToMicroUsd(r: Rational): bigint {
  const scaledNum = r.num * 1_000_000n;
  if (scaledNum >= 0n) {
    return (scaledNum + r.den / 2n) / r.den;
  }
  return -((-scaledNum + r.den / 2n) / r.den);
}

export function microUsdToCents(micro: bigint): bigint {
  if (micro >= 0n) {
    return (micro + 5_000n) / 10_000n;
  }
  return -((-micro + 5_000n) / 10_000n);
}

export function formatMicroUsdAsDollars(micro: bigint): string {
  const cents = microUsdToCents(micro);
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${sign}$${whole.toString()}.${frac}`;
}

export interface FixtureModelRate {
  id: string;
  inputUsdPer1m: number | null;
  outputUsdPer1m: number | null;
  cachedInputUsdPer1m: number | null;
  cacheWriteUsdPer1m: number | null;
  batchInputUsdPer1m: number | null;
  batchOutputUsdPer1m: number | null;
  batchCachedInputUsdPer1m: number | null;
  cacheBatchStacking: "verified_stacking" | "non_stacking" | "stacking_unverified";
  toolCalling: "supported" | "not_supported" | "unknown";
  structuredOutput: "supported" | "not_supported" | "unknown";
  contextWindow: number | null;
  qualityTier: "high" | "adequate" | "basic";
  verificationStatus: "verified" | "unverified";
}

export interface FixtureWorkloadInput {
  label: string;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  repeatedPrefixPct: number;
  batchEligiblePct: number;
  existingCacheHitPct: number;
  existingBatchPct: number;
  qualityRequirement: "must_stay_frontier" | "good_enough" | "cheapest_that_works";
  requiresToolCalling: boolean;
  requiresStrictJson: boolean;
  applyMeterline20Pct: boolean;
  currentModel: FixtureModelRate;
  candidates: FixtureModelRate[];
}

export interface EngineScenarioFixture {
  id: string;
  title: string;
  description: string;
  manualVerifyRequired: boolean;
  assumptions: EngineAssumptions;
  workloads: FixtureWorkloadInput[];
  expected: {
    status: "ok" | "zero_volume" | "unknown_pricing";
    excludedReasons: Record<string, string>;
    listReferenceMicroUsd: string;
    currentMonthlyMicroUsd: string;
    afterRoutingMicroUsd: string;
    afterDowngradeMicroUsd: string;
    afterCachingMicroUsd: string;
    afterBatchMicroUsd: string;
    optimizedMonthlyMicroUsd: string;
    leversMicroUsd: {
      routing: string;
      downgrade: string;
      caching: string;
      batch: string;
      meterline20Pct: string;
    };
    monthlySavingsMicroUsd: string;
    annualSavingsMicroUsd: string;
    display: {
      currentMonthlyUsd: string;
      optimizedMonthlyUsd: string;
      monthlySavingsUsd: string;
      annualSavingsUsd: string;
    };
    workingSummary: string;
  };
}

function isModelEligible(
  model: FixtureModelRate,
  w: FixtureWorkloadInput
): { ok: true } | { ok: false; reason: string } {
  if (model.inputUsdPer1m === null || model.outputUsdPer1m === null) {
    return { ok: false, reason: "EXCLUDED_UNKNOWN_BASE_PRICING" };
  }
  if (model.contextWindow === null) {
    return { ok: false, reason: "EXCLUDED_UNKNOWN_CONTEXT_WINDOW" };
  }
  if (w.avgInputTokens + w.avgOutputTokens > model.contextWindow) {
    return { ok: false, reason: "EXCLUDED_CONTEXT_WINDOW_EXCEEDED" };
  }
  if (w.requiresToolCalling && model.toolCalling !== "supported") {
    return { ok: false, reason: "EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN" };
  }
  if (w.requiresStrictJson && model.structuredOutput !== "supported") {
    return { ok: false, reason: "EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN" };
  }
  if (
    w.qualityRequirement === "must_stay_frontier" &&
    model.qualityTier !== "high"
  ) {
    return { ok: false, reason: "EXCLUDED_BELOW_QUALITY_TIER" };
  }
  if (
    w.qualityRequirement === "good_enough" &&
    model.qualityTier === "basic"
  ) {
    return { ok: false, reason: "EXCLUDED_BELOW_QUALITY_TIER" };
  }
  return { ok: true };
}

function computeModelCostRat(params: {
  model: FixtureModelRate;
  requests: Rational;
  avgInput: bigint;
  avgOutput: bigint;
  cacheHitPctOfInput: Rational;
  cacheWritePctOfInput: Rational;
  batchShare: Rational;
}): Rational {
  const { model, requests, avgInput, avgOutput } = params;
  if (model.inputUsdPer1m === null || model.outputUsdPer1m === null) {
    throw new Error(`Missing pricing on model ${model.id}`);
  }

  const inRate = ratFromUsdPer1m(model.inputUsdPer1m);
  const outRate = ratFromUsdPer1m(model.outputUsdPer1m);
  const cacheReadRate =
    model.cachedInputUsdPer1m !== null
      ? ratFromUsdPer1m(model.cachedInputUsdPer1m)
      : inRate;
  const cacheWriteRate =
    model.cacheWriteUsdPer1m !== null
      ? ratFromUsdPer1m(model.cacheWriteUsdPer1m)
      : inRate;

  const totalInputTokens = mulRat(requests, rat(avgInput));
  const totalOutputTokens = mulRat(requests, rat(avgOutput));

  const uncachedInputShare = subRat(
    rat(1n),
    addRat(params.cacheHitPctOfInput, params.cacheWritePctOfInput)
  );

  const stdInputCost = addRat(
    addRat(
      mulRat(mulRat(totalInputTokens, uncachedInputShare), inRate),
      mulRat(mulRat(totalInputTokens, params.cacheHitPctOfInput), cacheReadRate)
    ),
    mulRat(mulRat(totalInputTokens, params.cacheWritePctOfInput), cacheWriteRate)
  );
  const stdOutputCost = mulRat(totalOutputTokens, outRate);
  const stdTotal = addRat(stdInputCost, stdOutputCost);

  if (
    params.batchShare.num === 0n ||
    model.batchInputUsdPer1m === null ||
    model.batchOutputUsdPer1m === null
  ) {
    return stdTotal;
  }

  const nonBatchShare = subRat(rat(1n), params.batchShare);
  const batchInRate = ratFromUsdPer1m(model.batchInputUsdPer1m);
  const batchOutRate = ratFromUsdPer1m(model.batchOutputUsdPer1m);

  if (model.cacheBatchStacking === "verified_stacking") {
    const batchCacheReadRate =
      model.batchCachedInputUsdPer1m !== null
        ? ratFromUsdPer1m(model.batchCachedInputUsdPer1m)
        : mulRat(cacheReadRate, rat(1n, 2n));
    const batchCacheWriteRate = mulRat(cacheWriteRate, rat(1n, 2n));

    const batchInCost = addRat(
      addRat(
        mulRat(
          mulRat(mulRat(totalInputTokens, params.batchShare), uncachedInputShare),
          batchInRate
        ),
        mulRat(
          mulRat(
            mulRat(totalInputTokens, params.batchShare),
            params.cacheHitPctOfInput
          ),
          batchCacheReadRate
        )
      ),
      mulRat(
        mulRat(
          mulRat(totalInputTokens, params.batchShare),
          params.cacheWritePctOfInput
        ),
        batchCacheWriteRate
      )
    );
    const batchOutCost = mulRat(
      mulRat(totalOutputTokens, params.batchShare),
      batchOutRate
    );
    return addRat(mulRat(stdTotal, nonBatchShare), addRat(batchInCost, batchOutCost));
  }

  const batchFlatCost = addRat(
    mulRat(mulRat(totalInputTokens, params.batchShare), batchInRate),
    mulRat(mulRat(totalOutputTokens, params.batchShare), batchOutRate)
  );
  return addRat(mulRat(stdTotal, nonBatchShare), batchFlatCost);
}

export function evaluateScenarioWithRationalRef(
  id: string,
  title: string,
  description: string,
  manualVerifyRequired: boolean,
  workloads: FixtureWorkloadInput[],
  assumptions: EngineAssumptions = DEFAULT_ENGINE_ASSUMPTIONS
): EngineScenarioFixture {
  const excludedReasons: Record<string, string> = {};
  let listRefMicro = 0n;
  let currentMicro = 0n;
  let afterRoutingMicro = 0n;
  let afterDowngradeMicro = 0n;
  let afterCachingMicro = 0n;
  let afterBatchMicro = 0n;
  let finalMicro = 0n;
  const workingNotes: string[] = [];

  let anyUnknownBaseline = false;
  let allZeroVolume = true;

  const routingSplitRat = ratFromPct(assumptions.routingEasySharePct);
  const cacheHitFrac = ratFromPct(assumptions.cacheReadHitPct);
  const cacheWriteFrac = ratFromPct(assumptions.cacheWritePct);
  const meterlineMultiplier = subRat(rat(1n), ratFromPct(assumptions.commitmentDiscountPct));

  for (const w of workloads) {
    if (w.requestsPerMonth > 0) allZeroVolume = false;

    if (
      w.currentModel.inputUsdPer1m === null ||
      w.currentModel.outputUsdPer1m === null
    ) {
      anyUnknownBaseline = true;
      excludedReasons[w.currentModel.id] = "BASELINE_UNKNOWN_PRICING";
      workingNotes.push(`${w.label}: baseline pricing unknown -> excluded`);
      continue;
    }

    const req = rat(BigInt(w.requestsPerMonth));
    const inTok = BigInt(w.avgInputTokens);
    const outTok = BigInt(w.avgOutputTokens);

    const listCostRat = computeModelCostRat({
      model: w.currentModel,
      requests: req,
      avgInput: inTok,
      avgOutput: outTok,
      cacheHitPctOfInput: rat(0n),
      cacheWritePctOfInput: rat(0n),
      batchShare: rat(0n),
    });

    const existingCacheHitOfInput = ratFromPct(w.existingCacheHitPct);
    const existingBatch = ratFromPct(w.existingBatchPct);
    const baselineRat = computeModelCostRat({
      model: w.currentModel,
      requests: req,
      avgInput: inTok,
      avgOutput: outTok,
      cacheHitPctOfInput: existingCacheHitOfInput,
      cacheWritePctOfInput: rat(0n),
      batchShare: existingBatch,
    });

    const eligiblePrimary: FixtureModelRate[] = [];
    const eligibleSmallForRouting: FixtureModelRate[] = [];

    for (const c of w.candidates) {
      const check = isModelEligible(c, w);
      if (!check.ok) {
        excludedReasons[c.id] = check.reason;
      } else {
        eligiblePrimary.push(c);
      }

      if (
        w.qualityRequirement !== "must_stay_frontier" &&
        c.inputUsdPer1m !== null &&
        c.outputUsdPer1m !== null &&
        c.contextWindow !== null &&
        w.avgInputTokens + w.avgOutputTokens <= c.contextWindow &&
        (!w.requiresToolCalling || c.toolCalling === "supported") &&
        (!w.requiresStrictJson || c.structuredOutput === "supported")
      ) {
        eligibleSmallForRouting.push(c);
      }
    }

    let primaryModel = w.currentModel;
    let primaryBaselineMatchCost = baselineRat;
    for (const c of eligiblePrimary) {
      const cCost = computeModelCostRat({
        model: c,
        requests: req,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: rat(0n),
        cacheWritePctOfInput: rat(0n),
        batchShare: rat(0n),
      });
      if (cCost.num * primaryBaselineMatchCost.den < primaryBaselineMatchCost.num * cCost.den) {
        primaryModel = c;
        primaryBaselineMatchCost = cCost;
      }
    }

    let smallModel = primaryModel;
    let smallModelListCost = primaryBaselineMatchCost;
    for (const c of eligibleSmallForRouting) {
      const cCost = computeModelCostRat({
        model: c,
        requests: req,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: rat(0n),
        cacheWritePctOfInput: rat(0n),
        batchShare: rat(0n),
      });
      if (cCost.num * smallModelListCost.den < smallModelListCost.num * cCost.den) {
        smallModel = c;
        smallModelListCost = cCost;
      }
    }

    // Lever 1: Routing partition using assumptions.routingEasySharePct
    const canRoute =
      w.qualityRequirement !== "must_stay_frontier" &&
      smallModel.id !== primaryModel.id &&
      smallModelListCost.num * baselineRat.den < baselineRat.num * smallModelListCost.den;
    const easyShare = canRoute ? routingSplitRat : rat(0n);
    const primaryShare = subRat(rat(1n), easyShare);

    const easyReq = mulRat(req, easyShare);
    const primaryReq = mulRat(req, primaryShare);

    const afterRoutingRat = addRat(
      mulRat(baselineRat, primaryShare),
      computeModelCostRat({
        model: smallModel,
        requests: easyReq,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: rat(0n),
        cacheWritePctOfInput: rat(0n),
        batchShare: rat(0n),
      })
    );

    // Lever 2: Model downgrade on primaryShare
    const primaryDowngradedCostRat =
      primaryModel.id === w.currentModel.id
        ? mulRat(baselineRat, primaryShare)
        : minRat(
            mulRat(baselineRat, primaryShare),
            computeModelCostRat({
              model: primaryModel,
              requests: primaryReq,
              avgInput: inTok,
              avgOutput: outTok,
              cacheHitPctOfInput: rat(0n),
              cacheWritePctOfInput: rat(0n),
              batchShare: rat(0n),
            })
          );

    const routedEasyCostRat = computeModelCostRat({
      model: smallModel,
      requests: easyReq,
      avgInput: inTok,
      avgOutput: outTok,
      cacheHitPctOfInput: rat(0n),
      cacheWritePctOfInput: rat(0n),
      batchShare: rat(0n),
    });

    const afterDowngradeRat = addRat(primaryDowngradedCostRat, routedEasyCostRat);

    // Lever 3: Prompt caching subject to Low-Traffic Cache Rule
    const repeatedPrefixTokens = Math.floor(
      (w.avgInputTokens * w.repeatedPrefixPct) / 100
    );
    const passesLowTrafficCacheRule =
      w.requestsPerMonth >= LOW_TRAFFIC_CACHE_MIN_REQUESTS &&
      repeatedPrefixTokens >= LOW_TRAFFIC_CACHE_MIN_PREFIX_TOKENS;

    function cachePctFor(model: FixtureModelRate): { hit: Rational; write: Rational } {
      if (w.avgInputTokens <= 0 || w.repeatedPrefixPct <= 0) {
        return { hit: rat(0n), write: rat(0n) };
      }
      if (model.cachedInputUsdPer1m === null) {
        return { hit: rat(0n), write: rat(0n) };
      }
      const prefixShare = ratFromPct(w.repeatedPrefixPct);
      if (model.id === w.currentModel.id && w.existingCacheHitPct > 0) {
        const modeledHit = mulRat(prefixShare, cacheHitFrac);
        const expandsBeyondExisting =
          modeledHit.num * existingCacheHitOfInput.den >
          existingCacheHitOfInput.num * modeledHit.den;
        if (!passesLowTrafficCacheRule || !expandsBeyondExisting) {
          return { hit: existingCacheHitOfInput, write: rat(0n) };
        }
        return {
          hit: modeledHit,
          write:
            model.cacheWriteUsdPer1m !== null
              ? mulRat(prefixShare, cacheWriteFrac)
              : rat(0n),
        };
      }
      if (!passesLowTrafficCacheRule) {
        return { hit: rat(0n), write: rat(0n) };
      }
      return {
        hit: mulRat(prefixShare, cacheHitFrac),
        write:
          model.cacheWriteUsdPer1m !== null
            ? mulRat(prefixShare, cacheWriteFrac)
            : rat(0n),
      };
    }

    const pCache = cachePctFor(primaryModel);
    const sCache = cachePctFor(smallModel);

    const preserveExistingBatchOnPrimary =
      primaryModel.id === w.currentModel.id ? existingBatch : rat(0n);

    const primaryWithCacheRat = minRat(
      primaryDowngradedCostRat,
      computeModelCostRat({
        model: primaryModel,
        requests: primaryReq,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: pCache.hit,
        cacheWritePctOfInput: pCache.write,
        batchShare: preserveExistingBatchOnPrimary,
      })
    );
    const smallWithCacheRat = minRat(
      routedEasyCostRat,
      computeModelCostRat({
        model: smallModel,
        requests: easyReq,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: sCache.hit,
        cacheWritePctOfInput: sCache.write,
        batchShare: rat(0n),
      })
    );
    const afterCachingRat = addRat(primaryWithCacheRat, smallWithCacheRat);

    // Lever 4: Batch pricing (retains existingBatch when batchEligiblePct < existingBatchPct)
    const effectiveBatchShare = ratFromPct(w.batchEligiblePct);
    const primaryBatchTarget =
      primaryModel.id === w.currentModel.id &&
      existingBatch.num * effectiveBatchShare.den >
        effectiveBatchShare.num * existingBatch.den
        ? existingBatch
        : effectiveBatchShare;

    const primaryWithBatchRat = minRat(
      primaryWithCacheRat,
      computeModelCostRat({
        model: primaryModel,
        requests: primaryReq,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: pCache.hit,
        cacheWritePctOfInput: pCache.write,
        batchShare: primaryBatchTarget,
      })
    );
    const smallWithBatchRat = minRat(
      smallWithCacheRat,
      computeModelCostRat({
        model: smallModel,
        requests: easyReq,
        avgInput: inTok,
        avgOutput: outTok,
        cacheHitPctOfInput: sCache.hit,
        cacheWritePctOfInput: sCache.write,
        batchShare: effectiveBatchShare,
      })
    );
    const afterBatchRat = addRat(primaryWithBatchRat, smallWithBatchRat);

    // Lever 5: Meterline commitment discount last
    const finalRat = w.applyMeterline20Pct
      ? mulRat(afterBatchRat, meterlineMultiplier)
      : afterBatchRat;

    const wListMicro = ratToMicroUsd(listCostRat);
    const wCurrMicro = ratToMicroUsd(baselineRat);
    const wRoutMicro = ratToMicroUsd(afterRoutingRat);
    const wDownMicro = ratToMicroUsd(afterDowngradeRat);
    const wCacheMicro = ratToMicroUsd(afterCachingRat);
    const wBatchMicro = ratToMicroUsd(afterBatchRat);
    const wFinalMicro = ratToMicroUsd(finalRat);

    listRefMicro += wListMicro;
    currentMicro += wCurrMicro;
    afterRoutingMicro += wRoutMicro;
    afterDowngradeMicro += wDownMicro;
    afterCachingMicro += wCacheMicro;
    afterBatchMicro += wBatchMicro;
    finalMicro += wFinalMicro;

    workingNotes.push(
      `${w.label}: primary=${primaryModel.id}, routed=${canRoute ? smallModel.id : "none"}, base=${formatMicroUsdAsDollars(wCurrMicro)} -> final=${formatMicroUsdAsDollars(wFinalMicro)}`
    );
  }

  const routingMicro = currentMicro - afterRoutingMicro;
  const downgradeMicro = afterRoutingMicro - afterDowngradeMicro;
  const cachingMicro = afterDowngradeMicro - afterCachingMicro;
  const batchMicro = afterCachingMicro - afterBatchMicro;
  const meterlineMicro = afterBatchMicro - finalMicro;
  const monthlySavingsMicro = currentMicro - finalMicro;
  const annualSavingsMicro = monthlySavingsMicro * 12n;

  const status: "ok" | "zero_volume" | "unknown_pricing" = anyUnknownBaseline
    ? "unknown_pricing"
    : allZeroVolume
      ? "zero_volume"
      : "ok";

  return {
    id,
    title,
    description,
    manualVerifyRequired,
    assumptions,
    workloads,
    expected: {
      status,
      excludedReasons,
      listReferenceMicroUsd: listRefMicro.toString(),
      currentMonthlyMicroUsd: currentMicro.toString(),
      afterRoutingMicroUsd: afterRoutingMicro.toString(),
      afterDowngradeMicroUsd: afterDowngradeMicro.toString(),
      afterCachingMicroUsd: afterCachingMicro.toString(),
      afterBatchMicroUsd: afterBatchMicro.toString(),
      optimizedMonthlyMicroUsd: finalMicro.toString(),
      leversMicroUsd: {
        routing: routingMicro.toString(),
        downgrade: downgradeMicro.toString(),
        caching: cachingMicro.toString(),
        batch: batchMicro.toString(),
        meterline20Pct: meterlineMicro.toString(),
      },
      monthlySavingsMicroUsd: monthlySavingsMicro.toString(),
      annualSavingsMicroUsd: annualSavingsMicro.toString(),
      display: {
        currentMonthlyUsd: formatMicroUsdAsDollars(currentMicro),
        optimizedMonthlyUsd: formatMicroUsdAsDollars(finalMicro),
        monthlySavingsUsd: formatMicroUsdAsDollars(monthlySavingsMicro),
        annualSavingsUsd: formatMicroUsdAsDollars(annualSavingsMicro),
      },
      workingSummary: workingNotes.join(" | "),
    },
  };
}

const MODEL_FRONTIER: FixtureModelRate = {
  id: "anthropic::claude-opus-5-5",
  inputUsdPer1m: 4.0,
  outputUsdPer1m: 20.0,
  cachedInputUsdPer1m: 0.2,
  cacheWriteUsdPer1m: 5.0,
  batchInputUsdPer1m: 2.0,
  batchOutputUsdPer1m: 10.0,
  batchCachedInputUsdPer1m: 0.1,
  cacheBatchStacking: "verified_stacking",
  toolCalling: "supported",
  structuredOutput: "supported",
  contextWindow: 1_000_000,
  qualityTier: "high",
  verificationStatus: "verified",
};

const MODEL_MID_NO_TOOLS: FixtureModelRate = {
  id: "synthetic::cheap-no-tools",
  inputUsdPer1m: 0.5,
  outputUsdPer1m: 1.5,
  cachedInputUsdPer1m: null,
  cacheWriteUsdPer1m: null,
  batchInputUsdPer1m: null,
  batchOutputUsdPer1m: null,
  batchCachedInputUsdPer1m: null,
  cacheBatchStacking: "non_stacking",
  toolCalling: "not_supported",
  structuredOutput: "supported",
  contextWindow: 128_000,
  qualityTier: "adequate",
  verificationStatus: "verified",
};

const MODEL_MID_VERIFIED: FixtureModelRate = {
  id: "openai::gpt-6.2-sol",
  inputUsdPer1m: 2.0,
  outputUsdPer1m: 10.0,
  cachedInputUsdPer1m: 0.1,
  cacheWriteUsdPer1m: 2.5,
  batchInputUsdPer1m: 1.0,
  batchOutputUsdPer1m: 5.0,
  batchCachedInputUsdPer1m: 0.05,
  cacheBatchStacking: "verified_stacking",
  toolCalling: "supported",
  structuredOutput: "supported",
  contextWindow: 1_050_000,
  qualityTier: "adequate",
  verificationStatus: "verified",
};

const MODEL_SMALL_VERIFIED: FixtureModelRate = {
  id: "openai::gpt-6-luna",
  inputUsdPer1m: 0.1,
  outputUsdPer1m: 0.5,
  cachedInputUsdPer1m: 0.01,
  cacheWriteUsdPer1m: 0.125,
  batchInputUsdPer1m: 0.05,
  batchOutputUsdPer1m: 0.25,
  batchCachedInputUsdPer1m: 0.005,
  cacheBatchStacking: "verified_stacking",
  toolCalling: "supported",
  structuredOutput: "supported",
  contextWindow: 1_050_000,
  qualityTier: "basic",
  verificationStatus: "verified",
};

const MODEL_GROQ_NON_STACKING: FixtureModelRate = {
  id: "groq::openai/gpt-oss-120b",
  inputUsdPer1m: 0.33,
  outputUsdPer1m: 0.71,
  cachedInputUsdPer1m: 0.165,
  cacheWriteUsdPer1m: null,
  batchInputUsdPer1m: 0.165,
  batchOutputUsdPer1m: 0.355,
  batchCachedInputUsdPer1m: null,
  cacheBatchStacking: "non_stacking",
  toolCalling: "supported",
  structuredOutput: "supported",
  contextWindow: 131_072,
  qualityTier: "adequate",
  verificationStatus: "verified",
};

const MODEL_UNKNOWN_PRICE: FixtureModelRate = {
  id: "groq::meta-llama/llama-3.3-70b-versatile",
  inputUsdPer1m: null,
  outputUsdPer1m: null,
  cachedInputUsdPer1m: null,
  cacheWriteUsdPer1m: null,
  batchInputUsdPer1m: null,
  batchOutputUsdPer1m: null,
  batchCachedInputUsdPer1m: null,
  cacheBatchStacking: "non_stacking",
  toolCalling: "unknown",
  structuredOutput: "unknown",
  contextWindow: 131_072,
  qualityTier: "adequate",
  verificationStatus: "unverified",
};

function makeWorkload(
  overrides: Partial<FixtureWorkloadInput>
): FixtureWorkloadInput {
  return {
    label: "Workload",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    repeatedPrefixPct: 0,
    batchEligiblePct: 0,
    existingCacheHitPct: 0,
    existingBatchPct: 0,
    qualityRequirement: "good_enough",
    requiresToolCalling: false,
    requiresStrictJson: false,
    applyMeterline20Pct: false,
    currentModel: MODEL_FRONTIER,
    candidates: [MODEL_MID_VERIFIED, MODEL_SMALL_VERIFIED],
    ...overrides,
  };
}

export function buildAllEngineFixtures(): EngineScenarioFixture[] {
  return [
    evaluateScenarioWithRationalRef(
      "01_zero_requests",
      "Zero requests",
      "Zero monthly requests must produce $0.00 baseline, $0.00 savings, and no division-by-zero NaN.",
      false,
      [makeWorkload({ requestsPerMonth: 0, repeatedPrefixPct: 50, batchEligiblePct: 50, applyMeterline20Pct: true })]
    ),
    evaluateScenarioWithRationalRef(
      "02_zero_input_tokens",
      "Zero input tokens",
      "Zero input tokens bills output tokens normally and yields $0 caching savings.",
      false,
      [makeWorkload({ avgInputTokens: 0, avgOutputTokens: 1_000, repeatedPrefixPct: 80, qualityRequirement: "must_stay_frontier" })]
    ),
    evaluateScenarioWithRationalRef(
      "03_existing_cache_discount",
      "Existing cache discount (incremental baseline)",
      "Model already caches 50% of input at $0.20/1M instead of $4/1M; savings must be measured against discounted baseline, not list price.",
      true,
      [
        makeWorkload({
          requestsPerMonth: 100_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          existingCacheHitPct: 50,
          repeatedPrefixPct: 50,
          qualityRequirement: "must_stay_frontier",
          candidates: [],
          applyMeterline20Pct: true,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "04_existing_batch_discount",
      "Existing batch discount",
      "Workload already runs 100% on Batch API; batch lever adds $0 new savings.",
      false,
      [
        makeWorkload({
          requestsPerMonth: 50_000,
          avgInputTokens: 1_000,
          avgOutputTokens: 500,
          existingBatchPct: 100,
          batchEligiblePct: 100,
          qualityRequirement: "must_stay_frontier",
          candidates: [],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "05_incompatible_model_excluded",
      "Incompatible model excluded",
      "Cheaper model lacking toolCalling must be excluded with EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN.",
      false,
      [
        makeWorkload({
          requiresToolCalling: true,
          qualityRequirement: "good_enough",
          candidates: [MODEL_MID_NO_TOOLS, MODEL_MID_VERIFIED],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "06_unknown_pricing_excluded",
      "Unknown pricing excluded",
      "Unverified/null-priced candidate is excluded, and null-priced baseline reports unknown_pricing.",
      false,
      [
        makeWorkload({
          currentModel: MODEL_UNKNOWN_PRICE,
          candidates: [MODEL_SMALL_VERIFIED],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "07_multiple_workloads_summed",
      "Multiple workloads summed",
      "Two distinct workloads aggregate cleanly and annual equals 12 x monthly.",
      true,
      [
        makeWorkload({
          label: "Chat Assistant",
          requestsPerMonth: 100_000,
          avgInputTokens: 1_000,
          avgOutputTokens: 500,
          qualityRequirement: "good_enough",
          candidates: [MODEL_MID_VERIFIED],
        }),
        makeWorkload({
          label: "Ticket Tagger",
          requestsPerMonth: 200_000,
          avgInputTokens: 500,
          avgOutputTokens: 100,
          qualityRequirement: "cheapest_that_works",
          candidates: [MODEL_SMALL_VERIFIED],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "08_routing_split_partitions_correctly",
      "Routing split partitions traffic",
      "40% easy traffic routes to small model while 60% stays on primary downgrade pool without double-counting.",
      true,
      [
        makeWorkload({
          requestsPerMonth: 100_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          qualityRequirement: "good_enough",
          candidates: [MODEL_MID_VERIFIED, MODEL_SMALL_VERIFIED],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "09_cache_and_batch_overlap",
      "Cache + batch overlap (non-stacking provider)",
      "On Groq non-stacking policy, batch tokens do not also claim cache discounts.",
      false,
      [
        makeWorkload({
          currentModel: MODEL_GROQ_NON_STACKING,
          candidates: [],
          requestsPerMonth: 1_000_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 60,
          batchEligiblePct: 50,
          qualityRequirement: "must_stay_frontier",
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "10_meterline_20pct_applied_once",
      "Meterline 20% commitment applied once last",
      "20% committed discount applies once to post-optimization spend after downgrade + caching + batch.",
      false,
      [
        makeWorkload({
          requestsPerMonth: 100_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 60,
          batchEligiblePct: 40,
          qualityRequirement: "cheapest_that_works",
          candidates: [MODEL_SMALL_VERIFIED],
          applyMeterline20Pct: true,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "11_annual_equals_12x_monthly",
      "Annual equals 12x monthly invariant",
      "Verifies exact annual = 12 * monthly savings in micro-dollars.",
      false,
      [
        makeWorkload({
          requestsPerMonth: 250_000,
          avgInputTokens: 1_200,
          avgOutputTokens: 300,
          qualityRequirement: "cheapest_that_works",
          candidates: [MODEL_SMALL_VERIFIED],
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "12_already_optimal_zero_savings",
      "Already optimal setup (zero savings)",
      "Workload already uses cheapest qualified model with no prefix/batch eligibility; savings = $0.00.",
      false,
      [
        makeWorkload({
          currentModel: MODEL_SMALL_VERIFIED,
          candidates: [MODEL_MID_VERIFIED, MODEL_FRONTIER],
          qualityRequirement: "cheapest_that_works",
          applyMeterline20Pct: false,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "13_very_large_workload",
      "Very large workload (no overflow)",
      "50,000,000 monthly requests x 4,000 input / 1,000 output tokens handled cleanly via BigInt.",
      false,
      [
        makeWorkload({
          requestsPerMonth: 50_000_000,
          avgInputTokens: 4_000,
          avgOutputTokens: 1_000,
          qualityRequirement: "cheapest_that_works",
          candidates: [MODEL_SMALL_VERIFIED],
          applyMeterline20Pct: true,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "14_rounding_edge_case",
      "Half-up micro-dollar & cent rounding edge case",
      "Odd token counts and fractional micro-dollars preserve exact lever-sum telescoping (low-traffic cache yields $0 below 1,000 req).",
      false,
      [
        makeWorkload({
          requestsPerMonth: 333,
          avgInputTokens: 777,
          avgOutputTokens: 111,
          repeatedPrefixPct: 33,
          batchEligiblePct: 25,
          qualityRequirement: "good_enough",
          candidates: [MODEL_MID_VERIFIED, MODEL_SMALL_VERIFIED],
          applyMeterline20Pct: true,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "15_low_traffic_cache_threshold",
      "Low-traffic cache threshold (cache savings = $0)",
      "500 requests/month (< 1,000 min) and 1,000 repeated prefix tokens (< 1,024 min) produce $0.00 caching savings under conservative low-traffic cache rule.",
      false,
      [
        makeWorkload({
          requestsPerMonth: 500,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 50,
          batchEligiblePct: 0,
          qualityRequirement: "must_stay_frontier",
          candidates: [],
          applyMeterline20Pct: false,
        }),
      ]
    ),
    evaluateScenarioWithRationalRef(
      "16_cache_expansion_with_existing_batch",
      "Cache expansion with existing batch retained (trial 43)",
      "Modeled cache hit (21% * 63% = 13.23%) exceeds existingCacheHitPct (6%) while retaining existingBatchPct (15%) across caching and expanding batch to 30%.",
      true,
      [
        makeWorkload({
          requestsPerMonth: 576_700,
          avgInputTokens: 23_383,
          avgOutputTokens: 597,
          repeatedPrefixPct: 21,
          batchEligiblePct: 30,
          existingCacheHitPct: 6,
          existingBatchPct: 15,
          qualityRequirement: "must_stay_frontier",
          candidates: [
            MODEL_MID_VERIFIED,
            MODEL_SMALL_VERIFIED,
            MODEL_GROQ_NON_STACKING,
          ],
          applyMeterline20Pct: false,
        }),
      ],
      {
        routingEasySharePct: 24,
        cacheReadHitPct: 63,
        cacheWritePct: 12,
        commitmentDiscountPct: 12,
      }
    ),
  ];
}

async function main(): Promise<void> {
  const fixtures = buildAllEngineFixtures();
  const outPath = path.join(
    process.cwd(),
    "tests",
    "engine",
    "fixtures.json"
  );
  await writeFile(
    outPath,
    JSON.stringify({ schemaVersion: "2.0", fixtures }, null, 2) + "\n",
    "utf8"
  );
  console.log(`Generated ${fixtures.length} engine fixtures -> ${outPath}`);
  for (const f of fixtures) {
    console.log(
      `${f.id} | manual=${f.manualVerifyRequired} | curr=${f.expected.display.currentMonthlyUsd} | opt=${f.expected.display.optimizedMonthlyUsd} | save=${f.expected.display.monthlySavingsUsd}/mo (${f.expected.display.annualSavingsUsd}/yr) | levers=${JSON.stringify(f.expected.leversMicroUsd)}`
    );
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
