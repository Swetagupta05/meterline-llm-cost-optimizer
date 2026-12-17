export interface EngineAssumption<T extends number = number> {
  readonly value: T;
  readonly label: string;
  readonly rationale: string;
}

/**
 * Single typed source of truth for Meterline's default deterministic engine assumptions.
 * All four assumptions MUST be rendered visibly in the Results UI (editable/toggleable)
 * and recorded as read-only assumptions on public /report/[id] snapshots.
 */
export const ASSUMPTIONS = {
  routingEasySharePct: {
    value: 40,
    label: "Routable easy-request share (%)",
    rationale:
      "Conservative estimate that 40% of mixed chat/RAG/agent workloads are routine queries safely handled by a smaller qualified model when strict frontier-only quality is not required.",
  },
  cacheReadHitPct: {
    value: 90,
    label: "Repeated-prefix cache hit rate (%)",
    rationale:
      "Steady-state reuse assumption (9 cache reads per 1 cache write = 90% hits) for workloads with a repeated static system/context prefix.",
  },
  cacheWritePct: {
    value: 10,
    label: "Repeated-prefix cache write share (%)",
    rationale:
      "Complement of steady-state cacheReadHitPct (10% of repeated-prefix input tokens incur a cache write or base-rate write per 10 requests).",
  },
  commitmentDiscountPct: {
    value: 20,
    label: "Meterline committed-capacity discount (%)",
    rationale:
      "Fictional Meterline commercial assumption specified by the assignment (flat 20% off post-optimization eligible token spend, displayed separately from independent savings).",
  },
} as const satisfies Record<string, EngineAssumption>;

export type EngineAssumptionsConfig = typeof ASSUMPTIONS;
