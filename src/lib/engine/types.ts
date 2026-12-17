import type {
  ExpiringPricingField,
  TriStateCapabilityStatus,
  TriStatePriceField,
  TriStateTokenLimit,
  VerifiedCatalogEntry,
} from "@/lib/pricing/verified-schema";
import type { ResolvedEngineAssumptions } from "./assumptions";

export type QualityTier = "high" | "adequate" | "basic";

export type QualityRequirement =
  | "must_stay_frontier"
  | "good_enough"
  | "cheapest_that_works";

export type CacheBatchStackingPolicy =
  | "verified_stacking"
  | "non_stacking"
  | "stacking_unverified";

export type ExclusionReasonCode =
  | "BASELINE_UNKNOWN_PRICING"
  | "BASELINE_MODEL_NOT_FOUND"
  | "ZERO_REQUESTS"
  | "ZERO_INPUT_TOKENS"
  | "EXCLUDED_UNKNOWN_BASE_PRICING"
  | "EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN"
  | "EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN"
  | "EXCLUDED_UNKNOWN_CONTEXT_WINDOW"
  | "EXCLUDED_CONTEXT_WINDOW_EXCEEDED"
  | "EXCLUDED_MAX_OUTPUT_EXCEEDED"
  | "long_context_pricing_unverified"
  | "EXCLUDED_UNKNOWN_CACHE_PRICING"
  | "EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE"
  | "EXCLUDED_UNKNOWN_BATCH_PRICING"
  | "EXCLUDED_BELOW_QUALITY_TIER"
  | "CACHE_BELOW_LOW_TRAFFIC_THRESHOLD"
  | "PRICING_EXPIRED_AFTER_VALID_UNTIL";

export interface EngineCatalogModelInput {
  id: string;
  creator: string;
  hostProvider: string;
  modelId: string;
  tierSlot?: VerifiedCatalogEntry["tierSlot"];
  qualityTier?: QualityTier;
  isOpenWeight?: boolean;
  inputUsdPer1m: number | null;
  outputUsdPer1m: number | null;
  cachedInputUsdPer1m: TriStatePriceField;
  cacheWriteUsdPer1m: TriStatePriceField;
  cacheStorageUsdPer1mPerHour?: TriStatePriceField;
  batchInputUsdPer1m: TriStatePriceField;
  batchOutputUsdPer1m: TriStatePriceField;
  batchCachedInputUsdPer1m: TriStatePriceField;
  cacheBatchStacking: CacheBatchStackingPolicy;
  shortContextMaxInputTokens: number | null;
  contextWindow: TriStateTokenLimit;
  maxOutputTokens: TriStateTokenLimit;
  toolCalling: TriStateCapabilityStatus;
  structuredOutput: TriStateCapabilityStatus;
  verificationStatus: "verified" | "unverified";
  sourceUrl?: string;
  checkedAt?: string;
  validUntil?: string | null;
  validUntilAppliesTo?: ExpiringPricingField[];
}

export interface NormalizedEngineModel {
  readonly id: string;
  readonly creator: string;
  readonly hostProvider: string;
  readonly modelId: string;
  readonly tierSlot?: VerifiedCatalogEntry["tierSlot"];
  readonly qualityTier: QualityTier;
  readonly isOpenWeight: boolean;
  readonly inputUsdPer1m: number | null;
  readonly outputUsdPer1m: number | null;
  readonly cachedInputUsdPer1m: TriStatePriceField;
  readonly cacheWriteUsdPer1m: TriStatePriceField;
  readonly cacheStorageUsdPer1mPerHour: TriStatePriceField;
  readonly batchInputUsdPer1m: TriStatePriceField;
  readonly batchOutputUsdPer1m: TriStatePriceField;
  readonly batchCachedInputUsdPer1m: TriStatePriceField;
  readonly cacheBatchStacking: CacheBatchStackingPolicy;
  readonly shortContextMaxInputTokens: number | null;
  readonly contextWindow: TriStateTokenLimit;
  readonly maxOutputTokens: TriStateTokenLimit;
  readonly toolCalling: TriStateCapabilityStatus;
  readonly structuredOutput: TriStateCapabilityStatus;
  readonly verificationStatus: "verified" | "unverified";
  readonly sourceUrl: string;
  readonly checkedAt: string;
  readonly validUntil: string | null;
  readonly validUntilAppliesTo: readonly ExpiringPricingField[];
  readonly isPricingExpired: boolean;
  readonly expiredFields: readonly ExpiringPricingField[];
}

