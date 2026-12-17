import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  type EngineAssumptions,
  resolveEngineAssumptions,
} from "./assumptions";
import { normalizeCatalogModel } from "./catalog-adapter";
import {
  evaluateCacheUsability,
  evaluateModelRequirements,
} from "./gating";
import {
  assertRunDateFormat,
  formatMicroUsd,
  formatSavingsPct,
  minBigInt,
  PARTS_PER_MILLION,
  PARTS_PER_TRILLION,
  pctToPartsPerMillion,
  subUnitsToMicroUsd,
  usdPer1mToPicoPerToken,
} from "./money";
import type {
  EngineCatalogModelInput,
  EngineReport,
  EngineWorkloadInput,
  ExclusionReasonCode,
  ExpiredPricingWarning,
  ModelExclusionRecord,
  NormalizedEngineModel,
  QualifiedAlternative,
  WorkloadReport,
} from "./types";

interface PoolCostParams {
  model: NormalizedEngineModel;
  requestsPerMonth: bigint;
  avgInputTokens: bigint;
  avgOutputTokens: bigint;
  poolSharePpm: bigint; // 10^6 scale
  cacheHitInputPpt: bigint; // 10^12 scale (share of total input tokens)
  cacheWriteInputPpt: bigint; // 10^12 scale (share of total input tokens)
  batchSharePpm: bigint; // 10^6 scale
}

/**
 * Computes exact pool cost at `10^-42 USD` integer sub-unit precision (`pool42`),
 * using zero floats. Multiply by `PARTS_PER_MILLION` (`10^6`) to reach `10^-48 USD`.
 */
function computePoolCost42(params: PoolCostParams): bigint {
  const {
    model,
    requestsPerMonth,
    avgInputTokens,
    avgOutputTokens,
    poolSharePpm,
    cacheHitInputPpt,
    cacheWriteInputPpt,
    batchSharePpm,
  } = params;

  if (
    model.inputUsdPer1m === null ||
    model.outputUsdPer1m === null ||
    requestsPerMonth === 0n ||
    poolSharePpm === 0n
  ) {
    return 0n;
  }

  const inRate = usdPer1mToPicoPerToken(model.inputUsdPer1m);
  const outRate = usdPer1mToPicoPerToken(model.outputUsdPer1m);
  const cacheReadRate =
    model.cachedInputUsdPer1m.status === "offered" &&
    model.cachedInputUsdPer1m.value !== null
      ? usdPer1mToPicoPerToken(model.cachedInputUsdPer1m.value)
      : inRate;
  const cacheWriteRate =
    model.cacheWriteUsdPer1m.status === "offered" &&
    model.cacheWriteUsdPer1m.value !== null
      ? usdPer1mToPicoPerToken(model.cacheWriteUsdPer1m.value)
      : inRate;

  const totalIn = requestsPerMonth * avgInputTokens;
  const totalOut = requestsPerMonth * avgOutputTokens;
  const uncachedInPpt = PARTS_PER_TRILLION - (cacheHitInputPpt + cacheWriteInputPpt);

  const hasOfferedBatch =
    batchSharePpm > 0n &&
    model.batchInputUsdPer1m.status === "offered" &&
    model.batchInputUsdPer1m.value !== null &&
    model.batchOutputUsdPer1m.status === "offered" &&
    model.batchOutputUsdPer1m.value !== null;

  const effectiveBatchPpm = hasOfferedBatch ? batchSharePpm : 0n;
  const nonBatchPpm = PARTS_PER_MILLION - effectiveBatchPpm;

  const stdWeightedInputRate =
    uncachedInPpt * inRate +
    cacheHitInputPpt * cacheReadRate +
    cacheWriteInputPpt * cacheWriteRate;

  const stdInput42 =
    poolSharePpm * nonBatchPpm * totalIn * stdWeightedInputRate;
  const stdOutput42 =
    poolSharePpm * nonBatchPpm * PARTS_PER_TRILLION * totalOut * outRate;
  const stdTotal42 = stdInput42 + stdOutput42;

  if (effectiveBatchPpm === 0n) {
    return stdTotal42;
  }

  const batchInRate = usdPer1mToPicoPerToken(model.batchInputUsdPer1m.value!);
  const batchOutRate = usdPer1mToPicoPerToken(model.batchOutputUsdPer1m.value!);

  if (model.cacheBatchStacking === "verified_stacking") {
    const batchCacheReadRate =
      model.batchCachedInputUsdPer1m.status === "offered" &&
      model.batchCachedInputUsdPer1m.value !== null
        ? usdPer1mToPicoPerToken(model.batchCachedInputUsdPer1m.value)
        : cacheReadRate / 2n;
    const batchCacheWriteRate = cacheWriteRate / 2n;

    const batchWeightedInputRate =
      uncachedInPpt * batchInRate +
      cacheHitInputPpt * batchCacheReadRate +
      cacheWriteInputPpt * batchCacheWriteRate;

    const batchInput42 =
      poolSharePpm * effectiveBatchPpm * totalIn * batchWeightedInputRate;
    const batchOutput42 =
      poolSharePpm * effectiveBatchPpm * PARTS_PER_TRILLION * totalOut * batchOutRate;
    return stdTotal42 + batchInput42 + batchOutput42;
  }

  // Non-stacking or stacking_unverified: batch requests pay flat batch rate without cache stacking.
  const batchInput42 =
    poolSharePpm * effectiveBatchPpm * PARTS_PER_TRILLION * totalIn * batchInRate;
  const batchOutput42 =
    poolSharePpm * effectiveBatchPpm * PARTS_PER_TRILLION * totalOut * batchOutRate;
  return stdTotal42 + batchInput42 + batchOutput42;
}

