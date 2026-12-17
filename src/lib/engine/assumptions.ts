export type AssumptionCategory = "estimate" | "Meterline assumption (fixed)";

export interface EngineAssumptions {
  readonly routingEasySharePct: number;
  readonly cacheReadHitPct: number;
  readonly cacheWritePct: number;
  readonly commitmentDiscountPct: number;
}

export interface EngineAssumptionMetadata<K extends keyof EngineAssumptions = keyof EngineAssumptions> {
  readonly key: K;
  readonly defaultValue: number;
  readonly category: AssumptionCategory;
  readonly label: string;
  readonly rationale: string;
}

/**
 * Default engine assumptions passed explicitly into the pure deterministic engine
 * as an `EngineAssumptions` parameter (never imported globally inside engine calculations).
 * Persisted in every fixture and saved report snapshot, and displayed in UI / /report/[id].
 */
export const DEFAULT_ENGINE_ASSUMPTIONS: EngineAssumptions = {
  routingEasySharePct: 40,
  cacheReadHitPct: 90,
  cacheWritePct: 10,
  commitmentDiscountPct: 20,
};

export const ASSUMPTIONS: Record<keyof EngineAssumptions, EngineAssumptionMetadata> = {
  routingEasySharePct: {
    key: "routingEasySharePct",
    defaultValue: 40,
    category: "estimate",
    label: "Routable easy-request share (%) — estimate",
    rationale:
      "Estimated share (40%) of mixed chat/RAG/agent workloads consisting of routine queries safely handled by a smaller qualified model when strict frontier-only quality is not required.",
  },
  cacheReadHitPct: {
    key: "cacheReadHitPct",
    defaultValue: 90,
    category: "estimate",
    label: "Repeated-prefix cache hit rate (%) — estimate",
    rationale:
      "Estimated steady-state reuse (90% read hits across repeated-prefix input tokens) for workloads with a repeated static prefix.",
  },
  cacheWritePct: {
    key: "cacheWritePct",
    defaultValue: 10,
    category: "estimate",
    label: "Repeated-prefix cache write share (%) — estimate",
    rationale:
      "Estimated steady-state cache write ratio (10% of repeated-prefix input tokens incur cache write or base-rate write cost).",
  },
  commitmentDiscountPct: {
    key: "commitmentDiscountPct",
    defaultValue: 20,
    category: "Meterline assumption (fixed)",
    label: "Meterline committed-capacity discount (%) — Meterline assumption (fixed)",
    rationale:
      "Fictional Meterline commercial assumption specified by the assignment (flat 20% off post-optimization eligible token spend, displayed separately from independent savings).",
  },
};