export interface EngineWorkloadInput {
  id?: string;
  label: string;
  taskType?: string;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  repeatedPrefixPct: number;
  batchEligiblePct: number;
  existingCacheHitPct: number;
  existingBatchPct: number;
  qualityRequirement: QualityRequirement;
  requiresToolCalling: boolean;
  requiresStrictJson: boolean;
  applyMeterline20Pct?: boolean;
  currentModelId: string;
  candidateModelIds?: string[];
}

export interface LeverBreakdownMicroUsd {
  readonly routing: bigint;
  readonly downgrade: bigint;
  readonly caching: bigint;
  readonly batch: bigint;
  readonly meterline20Pct: bigint;
}

export interface ModelExclusionRecord {
  readonly modelId: string;
  readonly reasonCode: ExclusionReasonCode;
  readonly detail: string;
}

export interface QualifiedAlternative {
  readonly modelId: string;
  readonly hostProvider: string;
  readonly creator: string;
  readonly tierSlot?: string;
  readonly qualityTier: QualityTier;
  readonly verificationStatus: "verified" | "unverified";
  readonly primaryMonthlyMicroUsd: bigint;
  readonly displayPrimaryMonthlyUsd: string;
}

export interface WorkloadDisplaySummary {
  readonly currentMonthlyUsd: string;
  readonly independentOptimizedMonthlyUsd: string;
  readonly finalMonthlyUsd: string;
  readonly monthlySavingsUsd: string;
  readonly annualSavingsUsd: string;
  readonly savingsPct: string;
}

export interface WorkloadReport {
  readonly id: string;
  readonly label: string;
  readonly status: "ok" | "zero_volume" | "unknown_pricing";
  readonly currentModelId: string;
  readonly recommendedPrimaryModelId: string | null;
  readonly recommendedRoutedModelId: string | null;
  readonly listReferenceMicroUsd: bigint;
  readonly currentMonthlyMicroUsd: bigint;
  readonly afterRoutingMicroUsd: bigint;
  readonly afterDowngradeMicroUsd: bigint;
  readonly afterCachingMicroUsd: bigint;
  readonly afterBatchMicroUsd: bigint;
  readonly independentOptimizedMonthlyMicroUsd: bigint;
  readonly finalMonthlyMicroUsd: bigint;
  readonly monthlySavingsMicroUsd: bigint;
  readonly annualSavingsMicroUsd: bigint;
  readonly leversMicroUsd: LeverBreakdownMicroUsd;
  readonly display: WorkloadDisplaySummary;
  readonly excludedModels: readonly ModelExclusionRecord[];
  readonly excludedReasons: Readonly<Record<string, ExclusionReasonCode>>;
  readonly notices: readonly ExclusionReasonCode[];
  readonly qualifiedAlternatives: readonly QualifiedAlternative[];
  readonly reasons: readonly string[];
}

export interface ExpiredPricingWarning {
  readonly modelId: string;
  readonly validUntil: string;
  readonly expiredFields: readonly ExpiringPricingField[];
  readonly sourceUrl: string;
}

export interface EngineReportTotals {
  readonly listReferenceMicroUsd: bigint;
  readonly currentMonthlyMicroUsd: bigint;
  readonly afterRoutingMicroUsd: bigint;
  readonly afterDowngradeMicroUsd: bigint;
  readonly afterCachingMicroUsd: bigint;
  readonly afterBatchMicroUsd: bigint;
  readonly independentOptimizedMonthlyMicroUsd: bigint;
  readonly finalMonthlyMicroUsd: bigint;
  readonly monthlySavingsMicroUsd: bigint;
  readonly annualSavingsMicroUsd: bigint;
  readonly leversMicroUsd: LeverBreakdownMicroUsd;
  readonly display: WorkloadDisplaySummary;
}

export interface EngineReport {
  readonly runDate: string;
  readonly status: "ok" | "zero_volume" | "unknown_pricing";
  readonly assumptions: ResolvedEngineAssumptions;
  readonly pricingCheckedAtDates: Readonly<Record<string, string>>;
  readonly oldestPricingCheckedAt: string | null;
  readonly newestPricingCheckedAt: string | null;
  readonly pricingMayHaveChanged: boolean;
  readonly expiredPricingModels: readonly ExpiredPricingWarning[];
  readonly workloads: readonly WorkloadReport[];
  readonly totals: EngineReportTotals;
  readonly excludedModels: ReadonlyArray<
    ModelExclusionRecord & { readonly workloadLabel: string }
  >;
}