function validateWorkload(w: EngineWorkloadInput): void {
  if (!Number.isInteger(w.requestsPerMonth) || w.requestsPerMonth < 0) {
    throw new RangeError(
      `Workload '${w.label}': requestsPerMonth must be non-negative integer`
    );
  }
  if (!Number.isInteger(w.avgInputTokens) || w.avgInputTokens < 0) {
    throw new RangeError(
      `Workload '${w.label}': avgInputTokens must be non-negative integer`
    );
  }
  if (!Number.isInteger(w.avgOutputTokens) || w.avgOutputTokens < 0) {
    throw new RangeError(
      `Workload '${w.label}': avgOutputTokens must be non-negative integer`
    );
  }
  for (const pctField of [
    "repeatedPrefixPct",
    "batchEligiblePct",
    "existingCacheHitPct",
    "existingBatchPct",
  ] as const) {
    const val = w[pctField];
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      throw new RangeError(
        `Workload '${w.label}': ${pctField} must be within [0, 100], got ${val}`
      );
    }
  }
}

function buildDisplaySummary(
  currentMicro: bigint,
  independentMicro: bigint,
  finalMicro: bigint
) {
  const monthlySavings = currentMicro - finalMicro;
  return {
    currentMonthlyUsd: formatMicroUsd(currentMicro),
    independentOptimizedMonthlyUsd: formatMicroUsd(independentMicro),
    finalMonthlyUsd: formatMicroUsd(finalMicro),
    monthlySavingsUsd: formatMicroUsd(monthlySavings),
    annualSavingsUsd: formatMicroUsd(monthlySavings * 12n),
    savingsPct: formatSavingsPct(currentMicro, monthlySavings),
  };
}

function assertMicroInvariant(
  context: string,
  currentMicro: bigint,
  finalMicro: bigint,
  levers: {
    routing: bigint;
    downgrade: bigint;
    caching: bigint;
    batch: bigint;
    meterline20Pct: bigint;
  }
): void {
  const sum =
    levers.routing +
    levers.downgrade +
    levers.caching +
    levers.batch +
    levers.meterline20Pct;
  const expectedDiff = currentMicro - finalMicro;
  if (sum !== expectedDiff) {
    throw new Error(
      `Invariant violation in ${context}: lever sum (${sum}) !== current - final (${expectedDiff})`
    );
  }
  if (finalMicro > currentMicro) {
    throw new Error(
      `Invariant violation in ${context}: optimized spend (${finalMicro}) exceeds baseline (${currentMicro})`
    );
  }
}

/**
 * Pure deterministic Meterline optimization engine entrypoint.
 * Never reads global assumptions, never accesses DB/network/filesystem, and never reads Date.now().
 */
