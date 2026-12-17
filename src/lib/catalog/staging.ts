import type {
  BillingUnit,
  CanonicalModel,
  CatalogSnapshot,
  ModelOffering,
  PricingRule,
} from "./types";

export interface PriceChangeRecord {
  offeringId: string;
  field:
    | "inputUsdPer1m"
    | "outputUsdPer1m"
    | "cachedInputUsdPer1m"
    | "perRequestUsd"
    | "originalBillingUnit";
  previousValue: number | BillingUnit | null;
  nextValue: number | BillingUnit | null;
  percentChange: number | null;
  suspicious: boolean;
  reasons: string[];
}

export interface SnapshotDiffSummary {
  hasPreviousSnapshot: boolean;
  addedCanonicalModelIds: string[];
  addedOfferingIds: string[];
  missingOfferingIds: string[];
  duplicateCanonicalModelIds: string[];
  duplicateOfferingIds: string[];
  priceChanges: PriceChangeRecord[];
  suspiciousOfferingIds: string[];
  isIdempotentNoOp: boolean;
}

export interface StagedCatalogResult {
  snapshot: CatalogSnapshot;
  diff: SnapshotDiffSummary;
}

const SUSPICIOUS_PRICE_SWING_RATIO = 0.5;

function mergeCanonicalModels(
  existing: CanonicalModel,
  incoming: CanonicalModel
): CanonicalModel {
  const aliases = Array.from(
    new Set([...existing.aliases, ...incoming.aliases])
  ).filter((a) => a !== existing.id);

  return {
    ...existing,
    modelName: existing.modelName || incoming.modelName,
    version: existing.version ?? incoming.version,
    aliases,
    isOpenWeight:
      existing.isOpenWeight !== "unknown"
        ? existing.isOpenWeight
        : incoming.isOpenWeight,
    lifecycleStatus:
      existing.lifecycleStatus !== "unknown"
        ? existing.lifecycleStatus
        : incoming.lifecycleStatus,
  };
}

function compareNumericRate(params: {
  offeringId: string;
  field: "inputUsdPer1m" | "outputUsdPer1m" | "cachedInputUsdPer1m" | "perRequestUsd";
  prev: number | null;
  next: number | null;
}): PriceChangeRecord | null {
  const { offeringId, field, prev, next } = params;
  if (prev === next) return null;

  const reasons: string[] = [];
  let percentChange: number | null = null;
  let suspicious = false;

  if (prev === null && next !== null) {
    reasons.push("price_discovered");
  } else if (prev !== null && next === null) {
    reasons.push("price_became_unknown");
    suspicious = true;
  } else if (prev !== null && next !== null) {
    if (prev > 0 && next === 0) {
      reasons.push("paid_to_zero");
      suspicious = true;
    } else if (prev === 0 && next > 0) {
      reasons.push("zero_to_paid");
      suspicious = true;
    } else if (prev > 0) {
      const ratio = (next - prev) / prev;
      percentChange = Number((ratio * 100).toFixed(2));
      if (Math.abs(ratio) >= SUSPICIOUS_PRICE_SWING_RATIO) {
        reasons.push("large_price_swing_gte_50pct");
        suspicious = true;
      } else {
        reasons.push("price_updated");
      }
    }
  }

  return {
    offeringId,
    field,
    previousValue: prev,
    nextValue: next,
    percentChange,
    suspicious,
    reasons,
  };
}

/**
 * Deduplicates incoming canonical models, offerings, and pricing rules,
 * computes a structured diff against `previousSnapshot`, and produces a
 * staging snapshot without mutating or overwriting any verified snapshot.
 */
