import type { QualityTier, QualifiedAlternative } from "@/lib/engine/types";
import { formatMicroUsd } from "@/lib/engine/money";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type { StoredSourceReference } from "./snapshot-types";

export interface AlternativeDisplayDetails {
  modelId: string;
  tierLabel: string;
  deltaLabel: string;
  tradeOffSummary: string;
  sourceUrl: string | null;
  checkedAt: string | null;
  isCurrentBaseline: boolean;
  isRecommendedPrimary: boolean;
}

const QUALITY_TIER_LABELS: Record<QualityTier, string> = {
  high: "Frontier (high tier)",
  adequate: "Mid-tier (adequate)",
  basic: "Smallest (basic tier)",
};

export function formatSignedMicroUsdDelta(deltaMicroUsd: bigint): string {
  if (deltaMicroUsd === 0n) {
    return "Same list cost as current baseline";
  }
  if (deltaMicroUsd < 0n) {
    return `${formatMicroUsd(-deltaMicroUsd)}/mo lower vs current`;
  }
  return `+${formatMicroUsd(deltaMicroUsd)}/mo vs current`;
}

/**
 * Produces deterministic, honest price + quality-tier + trade-off comparison metadata
 * for each top-3 qualified alternative without inventing benchmark scores.
 */
export function buildAlternativeDisplayDetails(params: {
  alternative: QualifiedAlternative;
  currentModelId: string;
  recommendedPrimaryModelId: string | null;
  currentMonthlyMicroUsd: bigint;
  catalogEntry?: VerifiedCatalogEntry;
  sourceRef?: StoredSourceReference;
  isSnapshotStub?: boolean;
}): AlternativeDisplayDetails {
  const {
    alternative,
    currentModelId,
    recommendedPrimaryModelId,
    currentMonthlyMicroUsd,
    catalogEntry,
    sourceRef,
    isSnapshotStub = false,
  } = params;

  const isCurrentBaseline = alternative.modelId === currentModelId;
  const isRecommendedPrimary =
    recommendedPrimaryModelId !== null &&
    alternative.modelId === recommendedPrimaryModelId;

  const deltaMicro = alternative.primaryMonthlyMicroUsd - currentMonthlyMicroUsd;
  const deltaLabel = formatSignedMicroUsdDelta(deltaMicro);
  const tierLabel = QUALITY_TIER_LABELS[alternative.qualityTier] ?? alternative.qualityTier;

  const notes: string[] = [];
  if (isCurrentBaseline) {
    notes.push("Baseline model (lowest integration risk; zero prompt migration needed)");
  } else if (alternative.qualityTier === "high") {
    notes.push("Maintains frontier quality tier");
  } else if (alternative.qualityTier === "adequate") {
    notes.push(
      "Estimate based on model tier (step-down from flagship; run prompt evals before cutover)"
    );
  } else {
    notes.push(
      "Smallest/fastest cost tier (estimate based on tier; validate strict accuracy & edge cases)"
    );
  }

  if (catalogEntry && !isSnapshotStub) {
    if (catalogEntry.cacheBatchStacking === "verified_stacking") {
      notes.push("Cache + batch stacking verified");
    } else if (catalogEntry.cacheBatchStacking === "non_stacking") {
      notes.push("Cache/batch discounts do not stack");
    } else {
      notes.push("Cache/batch stacking unverified (modeled conservatively)");
    }

    if (catalogEntry.shortContextMaxInputTokens !== null) {
      notes.push(
        `Short-context rate cap <= ${catalogEntry.shortContextMaxInputTokens.toLocaleString("en-US")} input tokens`
      );
    }
  }

  if (alternative.creator !== alternative.hostProvider) {
    notes.push(`Open-weight hosted on ${alternative.hostProvider}`);
  }

  if (alternative.verificationStatus === "unverified") {
    notes.push("Partial catalog verification (eligible only for non-unknown requirements)");
  }

  return {
    modelId: alternative.modelId,
    tierLabel,
    deltaLabel,
    tradeOffSummary: `${notes.join(". ")}.`,
    sourceUrl: catalogEntry?.sourceUrl ?? sourceRef?.sourceUrl ?? null,
    checkedAt: catalogEntry?.checkedAt ?? sourceRef?.checkedAt ?? null,
    isCurrentBaseline,
    isRecommendedPrimary,
  };
}
