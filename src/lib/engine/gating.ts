import type {
  EngineWorkloadInput,
  ExclusionReasonCode,
  NormalizedEngineModel,
} from "./types";

export type GatingResult =
  | { eligible: true }
  | {
      eligible: false;
      reasonCode: ExclusionReasonCode;
      detail: string;
    };

/**
 * Checks whether a model's caching rates are usable for a cache-enabled workload.
 */
export function evaluateCacheUsability(
  model: NormalizedEngineModel
): GatingResult {
  if (
    model.cacheStorageUsdPer1mPerHour.status === "offered" &&
    (model.cacheStorageUsdPer1mPerHour.value ?? 0) > 0
  ) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE",
      detail: `${model.id} bills explicit hourly cache storage ($${model.cacheStorageUsdPer1mPerHour.value}/1M/hr) which cannot be modeled without retention duration.`,
    };
  }
  if (
    model.cachedInputUsdPer1m.status === "unknown" ||
    model.cacheWriteUsdPer1m.status === "unknown"
  ) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_UNKNOWN_CACHE_PRICING",
      detail: `${model.id} has unknown${model.isPricingExpired ? " (or expired)" : ""} prompt cache pricing.`,
    };
  }
  return { eligible: true };
}

/**
 * Requirement-based gating:
 * `verificationStatus` is display-only metadata and never globally blocks an offering.
 * Excludes ONLY when a field required by the workload is `"unknown"`, `"not_supported"`,
 * expired, or out of context/output/tier bounds.
 */
export function evaluateModelRequirements(
  model: NormalizedEngineModel,
  workload: EngineWorkloadInput,
  options: { checkQualityTier: boolean }
): GatingResult {
  if (model.inputUsdPer1m === null || model.outputUsdPer1m === null) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_UNKNOWN_BASE_PRICING",
      detail: `${model.id} has missing base input/output USD per 1M pricing.`,
    };
  }

  if (model.contextWindow.status !== "offered" || model.contextWindow.value === null) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_UNKNOWN_CONTEXT_WINDOW",
      detail: `${model.id} has unknown context window limit.`,
    };
  }

  const totalTokens = workload.avgInputTokens + workload.avgOutputTokens;
  if (totalTokens > model.contextWindow.value) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_CONTEXT_WINDOW_EXCEEDED",
      detail: `${model.id} context window (${model.contextWindow.value}) < workload tokens (${totalTokens}).`,
    };
  }

  if (
    model.maxOutputTokens.status === "offered" &&
    model.maxOutputTokens.value !== null &&
    workload.avgOutputTokens > model.maxOutputTokens.value
  ) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_MAX_OUTPUT_EXCEEDED",
      detail: `${model.id} max output (${model.maxOutputTokens.value}) < workload output (${workload.avgOutputTokens}).`,
    };
  }

  if (
    model.shortContextMaxInputTokens !== null &&
    workload.avgInputTokens > model.shortContextMaxInputTokens
  ) {
    return {
      eligible: false,
      reasonCode: "long_context_pricing_unverified",
      detail: `${model.id} short-context pricing cap (${model.shortContextMaxInputTokens} input tokens) exceeded by workload (${workload.avgInputTokens}).`,
    };
  }

  if (workload.requiresToolCalling && model.toolCalling !== "supported") {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN",
      detail: `${model.id} toolCalling is '${model.toolCalling}' but workload requires tool calling.`,
    };
  }

  if (workload.requiresStrictJson && model.structuredOutput !== "supported") {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN",
      detail: `${model.id} structuredOutput is '${model.structuredOutput}' but workload requires strict JSON.`,
    };
  }

  if (workload.repeatedPrefixPct > 0 && workload.avgInputTokens > 0) {
    const cacheCheck = evaluateCacheUsability(model);
    if (!cacheCheck.eligible) {
      return cacheCheck;
    }
  }

  if (
    workload.batchEligiblePct > 0 &&
    (model.batchInputUsdPer1m.status === "unknown" ||
      model.batchOutputUsdPer1m.status === "unknown")
  ) {
    return {
      eligible: false,
      reasonCode: "EXCLUDED_UNKNOWN_BATCH_PRICING",
      detail: `${model.id} has unknown batch pricing while workload specifies ${workload.batchEligiblePct}% batch eligibility.`,
    };
  }

  if (options.checkQualityTier) {
    if (
      workload.qualityRequirement === "must_stay_frontier" &&
      model.qualityTier !== "high"
    ) {
      return {
        eligible: false,
        reasonCode: "EXCLUDED_BELOW_QUALITY_TIER",
        detail: `${model.id} (${model.qualityTier}) excluded by 'must_stay_frontier' requirement.`,
      };
    }
    if (
      workload.qualityRequirement === "good_enough" &&
      model.qualityTier === "basic"
    ) {
      return {
        eligible: false,
        reasonCode: "EXCLUDED_BELOW_QUALITY_TIER",
        detail: `${model.id} (basic) excluded by 'good_enough' requirement on primary pool.`,
      };
    }
  }

  return { eligible: true };
}
