import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type {
  EngineCatalogModelInput,
  NormalizedEngineModel,
  QualityTier,
} from "./types";

function tierFromSlot(tierSlot?: VerifiedCatalogEntry["tierSlot"]): QualityTier {
  switch (tierSlot) {
    case "flagship":
      return "high";
    case "smallest":
      return "basic";
    case "mid_tier":
    case "direct":
    case "hosted_open_weight":
    default:
      return "adequate";
  }
}

function expiredPriceField(): {
  status: "offered" | "not_offered" | "unknown";
  value: number | null;
} {
  return { status: "unknown", value: null };
}

/**
 * Pure adapter that normalizes a `VerifiedCatalogEntry` or custom `EngineCatalogModelInput`
 * and enforces the runtime `validUntil` / `validUntilAppliesTo` expiry rule against `runDate`.
 */
export function normalizeCatalogModel(
  raw: VerifiedCatalogEntry | EngineCatalogModelInput,
  runDate: string
): NormalizedEngineModel {
  const validUntil = raw.validUntil ?? null;
  const validUntilAppliesTo = raw.validUntilAppliesTo ?? [];
  const isPricingExpired = validUntil !== null && runDate > validUntil;
  const expiredSet = new Set(isPricingExpired ? validUntilAppliesTo : []);

  const inputUsdPer1m = expiredSet.has("inputUsdPer1m")
    ? null
    : raw.inputUsdPer1m;
  const outputUsdPer1m = expiredSet.has("outputUsdPer1m")
    ? null
    : raw.outputUsdPer1m;
  const cachedInputUsdPer1m = expiredSet.has("cachedInputUsdPer1m")
    ? expiredPriceField()
    : raw.cachedInputUsdPer1m;
  const cacheWriteUsdPer1m = expiredSet.has("cacheWriteUsdPer1m")
    ? expiredPriceField()
    : raw.cacheWriteUsdPer1m;
  const cacheStorageRaw = raw.cacheStorageUsdPer1mPerHour ?? {
    status: "not_offered" as const,
    value: null,
  };
  const cacheStorageUsdPer1mPerHour = expiredSet.has("cacheStorageUsdPer1mPerHour")
    ? expiredPriceField()
    : cacheStorageRaw;
  const batchInputUsdPer1m = expiredSet.has("batchInputUsdPer1m")
    ? expiredPriceField()
    : raw.batchInputUsdPer1m;
  const batchOutputUsdPer1m = expiredSet.has("batchOutputUsdPer1m")
    ? expiredPriceField()
    : raw.batchOutputUsdPer1m;
  const batchCachedInputUsdPer1m = expiredSet.has("batchCachedInputUsdPer1m")
    ? expiredPriceField()
    : raw.batchCachedInputUsdPer1m;

  return {
    id: raw.id,
    creator: raw.creator,
    hostProvider: raw.hostProvider,
    modelId: raw.modelId,
    tierSlot: raw.tierSlot,
    qualityTier:
      "qualityTier" in raw && raw.qualityTier
        ? raw.qualityTier
        : tierFromSlot(raw.tierSlot),
    isOpenWeight: raw.isOpenWeight ?? false,
    inputUsdPer1m,
    outputUsdPer1m,
    cachedInputUsdPer1m,
    cacheWriteUsdPer1m,
    cacheStorageUsdPer1mPerHour,
    batchInputUsdPer1m,
    batchOutputUsdPer1m,
    batchCachedInputUsdPer1m,
    cacheBatchStacking: raw.cacheBatchStacking,
    shortContextMaxInputTokens: raw.shortContextMaxInputTokens,
    contextWindow: raw.contextWindow,
    maxOutputTokens: raw.maxOutputTokens,
    toolCalling: raw.toolCalling,
    structuredOutput: raw.structuredOutput,
    verificationStatus: raw.verificationStatus,
    sourceUrl: raw.sourceUrl ?? "https://unverified.local/fixture",
    checkedAt: raw.checkedAt ?? runDate,
    validUntil,
    validUntilAppliesTo,
    isPricingExpired,
    expiredFields: isPricingExpired ? [...validUntilAppliesTo] : [],
  };
}