export function computeReport(
  catalog: ReadonlyArray<VerifiedCatalogEntry | EngineCatalogModelInput>,
  workloads: ReadonlyArray<EngineWorkloadInput>,
  assumptions: EngineAssumptions,
  runDate: string
): EngineReport {
  const validatedRunDate = assertRunDateFormat(runDate);
  const resolvedAssumptions = resolveEngineAssumptions(assumptions);

  const normalizedModels = catalog.map((raw) =>
    normalizeCatalogModel(raw, validatedRunDate)
  );
  const modelById = new Map<string, NormalizedEngineModel>();
  const pricingCheckedAtDates: Record<string, string> = {};
  const expiredPricingModels: ExpiredPricingWarning[] = [];

  for (const model of normalizedModels) {
    modelById.set(model.id, model);
    pricingCheckedAtDates[model.id] = model.checkedAt;
    if (model.isPricingExpired && model.validUntil !== null) {
      expiredPricingModels.push({
        modelId: model.id,
        validUntil: model.validUntil,
        expiredFields: model.expiredFields,
        sourceUrl: model.sourceUrl,
      });
    }
  }

  const checkedDates = Object.values(pricingCheckedAtDates).sort();
  const oldestPricingCheckedAt = checkedDates[0] ?? null;
  const newestPricingCheckedAt =
    checkedDates.length > 0 ? checkedDates[checkedDates.length - 1]! : null;

  const routingSplitPpm = pctToPartsPerMillion(
    resolvedAssumptions.routingEasySharePct
  );
  const cacheHitFracPpm = pctToPartsPerMillion(
    resolvedAssumptions.cacheReadHitPct
  );
  const cacheWriteFracPpm = pctToPartsPerMillion(
    resolvedAssumptions.cacheWritePct
  );
  const meterlineFactorPpm =
    PARTS_PER_MILLION -
    pctToPartsPerMillion(resolvedAssumptions.commitmentDiscountPct);

  const workloadReports: WorkloadReport[] = [];
  const allExcluded: Array<ModelExclusionRecord & { workloadLabel: string }> =
    [];

  let totalListRef48 = 0n;
  let totalCurrent48 = 0n;
  let totalRouting48 = 0n;
  let totalDowngrade48 = 0n;
  let totalCaching48 = 0n;
  let totalBatch48 = 0n;
  let totalFinal48 = 0n;

  let anyUnknownBaseline = false;
  let allZeroVolume = workloads.length > 0;

  for (let wIdx = 0; wIdx < workloads.length; wIdx += 1) {
    const w = workloads[wIdx]!;
    validateWorkload(w);
    const workloadId = w.id ?? `workload_${wIdx + 1}`;
    if (w.requestsPerMonth > 0) {
      allZeroVolume = false;
    }

    const currentModel = modelById.get(w.currentModelId);
    const excludedModels: ModelExclusionRecord[] = [];
    const excludedReasons: Record<string, ExclusionReasonCode> = {};
    const notices: ExclusionReasonCode[] = [];
    const reasons: string[] = [];

    const recordExclusion = (
      modelId: string,
      reasonCode: ExclusionReasonCode,
      detail: string
    ) => {
      if (!(modelId in excludedReasons)) {
        excludedReasons[modelId] = reasonCode;
        const entry = { modelId, reasonCode, detail };
        excludedModels.push(entry);
        allExcluded.push({ workloadLabel: w.label, ...entry });
      }
    };

    if (!currentModel) {
      anyUnknownBaseline = true;
      recordExclusion(
        w.currentModelId,
        "BASELINE_MODEL_NOT_FOUND",
        `Current model '${w.currentModelId}' not found in provided catalog.`
      );
      workloadReports.push({
        id: workloadId,
        label: w.label,
        status: "unknown_pricing",
        currentModelId: w.currentModelId,
        recommendedPrimaryModelId: null,
        recommendedRoutedModelId: null,
        listReferenceMicroUsd: 0n,
        currentMonthlyMicroUsd: 0n,
        afterRoutingMicroUsd: 0n,
        afterDowngradeMicroUsd: 0n,
        afterCachingMicroUsd: 0n,
        afterBatchMicroUsd: 0n,
        independentOptimizedMonthlyMicroUsd: 0n,
        finalMonthlyMicroUsd: 0n,
        monthlySavingsMicroUsd: 0n,
        annualSavingsMicroUsd: 0n,
        leversMicroUsd: {
          routing: 0n,
          downgrade: 0n,
          caching: 0n,
          batch: 0n,
          meterline20Pct: 0n,
        },
        display: buildDisplaySummary(0n, 0n, 0n),
        excludedModels,
        excludedReasons,
        notices: ["BASELINE_MODEL_NOT_FOUND"],
        qualifiedAlternatives: [],
        reasons: [`Current model '${w.currentModelId}' was not found in catalog.`],
      });
      continue;
    }

    if (
      currentModel.inputUsdPer1m === null ||
      currentModel.outputUsdPer1m === null
    ) {
      anyUnknownBaseline = true;
      recordExclusion(
        currentModel.id,
        "BASELINE_UNKNOWN_PRICING",
        `Baseline model '${currentModel.id}' lacks known input/output pricing.`
      );
      if (currentModel.isPricingExpired) {
        notices.push("PRICING_EXPIRED_AFTER_VALID_UNTIL");
      }
      workloadReports.push({
        id: workloadId,
        label: w.label,
        status: "unknown_pricing",
        currentModelId: currentModel.id,
        recommendedPrimaryModelId: null,
        recommendedRoutedModelId: null,
        listReferenceMicroUsd: 0n,
        currentMonthlyMicroUsd: 0n,
        afterRoutingMicroUsd: 0n,
        afterDowngradeMicroUsd: 0n,
        afterCachingMicroUsd: 0n,
        afterBatchMicroUsd: 0n,
        independentOptimizedMonthlyMicroUsd: 0n,
        finalMonthlyMicroUsd: 0n,
        monthlySavingsMicroUsd: 0n,
        annualSavingsMicroUsd: 0n,
        leversMicroUsd: {
          routing: 0n,
          downgrade: 0n,
          caching: 0n,
          batch: 0n,
          meterline20Pct: 0n,
        },
        display: buildDisplaySummary(0n, 0n, 0n),
        excludedModels,
        excludedReasons,
        notices,
        qualifiedAlternatives: [],
        reasons: [
          `Baseline pricing for '${currentModel.id}' is unknown; cannot fabricate baseline spend.`,
        ],
      });
      continue;
    }

    if (currentModel.isPricingExpired) {
      notices.push("PRICING_EXPIRED_AFTER_VALID_UNTIL");
      reasons.push(
        `Pricing for ${currentModel.id} passed validUntil (${currentModel.validUntil}); expired fields treated as unknown.`
      );
    }

    if (w.requestsPerMonth === 0) {
      notices.push("ZERO_REQUESTS");
      reasons.push("Workload has 0 monthly requests (spend and savings = $0.00).");
    }
    if (w.avgInputTokens === 0) {
      notices.push("ZERO_INPUT_TOKENS");
      reasons.push(
        "Workload has 0 input tokens; output tokens billed normally and caching skipped."
      );
    }

    const req = BigInt(w.requestsPerMonth);
    const inTok = BigInt(w.avgInputTokens);
    const outTok = BigInt(w.avgOutputTokens);

    // Baseline cost with existing cache & batch discounts (never counted as new savings)
    const existingCacheHitPpt =
      pctToPartsPerMillion(w.existingCacheHitPct) * PARTS_PER_MILLION;
    const existingBatchPpm = pctToPartsPerMillion(w.existingBatchPct);

    const listCost42 = computePoolCost42({
      model: currentModel,
      requestsPerMonth: req,
      avgInputTokens: inTok,
      avgOutputTokens: outTok,
      poolSharePpm: PARTS_PER_MILLION,
      cacheHitInputPpt: 0n,
      cacheWriteInputPpt: 0n,
      batchSharePpm: 0n,
    });

    const baseline42 = computePoolCost42({
      model: currentModel,
      requestsPerMonth: req,
      avgInputTokens: inTok,
      avgOutputTokens: outTok,
      poolSharePpm: PARTS_PER_MILLION,
      cacheHitInputPpt: existingCacheHitPpt,
      cacheWriteInputPpt: 0n,
      batchSharePpm: existingBatchPpm,
    });

    const candidatePool = w.candidateModelIds
      ? w.candidateModelIds
          .map((id) => modelById.get(id))
          .filter((m): m is NormalizedEngineModel => m !== undefined)
      : normalizedModels.filter((m) => m.id !== currentModel.id);

    const eligiblePrimary: NormalizedEngineModel[] = [];
    const eligibleRouting: NormalizedEngineModel[] = [];
    const qualifiedAlternatives: QualifiedAlternative[] = [];

    for (const cand of candidatePool) {
      if (cand.isPricingExpired && !notices.includes("PRICING_EXPIRED_AFTER_VALID_UNTIL")) {
        notices.push("PRICING_EXPIRED_AFTER_VALID_UNTIL");
      }

      const primaryCheck = evaluateModelRequirements(cand, w, {
        checkQualityTier: true,
      });
      if (!primaryCheck.eligible) {
        recordExclusion(cand.id, primaryCheck.reasonCode, primaryCheck.detail);
      } else {
        eligiblePrimary.push(cand);
        const candFull42 = computePoolCost42({
          model: cand,
          requestsPerMonth: req,
          avgInputTokens: inTok,
          avgOutputTokens: outTok,
          poolSharePpm: PARTS_PER_MILLION,
          cacheHitInputPpt: 0n,
          cacheWriteInputPpt: 0n,
          batchSharePpm: 0n,
        });
        const candMicro = subUnitsToMicroUsd(candFull42 * PARTS_PER_MILLION);
        qualifiedAlternatives.push({
          modelId: cand.id,
          hostProvider: cand.hostProvider,
          creator: cand.creator,
          tierSlot: cand.tierSlot,
          qualityTier: cand.qualityTier,
          verificationStatus: cand.verificationStatus,
          primaryMonthlyMicroUsd: candMicro,
          displayPrimaryMonthlyUsd: formatMicroUsd(candMicro),
        });
      }

      if (w.qualityRequirement !== "must_stay_frontier") {
        const routeCheck = evaluateModelRequirements(cand, w, {
          checkQualityTier: false,
        });
        if (routeCheck.eligible) {
          eligibleRouting.push(cand);
        }
      }
    }

    qualifiedAlternatives.sort((a, b) =>
      a.primaryMonthlyMicroUsd < b.primaryMonthlyMicroUsd
        ? -1
        : a.primaryMonthlyMicroUsd > b.primaryMonthlyMicroUsd
          ? 1
          : 0
    );

    // Choose cheapest eligible primary downgrade model (list cost <= baseline cost)
    let primaryModel = currentModel;
    let primaryBestFullCost42 = baseline42;
    for (const cand of eligiblePrimary) {
      const cCost42 = computePoolCost42({
        model: cand,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: PARTS_PER_MILLION,
        cacheHitInputPpt: 0n,
        cacheWriteInputPpt: 0n,
        batchSharePpm: 0n,
      });
      if (cCost42 < primaryBestFullCost42) {
        primaryModel = cand;
        primaryBestFullCost42 = cCost42;
      }
    }

    // Choose cheapest eligible small model for routing easy traffic
    let smallModel = primaryModel;
    let smallBestFullCost42 = primaryBestFullCost42;
    for (const cand of eligibleRouting) {
      const cCost42 = computePoolCost42({
        model: cand,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: PARTS_PER_MILLION,
        cacheHitInputPpt: 0n,
        cacheWriteInputPpt: 0n,
        batchSharePpm: 0n,
      });
      if (cCost42 < smallBestFullCost42) {
        smallModel = cand;
        smallBestFullCost42 = cCost42;
      }
    }

    // Lever 1: Routing Partition
    const canRoute =
      w.qualityRequirement !== "must_stay_frontier" &&
      routingSplitPpm > 0n &&
      smallModel.id !== primaryModel.id &&
      smallBestFullCost42 < baseline42;

    const easySharePpm = canRoute ? routingSplitPpm : 0n;
    const primarySharePpm = PARTS_PER_MILLION - easySharePpm;

    const baselineOnPrimary42 = computePoolCost42({
      model: currentModel,
      requestsPerMonth: req,
      avgInputTokens: inTok,
      avgOutputTokens: outTok,
      poolSharePpm: primarySharePpm,
      cacheHitInputPpt: existingCacheHitPpt,
      cacheWriteInputPpt: 0n,
      batchSharePpm: existingBatchPpm,
    });
    const routedEasy42 = computePoolCost42({
      model: smallModel,
      requestsPerMonth: req,
      avgInputTokens: inTok,
      avgOutputTokens: outTok,
      poolSharePpm: easySharePpm,
      cacheHitInputPpt: 0n,
      cacheWriteInputPpt: 0n,
      batchSharePpm: 0n,
    });
    const afterRouting42 = baselineOnPrimary42 + routedEasy42;

    // Lever 2: Model Downgrade (only on primarySharePpm)
    const primaryDowngradeCandidate42 =
      primaryModel.id === currentModel.id
        ? baselineOnPrimary42
        : computePoolCost42({
            model: primaryModel,
            requestsPerMonth: req,
            avgInputTokens: inTok,
            avgOutputTokens: outTok,
            poolSharePpm: primarySharePpm,
            cacheHitInputPpt: 0n,
            cacheWriteInputPpt: 0n,
            batchSharePpm: 0n,
          });
    const primaryDowngraded42 = minBigInt(
      baselineOnPrimary42,
      primaryDowngradeCandidate42
    );
    const afterDowngrade42 = primaryDowngraded42 + routedEasy42;

    if (canRoute) {
      reasons.push(
        `Routing split (${resolvedAssumptions.routingEasySharePct}% easy traffic) assigned to ${smallModel.id}.`
      );
    }
    if (primaryModel.id !== currentModel.id) {
      reasons.push(
        `Primary pool downgraded from ${currentModel.id} to ${primaryModel.id}.`
      );
    }

    // Lever 3: Prompt Caching (subject to Low-Traffic Cache Rule + usability check)
    const repeatedPrefixTokens = Math.floor(
      (w.avgInputTokens * w.repeatedPrefixPct) / 100
    );
    const passesLowTrafficCacheRule =
      w.requestsPerMonth >= resolvedAssumptions.lowTrafficMinRequests &&
      repeatedPrefixTokens >= resolvedAssumptions.lowTrafficMinPrefixTokens;

    if (
      w.requestsPerMonth > 0 &&
      w.avgInputTokens > 0 &&
      w.repeatedPrefixPct > 0 &&
      !passesLowTrafficCacheRule
    ) {
      notices.push("CACHE_BELOW_LOW_TRAFFIC_THRESHOLD");
      reasons.push(
        `Prompt caching yielded $0.00 (requests=${w.requestsPerMonth} < ${resolvedAssumptions.lowTrafficMinRequests} or prefixTokens=${repeatedPrefixTokens} < ${resolvedAssumptions.lowTrafficMinPrefixTokens}).`
      );
    }

    function cachePptFor(
      model: NormalizedEngineModel
    ): { hit: bigint; write: bigint } {
      if (w.avgInputTokens <= 0 || w.repeatedPrefixPct <= 0) {
        return { hit: 0n, write: 0n };
      }
      if (model.cachedInputUsdPer1m.status !== "offered") {
        return { hit: 0n, write: 0n };
      }

      if (model.id === currentModel!.id && w.existingCacheHitPct > 0) {
        // Existing caching baseline already in effect; do not claim cache writes if caching stays at existing hit level
        const cacheUsability = evaluateCacheUsability(model);
        if (!cacheUsability.eligible) {
          recordExclusion(model.id, cacheUsability.reasonCode, cacheUsability.detail);
          return { hit: existingCacheHitPpt, write: 0n };
        }
        const prefixPpm = pctToPartsPerMillion(w.repeatedPrefixPct);
        const modeledHitPpt = prefixPpm * cacheHitFracPpm;
        if (!passesLowTrafficCacheRule || modeledHitPpt <= existingCacheHitPpt) {
          return { hit: existingCacheHitPpt, write: 0n };
        }
        return {
          hit: modeledHitPpt,
          write:
            model.cacheWriteUsdPer1m.status === "offered"
              ? prefixPpm * cacheWriteFracPpm
              : 0n,
        };
      }

      const cacheUsability = evaluateCacheUsability(model);
      if (!cacheUsability.eligible) {
        recordExclusion(model.id, cacheUsability.reasonCode, cacheUsability.detail);
        if (!notices.includes(cacheUsability.reasonCode)) {
          notices.push(cacheUsability.reasonCode);
        }
        return { hit: 0n, write: 0n };
      }

      if (!passesLowTrafficCacheRule) {
        return { hit: 0n, write: 0n };
      }

      const prefixPpm = pctToPartsPerMillion(w.repeatedPrefixPct);
      return {
        hit: prefixPpm * cacheHitFracPpm,
        write:
          model.cacheWriteUsdPer1m.status === "offered"
            ? prefixPpm * cacheWriteFracPpm
            : 0n,
      };
    }

    const pCache = cachePptFor(primaryModel);
    const sCache = cachePptFor(smallModel);

    // If staying on currentModel with existingBatchPct > 0, preserve existing batch on currentModel at caching stage only if not already baked
    const preserveExistingBatchOnPrimary =
      primaryModel.id === currentModel.id ? existingBatchPpm : 0n;

    const primaryWithCache42 = minBigInt(
      primaryDowngraded42,
      computePoolCost42({
        model: primaryModel,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: primarySharePpm,
        cacheHitInputPpt: pCache.hit,
        cacheWriteInputPpt: pCache.write,
        batchSharePpm: preserveExistingBatchOnPrimary,
      })
    );
    const smallWithCache42 = minBigInt(
      routedEasy42,
      computePoolCost42({
        model: smallModel,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: easySharePpm,
        cacheHitInputPpt: sCache.hit,
        cacheWriteInputPpt: sCache.write,
        batchSharePpm: 0n,
      })
    );
    const afterCaching42 = primaryWithCache42 + smallWithCache42;

    // Lever 4: Batch Pricing
    const effectiveBatchPpm = pctToPartsPerMillion(w.batchEligiblePct);
    const primaryBatchTargetPpm =
      primaryModel.id === currentModel.id && existingBatchPpm > effectiveBatchPpm
        ? existingBatchPpm
        : effectiveBatchPpm;

    const primaryWithBatch42 = minBigInt(
      primaryWithCache42,
      computePoolCost42({
        model: primaryModel,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: primarySharePpm,
        cacheHitInputPpt: pCache.hit,
        cacheWriteInputPpt: pCache.write,
        batchSharePpm: primaryBatchTargetPpm,
      })
    );
    const smallWithBatch42 = minBigInt(
      smallWithCache42,
      computePoolCost42({
        model: smallModel,
        requestsPerMonth: req,
        avgInputTokens: inTok,
        avgOutputTokens: outTok,
        poolSharePpm: easySharePpm,
        cacheHitInputPpt: sCache.hit,
        cacheWriteInputPpt: sCache.write,
        batchSharePpm: effectiveBatchPpm,
      })
    );
    const afterBatch42 = primaryWithBatch42 + smallWithBatch42;

    // Lever 5: Meterline 20% Committed-Capacity Assumption (exact 10^-48 scale)
    const applyMeterline = w.applyMeterline20Pct ?? true;
    const listRef48 = listCost42 * PARTS_PER_MILLION;
    const current48 = baseline42 * PARTS_PER_MILLION;
    const routing48 = afterRouting42 * PARTS_PER_MILLION;
    const downgrade48 = afterDowngrade42 * PARTS_PER_MILLION;
    const caching48 = afterCaching42 * PARTS_PER_MILLION;
    const batch48 = afterBatch42 * PARTS_PER_MILLION;
    const final48 = applyMeterline
      ? afterBatch42 * meterlineFactorPpm
      : batch48;

    totalListRef48 += listRef48;
    totalCurrent48 += current48;
    totalRouting48 += routing48;
    totalDowngrade48 += downgrade48;
    totalCaching48 += caching48;
    totalBatch48 += batch48;
    totalFinal48 += final48;

    const wListMicro = subUnitsToMicroUsd(listRef48);
    const wCurrMicro = subUnitsToMicroUsd(current48);
    const wRoutMicro = subUnitsToMicroUsd(routing48);
    const wDownMicro = subUnitsToMicroUsd(downgrade48);
    const wCacheMicro = subUnitsToMicroUsd(caching48);
    const wBatchMicro = subUnitsToMicroUsd(batch48);
    const wFinalMicro = subUnitsToMicroUsd(final48);

    const wLevers = {
      routing: wCurrMicro - wRoutMicro,
      downgrade: wRoutMicro - wDownMicro,
      caching: wDownMicro - wCacheMicro,
      batch: wCacheMicro - wBatchMicro,
      meterline20Pct: wBatchMicro - wFinalMicro,
    };

    assertMicroInvariant(
      `workload:${w.label}`,
      wCurrMicro,
      wFinalMicro,
      wLevers
    );

    const wMonthlySavings = wCurrMicro - wFinalMicro;
    workloadReports.push({
      id: workloadId,
      label: w.label,
      status: w.requestsPerMonth === 0 ? "zero_volume" : "ok",
      currentModelId: currentModel.id,
      recommendedPrimaryModelId: primaryModel.id,
      recommendedRoutedModelId: canRoute ? smallModel.id : null,
      listReferenceMicroUsd: wListMicro,
      currentMonthlyMicroUsd: wCurrMicro,
      afterRoutingMicroUsd: wRoutMicro,
      afterDowngradeMicroUsd: wDownMicro,
      afterCachingMicroUsd: wCacheMicro,
      afterBatchMicroUsd: wBatchMicro,
      independentOptimizedMonthlyMicroUsd: wBatchMicro,
      finalMonthlyMicroUsd: wFinalMicro,
      monthlySavingsMicroUsd: wMonthlySavings,
      annualSavingsMicroUsd: wMonthlySavings * 12n,
      leversMicroUsd: wLevers,
      display: buildDisplaySummary(wCurrMicro, wBatchMicro, wFinalMicro),
      excludedModels,
      excludedReasons,
      notices,
      qualifiedAlternatives,
      reasons,
    });
  }

  const tCurrMicro = subUnitsToMicroUsd(totalCurrent48);
  const tRoutMicro = subUnitsToMicroUsd(totalRouting48);
  const tDownMicro = subUnitsToMicroUsd(totalDowngrade48);
  const tCacheMicro = subUnitsToMicroUsd(totalCaching48);
  const tBatchMicro = subUnitsToMicroUsd(totalBatch48);
  const tFinalMicro = subUnitsToMicroUsd(totalFinal48);

  const tLevers = {
    routing: tCurrMicro - tRoutMicro,
    downgrade: tRoutMicro - tDownMicro,
    caching: tDownMicro - tCacheMicro,
    batch: tCacheMicro - tBatchMicro,
    meterline20Pct: tBatchMicro - tFinalMicro,
  };

  assertMicroInvariant("report:totals", tCurrMicro, tFinalMicro, tLevers);

  const tMonthlySavings = tCurrMicro - tFinalMicro;
  const overallStatus = anyUnknownBaseline
    ? "unknown_pricing"
    : allZeroVolume
      ? "zero_volume"
      : "ok";

  return {
    runDate: validatedRunDate,
    status: overallStatus,
    assumptions: resolvedAssumptions,
    pricingCheckedAtDates,
    oldestPricingCheckedAt,
    newestPricingCheckedAt,
    pricingMayHaveChanged: expiredPricingModels.length > 0,
    expiredPricingModels,
    workloads: workloadReports,
    totals: {
      listReferenceMicroUsd: subUnitsToMicroUsd(totalListRef48),
      currentMonthlyMicroUsd: tCurrMicro,
      afterRoutingMicroUsd: tRoutMicro,
      afterDowngradeMicroUsd: tDownMicro,
      afterCachingMicroUsd: tCacheMicro,
      afterBatchMicroUsd: tBatchMicro,
      independentOptimizedMonthlyMicroUsd: tBatchMicro,
      finalMonthlyMicroUsd: tFinalMicro,
      monthlySavingsMicroUsd: tMonthlySavings,
      annualSavingsMicroUsd: tMonthlySavings * 12n,
      leversMicroUsd: tLevers,
      display: buildDisplaySummary(tCurrMicro, tBatchMicro, tFinalMicro),
    },
    excludedModels: allExcluded,
  };
}
