import { createHash, randomUUID } from "node:crypto";
import type { ResolvedEngineAssumptions } from "@/lib/engine/assumptions";
import type { EngineReport, WorkloadDisplaySummary } from "@/lib/engine/types";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  deserializeEngineReport,
  serializeEngineReport,
  type SerializedEngineReport,
} from "@/lib/workloads/serialize";
import {
  formatGenericWorkloadLabel,
  TaskTypeSchema,
  QualityRequirementSchema,
  type ManualWorkloadFormValues,
  type TaskType,
} from "@/lib/workloads/validation";

export const ENGINE_VERSION = "1.0.0";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(value);
}

export interface SanitizedWorkloadSnapshot {
  id: string;
  label: string;
  taskType: TaskType;
  offeringId: string;
  qualityRequirement: "must_stay_frontier" | "good_enough" | "cheapest_that_works";
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  repeatedPrefixPct: number;
  batchEligiblePct: number;
  requiresToolCalling: boolean;
  requiresStrictJson: boolean;
  existingCacheHitPct: number;
  existingBatchPct: number;
}

export interface StoredSourceReference {
  modelId: string;
  creator: string;
  hostProvider: string;
  sourceUrl: string;
  checkedAt: string;
  verificationStatus: "verified" | "unverified";
}

export interface StoredEngineResultEnvelope {
  engineVersion: string;
  catalogHash: string;
  runDate: string;
  pricingCheckedAtDates: Record<string, string>;
  assumptions: ResolvedEngineAssumptions;
  report: SerializedEngineReport;
}

export interface ReportSnapshotRecord {
  id: string;
  catalog_version: string;
  pricing_checked_at: string;
  sanitized_workloads: SanitizedWorkloadSnapshot[];
  engine_result: StoredEngineResultEnvelope;
  source_references: StoredSourceReference[];
  created_at: string;
}

/**
 * Strictly allowlisted public report projection returned to /report/[id].
 * Never carries email, companyName, role, IP hashes, or free-text labels.
 */
export interface PublicReportProjection {
  readonly id: string;
  readonly createdAt: string;
  readonly catalogVersion: string;
  readonly catalogHash: string;
  readonly engineVersion: string;
  readonly pricingCheckedAt: string;
  readonly runDate: string;
  readonly sanitizedWorkloads: readonly SanitizedWorkloadSnapshot[];
  readonly assumptions: ResolvedEngineAssumptions;
  readonly report: EngineReport;
  readonly sourceReferences: readonly StoredSourceReference[];
}

export interface ReportsStoreAdapter {
  insertReport: (
    row: Omit<ReportSnapshotRecord, "created_at">
  ) => Promise<ReportSnapshotRecord>;
  getReportById: (id: string) => Promise<ReportSnapshotRecord | null>;
}

let customReportsStoreForTests: ReportsStoreAdapter | null = null;

export function setReportsStoreForTests(store: ReportsStoreAdapter | null): void {
  customReportsStoreForTests = store;
}

export function computeCatalogHash(catalog: readonly VerifiedCatalogEntry[]): string {
  return createHash("sha256")
    .update(JSON.stringify(catalog))
    .digest("hex")
    .slice(0, 16);
}

export function buildSanitizedWorkloadSnapshots(
  workloads: readonly ManualWorkloadFormValues[]
): SanitizedWorkloadSnapshot[] {
  return workloads.map((w, idx) => ({
    id: `workload_${idx + 1}`,
    label: formatGenericWorkloadLabel(idx, w.taskType),
    taskType: w.taskType,
    offeringId: w.offeringId,
    qualityRequirement: w.qualityRequirement,
    requestsPerMonth: w.requestsPerMonth,
    avgInputTokens: w.avgInputTokens,
    avgOutputTokens: w.avgOutputTokens,
    repeatedPrefixPct: w.repeatedPrefixPct,
    batchEligiblePct: w.batchEligiblePct,
    requiresToolCalling: w.requiresToolCalling,
    requiresStrictJson: w.requiresStrictJson,
    existingCacheHitPct: w.existingCacheHitPct,
    existingBatchPct: w.existingBatchPct,
  }));
}

