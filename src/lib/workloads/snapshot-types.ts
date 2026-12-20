import type { ResolvedEngineAssumptions } from "@/lib/engine/assumptions";
import type { EngineReport } from "@/lib/engine/types";
import type { SerializedEngineReport } from "@/lib/workloads/serialize";
import type { TaskType } from "@/lib/workloads/validation";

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