export function stageCatalogRecords(params: {
  canonicalModels: CanonicalModel[];
  offerings: ModelOffering[];
  pricingRules: PricingRule[];
  previousSnapshot?: CatalogSnapshot | null;
  version: string;
  sourceName: string;
  sourceUrl: string;
  checkedAt: string;
}): StagedCatalogResult {
  const canonicalMap = new Map<string, CanonicalModel>();
  const duplicateCanonicalModelIds: string[] = [];

  for (const model of params.canonicalModels) {
    const existing = canonicalMap.get(model.id);
    if (existing) {
      duplicateCanonicalModelIds.push(model.id);
      canonicalMap.set(model.id, mergeCanonicalModels(existing, model));
    } else {
      canonicalMap.set(model.id, model);
    }
  }

  const offeringMap = new Map<string, ModelOffering>();
  const duplicateOfferingIds: string[] = [];

  for (const offering of params.offerings) {
    if (offeringMap.has(offering.id)) {
      duplicateOfferingIds.push(offering.id);
      continue;
    }
    offeringMap.set(offering.id, offering);
  }

  const pricingMap = new Map<string, PricingRule>();
  for (const rule of params.pricingRules) {
    if (!pricingMap.has(rule.offeringId) && offeringMap.has(rule.offeringId)) {
      pricingMap.set(rule.offeringId, rule);
    }
  }

  const dedupedModels = Array.from(canonicalMap.values());
  const dedupedOfferings = Array.from(offeringMap.values());
  const dedupedPricing = Array.from(pricingMap.values());

  const snapshot: CatalogSnapshot = {
    version: params.version,
    status: "staging",
    sourceName: params.sourceName,
    sourceUrl: params.sourceUrl,
    checkedAt: params.checkedAt,
    canonicalModels: dedupedModels,
    offerings: dedupedOfferings,
    pricingRules: dedupedPricing,
  };

  const suspiciousSet = new Set<string>(
    dedupedPricing
      .filter((r) => r.verificationStatus === "suspicious")
      .map((r) => r.offeringId)
  );

  const prev = params.previousSnapshot ?? null;
  if (!prev) {
    return {
      snapshot,
      diff: {
        hasPreviousSnapshot: false,
        addedCanonicalModelIds: dedupedModels.map((m) => m.id),
        addedOfferingIds: dedupedOfferings.map((o) => o.id),
        missingOfferingIds: [],
        duplicateCanonicalModelIds: Array.from(
          new Set(duplicateCanonicalModelIds)
        ),
        duplicateOfferingIds: Array.from(new Set(duplicateOfferingIds)),
        priceChanges: [],
        suspiciousOfferingIds: Array.from(suspiciousSet),
        isIdempotentNoOp: false,
      },
    };
  }

  const prevModelIds = new Set(prev.canonicalModels.map((m) => m.id));
  const prevOfferingIds = new Set(prev.offerings.map((o) => o.id));
  const prevPricingByOffering = new Map(
    prev.pricingRules.map((r) => [r.offeringId, r])
  );

  const addedCanonicalModelIds = dedupedModels
    .filter((m) => !prevModelIds.has(m.id))
    .map((m) => m.id);
  const addedOfferingIds = dedupedOfferings
    .filter((o) => !prevOfferingIds.has(o.id))
    .map((o) => o.id);
  const missingOfferingIds = prev.offerings
    .filter((o) => !offeringMap.has(o.id))
    .map((o) => o.id);

  const priceChanges: PriceChangeRecord[] = [];

  for (const nextRule of dedupedPricing) {
    const prevRule = prevPricingByOffering.get(nextRule.offeringId);
    if (!prevRule) continue;

    if (prevRule.originalBillingUnit !== nextRule.originalBillingUnit) {
      priceChanges.push({
        offeringId: nextRule.offeringId,
        field: "originalBillingUnit",
        previousValue: prevRule.originalBillingUnit,
        nextValue: nextRule.originalBillingUnit,
        percentChange: null,
        suspicious: true,
        reasons: ["billing_unit_changed"],
      });
      suspiciousSet.add(nextRule.offeringId);
    }

    const numericChecks: Array<{
      field:
        | "inputUsdPer1m"
        | "outputUsdPer1m"
        | "cachedInputUsdPer1m"
        | "perRequestUsd";
      prev: number | null;
      next: number | null;
    }> = [
      {
        field: "inputUsdPer1m",
        prev: prevRule.inputUsdPer1m,
        next: nextRule.inputUsdPer1m,
      },
      {
        field: "outputUsdPer1m",
        prev: prevRule.outputUsdPer1m,
        next: nextRule.outputUsdPer1m,
      },
      {
        field: "cachedInputUsdPer1m",
        prev: prevRule.cachedInputUsdPer1m,
        next: nextRule.cachedInputUsdPer1m,
      },
      {
        field: "perRequestUsd",
        prev: prevRule.nonTokenCharges.perRequestUsd,
        next: nextRule.nonTokenCharges.perRequestUsd,
      },
    ];

    for (const item of numericChecks) {
      const change = compareNumericRate({
        offeringId: nextRule.offeringId,
        field: item.field,
        prev: item.prev,
        next: item.next,
      });
      if (change) {
        priceChanges.push(change);
        if (change.suspicious) {
          suspiciousSet.add(nextRule.offeringId);
        }
      }
    }
  }

  const uniqueDupModels = Array.from(new Set(duplicateCanonicalModelIds));
  const uniqueDupOfferings = Array.from(new Set(duplicateOfferingIds));

  const isIdempotentNoOp =
    addedCanonicalModelIds.length === 0 &&
    addedOfferingIds.length === 0 &&
    missingOfferingIds.length === 0 &&
    priceChanges.length === 0 &&
    uniqueDupOfferings.length === 0;

  return {
    snapshot,
    diff: {
      hasPreviousSnapshot: true,
      addedCanonicalModelIds,
      addedOfferingIds,
      missingOfferingIds,
      duplicateCanonicalModelIds: uniqueDupModels,
      duplicateOfferingIds: uniqueDupOfferings,
      priceChanges,
      suspiciousOfferingIds: Array.from(suspiciousSet),
      isIdempotentNoOp,
    },
  };
}

/**
 * Guarantees the last verified snapshot is never overwritten by an unverified
 * candidate snapshot or an empty failed import.
 */
export function selectActiveVerifiedSnapshot(params: {
  lastVerifiedSnapshot: CatalogSnapshot | null;
  candidateSnapshot: CatalogSnapshot | null;
}): {
  activeSnapshot: CatalogSnapshot | null;
  preservedLastVerified: boolean;
  reason: string;
} {
  const { lastVerifiedSnapshot, candidateSnapshot } = params;

  if (
    candidateSnapshot &&
    candidateSnapshot.status === "verified" &&
    candidateSnapshot.offerings.length > 0
  ) {
    return {
      activeSnapshot: candidateSnapshot,
      preservedLastVerified: false,
      reason: "candidate_snapshot_verified",
    };
  }

  if (lastVerifiedSnapshot && lastVerifiedSnapshot.offerings.length > 0) {
    return {
      activeSnapshot: lastVerifiedSnapshot,
      preservedLastVerified: true,
      reason: candidateSnapshot
        ? `preserved_verified_snapshot_over_${candidateSnapshot.status}_candidate`
        : "preserved_verified_snapshot_after_outage",
    };
  }

  return {
    activeSnapshot: null,
    preservedLastVerified: false,
    reason: "no_verified_snapshot_available",
  };
}