export function buildSnapshotInsertRow(params: {
  catalog: readonly VerifiedCatalogEntry[];
  sanitizedWorkloads: SanitizedWorkloadSnapshot[];
  report: EngineReport;
  runDate: string;
}): Omit<ReportSnapshotRecord, "created_at"> {
  const catalogHash = computeCatalogHash(params.catalog);
  const catalogVersion = `verified-v2.0:${catalogHash}`;

  const referencedIds = new Set<string>();
  for (const w of params.report.workloads) {
    referencedIds.add(w.currentModelId);
    if (w.recommendedPrimaryModelId) referencedIds.add(w.recommendedPrimaryModelId);
    if (w.recommendedRoutedModelId) referencedIds.add(w.recommendedRoutedModelId);
    for (const alt of w.qualifiedAlternatives) {
      referencedIds.add(alt.modelId);
    }
  }

  const catalogById = new Map(params.catalog.map((m) => [m.id, m]));
  const sourceReferences: StoredSourceReference[] = [];
  for (const modelId of referencedIds) {
    const entry = catalogById.get(modelId);
    if (entry) {
      sourceReferences.push({
        modelId: entry.id,
        creator: entry.creator,
        hostProvider: entry.hostProvider,
        sourceUrl: entry.sourceUrl,
        checkedAt: entry.checkedAt,
        verificationStatus: entry.verificationStatus,
      });
    }
  }

  return {
    id: randomUUID(),
    catalog_version: catalogVersion,
    pricing_checked_at: params.report.newestPricingCheckedAt ?? params.runDate,
    sanitized_workloads: params.sanitizedWorkloads,
    engine_result: {
      engineVersion: ENGINE_VERSION,
      catalogHash,
      runDate: params.runDate,
      pricingCheckedAtDates: { ...params.report.pricingCheckedAtDates },
      assumptions: params.report.assumptions,
      report: serializeEngineReport(params.report),
    },
    source_references: sourceReferences,
  };
}

function allowlistAssumptions(
  raw: ResolvedEngineAssumptions
): ResolvedEngineAssumptions {
  return {
    routingEasySharePct: Number(raw.routingEasySharePct),
    cacheReadHitPct: Number(raw.cacheReadHitPct),
    cacheWritePct: Number(raw.cacheWritePct),
    commitmentDiscountPct: Number(raw.commitmentDiscountPct),
    lowTrafficMinRequests: Number(raw.lowTrafficMinRequests),
    lowTrafficMinPrefixTokens: Number(raw.lowTrafficMinPrefixTokens),
    metadata: (raw.metadata ?? []).map((m) => ({
      key: String(m.key),
      value: Number(m.value),
      category:
        m.category === "Meterline assumption (fixed)"
          ? "Meterline assumption (fixed)"
          : "estimate",
      label: String(m.label),
      rationale: String(m.rationale),
    })),
  };
}

function allowlistDisplay(d: WorkloadDisplaySummary): WorkloadDisplaySummary {
  return {
    currentMonthlyUsd: String(d.currentMonthlyUsd),
    independentOptimizedMonthlyUsd: String(d.independentOptimizedMonthlyUsd),
    finalMonthlyUsd: String(d.finalMonthlyUsd),
    monthlySavingsUsd: String(d.monthlySavingsUsd),
    annualSavingsUsd: String(d.annualSavingsUsd),
    savingsPct: String(d.savingsPct),
  };
}

/**
 * Projects a raw DB snapshot strictly through an explicit allowlist,
 * regenerating generic labels so even corrupted/legacy records cannot leak free text or PII.
 */
