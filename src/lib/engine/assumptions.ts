export type AssumptionCategory = "estimate" | "Meterline assumption (fixed)";

export interface EngineAssumptions {
  readonly routingEasySharePct: number;
  readonly cacheReadHitPct: number;
  readonly cacheWritePct: number;
  readonly commitmentDiscountPct: number;
  readonly lowTrafficMinRequests?: number;
  readonly lowTrafficMinPrefixTokens?: number;
}

export interface ResolvedEngineAssumptions {
  readonly routingEasySharePct: number;
  readonly cacheReadHitPct: number;
  readonly cacheWritePct: number;
  readonly commitmentDiscountPct: number;
  readonly lowTrafficMinRequests: number;
  readonly lowTrafficMinPrefixTokens: number;
  readonly metadata: ReadonlyArray<{
    key: string;
    value: number;
    category: AssumptionCategory;
    label: string;
    rationale: string;
  }>;
}

export interface EngineAssumptionMetadata<
  K extends keyof EngineAssumptions = keyof EngineAssumptions,
> {
  readonly key: K;
  readonly defaultValue: number;
  readonly category: AssumptionCategory;
  readonly label: string;
  readonly rationale: string;
}

export const DEFAULT_LOW_TRAFFIC_MIN_REQUESTS = 1_000;
export const DEFAULT_LOW_TRAFFIC_MIN_PREFIX_TOKENS = 1_024;

/**
 * Default engine assumptions passed explicitly into `computeReport()`
 * as an `EngineAssumptions` parameter (never imported globally inside engine math).
 */
export const DEFAULT_ENGINE_ASSUMPTIONS: EngineAssumptions = {
  routingEasySharePct: 40,
  cacheReadHitPct: 90,
  cacheWritePct: 10,
  commitmentDiscountPct: 20,
};

export const ASSUMPTIONS: Record<
  "routingEasySharePct" | "cacheReadHitPct" | "cacheWritePct" | "commitmentDiscountPct",
  EngineAssumptionMetadata<
    "routingEasySharePct" | "cacheReadHitPct" | "cacheWritePct" | "commitmentDiscountPct"
  >
> = {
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
    label:
      "Meterline committed-capacity discount (%) — Meterline assumption (fixed)",
    rationale:
      "Fictional Meterline commercial assumption specified by the assignment (flat 20% off post-optimization eligible token spend, displayed separately from independent savings).",
  },
};

function assertValidPct(name: string, val: number): number {
  if (!Number.isFinite(val) || val < 0 || val > 100) {
    throw new RangeError(
      `Invalid assumption '${name}': expected finite percentage in [0, 100], received ${val}`
    );
  }
  return val;
}

function assertValidNonNegInt(name: string, val: number): number {
  if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
    throw new RangeError(
      `Invalid assumption '${name}': expected non-negative integer, received ${val}`
    );
  }
  return val;
}

/**
 * Pure validator and snapshot builder for caller-provided `EngineAssumptions`.
 */
export function resolveEngineAssumptions(
  input: EngineAssumptions
): ResolvedEngineAssumptions {
  const routingEasySharePct = assertValidPct(
    "routingEasySharePct",
    input.routingEasySharePct
  );
  const cacheReadHitPct = assertValidPct(
    "cacheReadHitPct",
    input.cacheReadHitPct
  );
  const cacheWritePct = assertValidPct("cacheWritePct", input.cacheWritePct);
  if (cacheReadHitPct + cacheWritePct > 100) {
    throw new RangeError(
      `Invalid cache assumptions: cacheReadHitPct (${cacheReadHitPct}) + cacheWritePct (${cacheWritePct}) cannot exceed 100`
    );
  }
  const commitmentDiscountPct = assertValidPct(
    "commitmentDiscountPct",
    input.commitmentDiscountPct
  );
  const lowTrafficMinRequests = assertValidNonNegInt(
    "lowTrafficMinRequests",
    input.lowTrafficMinRequests ?? DEFAULT_LOW_TRAFFIC_MIN_REQUESTS
  );
  const lowTrafficMinPrefixTokens = assertValidNonNegInt(
    "lowTrafficMinPrefixTokens",
    input.lowTrafficMinPrefixTokens ?? DEFAULT_LOW_TRAFFIC_MIN_PREFIX_TOKENS
  );

  return {
    routingEasySharePct,
    cacheReadHitPct,
    cacheWritePct,
    commitmentDiscountPct,
    lowTrafficMinRequests,
    lowTrafficMinPrefixTokens,
    metadata: [
      { ...ASSUMPTIONS.routingEasySharePct, value: routingEasySharePct },
      { ...ASSUMPTIONS.cacheReadHitPct, value: cacheReadHitPct },
      { ...ASSUMPTIONS.cacheWritePct, value: cacheWritePct },
      { ...ASSUMPTIONS.commitmentDiscountPct, value: commitmentDiscountPct },
      {
        key: "lowTrafficMinRequests",
        value: lowTrafficMinRequests,
        category: "estimate",
        label: "Low-traffic cache minimum requests/month — estimate",
        rationale:
          "Conservative threshold below which cache entries expire between requests before reuse occurs.",
      },
      {
        key: "lowTrafficMinPrefixTokens",
        value: lowTrafficMinPrefixTokens,
        category: "estimate",
        label: "Low-traffic cache minimum prefix tokens — estimate",
        rationale:
          "Minimum repeated-prefix token count required by major providers for prompt caching activation.",
      },
    ],
  };
}