export function projectPublicReport(
  row: ReportSnapshotRecord
): PublicReportProjection {
  const rawReport = deserializeEngineReport(row.engine_result.report);

  const allowlistedWorkloads: SanitizedWorkloadSnapshot[] = (
    row.sanitized_workloads ?? []
  ).map((w, idx) => {
    const taskTypeParsed = TaskTypeSchema.safeParse(w.taskType);
    const qualityParsed = QualityRequirementSchema.safeParse(
      w.qualityRequirement
    );
    const taskType: TaskType = taskTypeParsed.success
      ? taskTypeParsed.data
      : "chat";
    return {
      id: `workload_${idx + 1}`,
      label: formatGenericWorkloadLabel(idx, taskType),
      taskType,
      offeringId: String(w.offeringId),
      qualityRequirement: qualityParsed.success
        ? qualityParsed.data
        : "good_enough",
      requestsPerMonth: Number(w.requestsPerMonth),
      avgInputTokens: Number(w.avgInputTokens),
      avgOutputTokens: Number(w.avgOutputTokens),
      repeatedPrefixPct: Number(w.repeatedPrefixPct),
      batchEligiblePct: Number(w.batchEligiblePct),
      requiresToolCalling: Boolean(w.requiresToolCalling),
      requiresStrictJson: Boolean(w.requiresStrictJson),
      existingCacheHitPct: Number(w.existingCacheHitPct),
      existingBatchPct: Number(w.existingBatchPct),
    };
  });

  const labelByWorkloadId = new Map(
    allowlistedWorkloads.map((w) => [w.id, w.label])
  );

  const allowlistedAssumptions = allowlistAssumptions(
    row.engine_result.assumptions
  );

  const allowlistedReport: EngineReport = {
    runDate: String(rawReport.runDate),
    status: rawReport.status,
    assumptions: allowlistAssumptions(rawReport.assumptions),
    pricingCheckedAtDates: Object.fromEntries(
      Object.entries(rawReport.pricingCheckedAtDates ?? {}).map(([k, v]) => [
        String(k),
        String(v),
      ])
    ),
    oldestPricingCheckedAt:
      rawReport.oldestPricingCheckedAt === null
        ? null
        : String(rawReport.oldestPricingCheckedAt),
    newestPricingCheckedAt:
      rawReport.newestPricingCheckedAt === null
        ? null
        : String(rawReport.newestPricingCheckedAt),
    pricingMayHaveChanged: Boolean(rawReport.pricingMayHaveChanged),
    expiredPricingModels: (rawReport.expiredPricingModels ?? []).map((e) => ({
      modelId: String(e.modelId),
      validUntil: String(e.validUntil),
      expiredFields: [...e.expiredFields],
      sourceUrl: String(e.sourceUrl),
    })),
    workloads: (rawReport.workloads ?? []).map((w, idx) => {
      const id = `workload_${idx + 1}`;
      const genericLabel =
        labelByWorkloadId.get(id) ??
        allowlistedWorkloads[idx]?.label ??
        `Workload ${idx + 1}`;
      return {
        id,
        label: genericLabel,
        status: w.status,
        currentModelId: String(w.currentModelId),
        recommendedPrimaryModelId:
          w.recommendedPrimaryModelId === null
            ? null
            : String(w.recommendedPrimaryModelId),
        recommendedRoutedModelId:
          w.recommendedRoutedModelId === null
            ? null
            : String(w.recommendedRoutedModelId),
        listReferenceMicroUsd: w.listReferenceMicroUsd,
        currentMonthlyMicroUsd: w.currentMonthlyMicroUsd,
        afterRoutingMicroUsd: w.afterRoutingMicroUsd,
        afterDowngradeMicroUsd: w.afterDowngradeMicroUsd,
        afterCachingMicroUsd: w.afterCachingMicroUsd,
        afterBatchMicroUsd: w.afterBatchMicroUsd,
        independentOptimizedMonthlyMicroUsd:
          w.independentOptimizedMonthlyMicroUsd,
        finalMonthlyMicroUsd: w.finalMonthlyMicroUsd,
        monthlySavingsMicroUsd: w.monthlySavingsMicroUsd,
        annualSavingsMicroUsd: w.annualSavingsMicroUsd,
        leversMicroUsd: {
          routing: w.leversMicroUsd.routing,
          downgrade: w.leversMicroUsd.downgrade,
          caching: w.leversMicroUsd.caching,
          batch: w.leversMicroUsd.batch,
          meterline20Pct: w.leversMicroUsd.meterline20Pct,
        },
        display: allowlistDisplay(w.display),
        excludedModels: (w.excludedModels ?? []).map((ex) => ({
          modelId: String(ex.modelId),
          reasonCode: ex.reasonCode,
          detail: String(ex.detail),
        })),
        excludedReasons: Object.fromEntries(
          Object.entries(w.excludedReasons ?? {}).map(([k, v]) => [
            String(k),
            v,
          ])
        ),
        notices: [...(w.notices ?? [])],
        qualifiedAlternatives: (w.qualifiedAlternatives ?? []).map((alt) => ({
          modelId: String(alt.modelId),
          hostProvider: String(alt.hostProvider),
          creator: String(alt.creator),
          ...(alt.tierSlot !== undefined
            ? { tierSlot: String(alt.tierSlot) }
            : {}),
          qualityTier: alt.qualityTier,
          verificationStatus:
            alt.verificationStatus === "verified" ? "verified" : "unverified",
          primaryMonthlyMicroUsd: alt.primaryMonthlyMicroUsd,
          displayPrimaryMonthlyUsd: String(alt.displayPrimaryMonthlyUsd),
        })),
        reasons: (w.reasons ?? []).map((r) => String(r)),
      };
    }),
    totals: {
      listReferenceMicroUsd: rawReport.totals.listReferenceMicroUsd,
      currentMonthlyMicroUsd: rawReport.totals.currentMonthlyMicroUsd,
      afterRoutingMicroUsd: rawReport.totals.afterRoutingMicroUsd,
      afterDowngradeMicroUsd: rawReport.totals.afterDowngradeMicroUsd,
      afterCachingMicroUsd: rawReport.totals.afterCachingMicroUsd,
      afterBatchMicroUsd: rawReport.totals.afterBatchMicroUsd,
      independentOptimizedMonthlyMicroUsd:
        rawReport.totals.independentOptimizedMonthlyMicroUsd,
      finalMonthlyMicroUsd: rawReport.totals.finalMonthlyMicroUsd,
      monthlySavingsMicroUsd: rawReport.totals.monthlySavingsMicroUsd,
      annualSavingsMicroUsd: rawReport.totals.annualSavingsMicroUsd,
      leversMicroUsd: {
        routing: rawReport.totals.leversMicroUsd.routing,
        downgrade: rawReport.totals.leversMicroUsd.downgrade,
        caching: rawReport.totals.leversMicroUsd.caching,
        batch: rawReport.totals.leversMicroUsd.batch,
        meterline20Pct: rawReport.totals.leversMicroUsd.meterline20Pct,
      },
      display: allowlistDisplay(rawReport.totals.display),
    },
    excludedModels: (rawReport.excludedModels ?? []).map((ex, idx) => {
      const matched = allowlistedWorkloads.find(
        (w, wIdx) =>
          ex.workloadLabel === w.label ||
          ex.workloadLabel.startsWith(`Workload ${wIdx + 1}`)
      );
      return {
        modelId: String(ex.modelId),
        reasonCode: ex.reasonCode,
        detail: String(ex.detail),
        workloadLabel:
          matched?.label ??
          allowlistedWorkloads[0]?.label ??
          `Workload ${idx + 1}`,
      };
    }),
  };

  const allowlistedSources: StoredSourceReference[] = (
    row.source_references ?? []
  ).map((s) => ({
    modelId: String(s.modelId),
    creator: String(s.creator),
    hostProvider: String(s.hostProvider),
    sourceUrl: String(s.sourceUrl),
    checkedAt: String(s.checkedAt),
    verificationStatus:
      s.verificationStatus === "verified" ? "verified" : "unverified",
  }));

  return {
    id: String(row.id),
    createdAt: String(row.created_at),
    catalogVersion: String(row.catalog_version),
    catalogHash: String(row.engine_result.catalogHash),
    engineVersion: String(row.engine_result.engineVersion),
    pricingCheckedAt: String(row.pricing_checked_at),
    runDate: String(row.engine_result.runDate),
    sanitizedWorkloads: allowlistedWorkloads,
    assumptions: allowlistedAssumptions,
    report: allowlistedReport,
    sourceReferences: allowlistedSources,
  };
}

function getSupabaseServerConfig(): { url: string; serviceKey: string } {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Snapshot database unavailable: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing."
    );
  }
  return { url: url.replace(/\/+$/, ""), serviceKey };
}

export async function saveReportSnapshot(
  row: Omit<ReportSnapshotRecord, "created_at">
): Promise<ReportSnapshotRecord> {
  if (customReportsStoreForTests) {
    return customReportsStoreForTests.insertReport(row);
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(`${url}/rest/v1/reports`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify(row),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Supabase reports insert failed with HTTP ${response.status}`);
  }

  const rows = (await response.json()) as ReportSnapshotRecord[];
  const inserted = rows[0];
  if (!inserted) {
    throw new Error("Supabase reports insert returned empty representation.");
  }
  return inserted;
}

export async function getPublicReportById(
  id: string
): Promise<PublicReportProjection | null> {
  if (!isUuidV4(id)) {
    return null;
  }

  if (customReportsStoreForTests) {
    const found = await customReportsStoreForTests.getReportById(id);
    return found ? projectPublicReport(found) : null;
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const selectCols =
    "id,catalog_version,pricing_checked_at,sanitized_workloads,engine_result,source_references,created_at";
  const response = await fetch(
    `${url}/rest/v1/reports?id=eq.${encodeURIComponent(id)}&select=${selectCols}`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(`Supabase reports query failed with HTTP ${response.status}`);
  }

  const rows = (await response.json()) as Array<
    ReportSnapshotRecord & Record<string, unknown>
  >;
  const found = rows[0];
  return found ? projectPublicReport(found) : null;
}
