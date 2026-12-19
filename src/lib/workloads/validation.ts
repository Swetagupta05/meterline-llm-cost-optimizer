import { z } from "zod";
import {
  DEFAULT_ENGINE_ASSUMPTIONS,
  DEFAULT_LOW_TRAFFIC_MIN_PREFIX_TOKENS,
  DEFAULT_LOW_TRAFFIC_MIN_REQUESTS,
  type EngineAssumptions,
} from "@/lib/engine/assumptions";
import type {
  EngineWorkloadInput,
  ExclusionReasonCode,
} from "@/lib/engine/types";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";

export const MAX_WORKLOADS = 5;
export const DRAFT_STORAGE_KEY = "meterline:draft:v2";

export const TASK_TYPE_OPTIONS = [
  { value: "chat", label: "General Chat / Assistant" },
  {
    value: "classification_extraction",
    label: "Classification & Extraction",
  },
  { value: "summarisation", label: "Summarisation" },
  { value: "code_generation", label: "Code Generation" },
  { value: "rag_qa", label: "RAG / Document Q&A" },
  { value: "agentic_multi_step", label: "Agentic Multi-Step Workflows" },
] as const;

export const QUALITY_REQUIREMENT_OPTIONS = [
  {
    value: "must_stay_frontier",
    label: "Must stay frontier (high tier only)",
  },
  {
    value: "good_enough",
    label: "Good enough (allow mid-tier & routing)",
  },
  {
    value: "cheapest_that_works",
    label: "Cheapest that works (allow smallest tier)",
  },
] as const;

export const TaskTypeSchema = z.enum([
  "chat",
  "classification_extraction",
  "summarisation",
  "code_generation",
  "rag_qa",
  "agentic_multi_step",
]);

export const QualityRequirementSchema = z.enum([
  "must_stay_frontier",
  "good_enough",
  "cheapest_that_works",
]);

export type TaskType = z.infer<typeof TaskTypeSchema>;

export const ManualWorkloadSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  offeringId: z.string().min(1, "Select a current model from the catalog."),
  taskType: TaskTypeSchema,
  qualityRequirement: QualityRequirementSchema,
  requestsPerMonth: z
    .number({ invalid_type_error: "Enter a whole number of requests/month." })
    .int("Monthly requests must be a whole number.")
    .min(
      1,
      "Monthly requests must be at least 1 (zero-request workloads are blocked in the UI)."
    )
    .max(100_000_000, "Monthly requests cannot exceed 100,000,000."),
  avgInputTokens: z
    .number({ invalid_type_error: "Enter a whole number of input tokens." })
    .int("Average input tokens must be a whole number.")
    .min(
      1,
      "Average input tokens must be at least 1 (zero-token workloads are blocked in the UI)."
    )
    .max(2_000_000, "Average input tokens cannot exceed 2,000,000."),
  avgOutputTokens: z
    .number({ invalid_type_error: "Enter a whole number of output tokens." })
    .int("Average output tokens must be a whole number.")
    .min(
      1,
      "Average output tokens must be at least 1 (zero-token workloads are blocked in the UI)."
    )
    .max(200_000, "Average output tokens cannot exceed 200,000."),
  repeatedPrefixPct: z
    .number({ invalid_type_error: "Enter a percentage from 0 to 100." })
    .finite()
    .min(0, "Repeated prefix % must be between 0 and 100.")
    .max(100, "Repeated prefix % must be between 0 and 100."),
  batchEligiblePct: z
    .number({ invalid_type_error: "Enter a percentage from 0 to 100." })
    .finite()
    .min(0, "Batch-eligible % must be between 0 and 100.")
    .max(100, "Batch-eligible % must be between 0 and 100."),
  requiresToolCalling: z.boolean(),
  requiresStrictJson: z.boolean(),
  existingCacheHitPct: z
    .number({ invalid_type_error: "Enter a percentage from 0 to 100." })
    .finite()
    .min(0, "Existing cache hit % must be between 0 and 100.")
    .max(100, "Existing cache hit % must be between 0 and 100."),
  existingBatchPct: z
    .number({ invalid_type_error: "Enter a percentage from 0 to 100." })
    .finite()
    .min(0, "Existing batch % must be between 0 and 100.")
    .max(100, "Existing batch % must be between 0 and 100."),
})
  .superRefine((val, ctx) => {
    if (
      Number.isFinite(val.batchEligiblePct) &&
      Number.isFinite(val.existingBatchPct) &&
      val.batchEligiblePct < val.existingBatchPct
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Batch-eligible share (${val.batchEligiblePct}%) cannot be lower than existing batch usage (${val.existingBatchPct}%). Adjust manually or raise batch-eligible share to ${val.existingBatchPct}%.`,
        path: ["batchEligiblePct"],
      });
    }
  });

export type ManualWorkloadFormValues = z.infer<typeof ManualWorkloadSchema>;

export const EditableAssumptionsSchema = z
  .object({
    routingEasySharePct: z
      .number()
      .finite()
      .min(0, "Routing share must be 0–100%.")
      .max(100, "Routing share must be 0–100%."),
    cacheReadHitPct: z
      .number()
      .finite()
      .min(0, "Cache hit rate must be 0–100%.")
      .max(100, "Cache hit rate must be 0–100%."),
    cacheWritePct: z
      .number()
      .finite()
      .min(0, "Cache write share must be 0–100%.")
      .max(100, "Cache write share must be 0–100%."),
    lowTrafficMinRequests: z
      .number()
      .int("Must be a whole number.")
      .min(0)
      .max(1_000_000),
    lowTrafficMinPrefixTokens: z
      .number()
      .int("Must be a whole number.")
      .min(0)
      .max(100_000),
  })
  .superRefine((val, ctx) => {
    if (val.cacheReadHitPct + val.cacheWritePct > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cache hit rate + cache write share cannot exceed 100%.",
        path: ["cacheWritePct"],
      });
    }
  });

export type EditableAssumptions = z.infer<typeof EditableAssumptionsSchema>;

export const DEFAULT_EDITABLE_ASSUMPTIONS: EditableAssumptions = {
  routingEasySharePct: DEFAULT_ENGINE_ASSUMPTIONS.routingEasySharePct,
  cacheReadHitPct: DEFAULT_ENGINE_ASSUMPTIONS.cacheReadHitPct,
  cacheWritePct: DEFAULT_ENGINE_ASSUMPTIONS.cacheWritePct,
  lowTrafficMinRequests: DEFAULT_LOW_TRAFFIC_MIN_REQUESTS,
  lowTrafficMinPrefixTokens: DEFAULT_LOW_TRAFFIC_MIN_PREFIX_TOKENS,
};

/**
 * Combines editable "estimate" assumptions with the read-only "Meterline assumption (fixed)"
 * 20% committed-capacity value.
 */
export function buildEngineAssumptions(
  editable: EditableAssumptions
): EngineAssumptions {
  return {
    routingEasySharePct: editable.routingEasySharePct,
    cacheReadHitPct: editable.cacheReadHitPct,
    cacheWritePct: editable.cacheWritePct,
    commitmentDiscountPct: DEFAULT_ENGINE_ASSUMPTIONS.commitmentDiscountPct,
    lowTrafficMinRequests: editable.lowTrafficMinRequests,
    lowTrafficMinPrefixTokens: editable.lowTrafficMinPrefixTokens,
  };
}

/**
 * Builds the shared Zod request schema parameterized against the verified catalog IDs.
 * Used identically on both client and server.
 */
export function createCalculateReportSchema(
  allowedOfferingIds: ReadonlySet<string>
) {
  const VerifiedWorkloadSchema = ManualWorkloadSchema.superRefine((w, ctx) => {
    if (!allowedOfferingIds.has(w.offeringId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Unknown or uncatalogued model offering '${w.offeringId}'.`,
        path: ["offeringId"],
      });
    }
  });

  return z.object({
    workloads: z
      .array(VerifiedWorkloadSchema)
      .min(1, "Add at least 1 workload before calculating.")
      .max(MAX_WORKLOADS, `At most ${MAX_WORKLOADS} workloads are allowed.`),
    assumptions: EditableAssumptionsSchema.default(DEFAULT_EDITABLE_ASSUMPTIONS),
  });
}

export function getTaskTypeLabel(taskType: TaskType): string {
  return (
    TASK_TYPE_OPTIONS.find((opt) => opt.value === taskType)?.label ?? taskType
  );
}

/**
 * Produces strictly sanitized generic workload labels (`"Workload 1 — Code Generation"`)
 * so user free-text never enters engine snapshots or public report projections.
 */
export function formatGenericWorkloadLabel(
  index: number,
  taskType: TaskType
): string {
  return `Workload ${index + 1} — ${getTaskTypeLabel(taskType)}`;
}

/**
 * Converts validated UI workloads into pure `EngineWorkloadInput[]` with generic labels.
 */
export function toEngineWorkloads(
  workloads: readonly ManualWorkloadFormValues[]
): EngineWorkloadInput[] {
  return workloads.map((w, idx) => ({
    id: `workload_${idx + 1}`,
    label: formatGenericWorkloadLabel(idx, w.taskType),
    taskType: w.taskType,
    requestsPerMonth: w.requestsPerMonth,
    avgInputTokens: w.avgInputTokens,
    avgOutputTokens: w.avgOutputTokens,
    repeatedPrefixPct: w.repeatedPrefixPct,
    batchEligiblePct: w.batchEligiblePct,
    existingCacheHitPct: w.existingCacheHitPct,
    existingBatchPct: w.existingBatchPct,
    qualityRequirement: w.qualityRequirement,
    requiresToolCalling: w.requiresToolCalling,
    requiresStrictJson: w.requiresStrictJson,
    applyMeterline20Pct: true,
    currentModelId: w.offeringId,
  }));
}

const EXCLUSION_REASON_LABELS: Record<ExclusionReasonCode, string> = {
  BASELINE_UNKNOWN_PRICING:
    "Selected current model lacks published standard token rates; baseline spend cannot be calculated without guessing.",
  BASELINE_MODEL_NOT_FOUND:
    "Selected current model was not found in the active pricing catalog.",
  ZERO_REQUESTS:
    "Workload has zero monthly requests; spend and savings are $0.00.",
  ZERO_INPUT_TOKENS:
    "Workload has zero input tokens; output tokens are billed normally and prompt caching is skipped.",
  EXCLUDED_UNKNOWN_BASE_PRICING:
    "Excluded: standard input/output pricing is currently unknown (e.g., 'Contact Sales').",
  EXCLUDED_TOOL_CALLING_UNSUPPORTED_OR_UNKNOWN:
    "Excluded: tool calling is required by this workload, but support on this model is unsupported or unverified.",
  EXCLUDED_STRUCTURED_OUTPUT_UNSUPPORTED_OR_UNKNOWN:
    "Excluded: strict JSON / structured output is required, but support on this model is unsupported or unverified.",
  EXCLUDED_UNKNOWN_CONTEXT_WINDOW:
    "Excluded: verified context window limit is unknown, so prompt fit cannot be guaranteed.",
  EXCLUDED_CONTEXT_WINDOW_EXCEEDED:
    "Excluded: combined input + output tokens exceed this model's maximum context window.",
  EXCLUDED_MAX_OUTPUT_EXCEEDED:
    "Excluded: average output tokens exceed this model's maximum output token limit.",
  long_context_pricing_unverified:
    "Excluded: average input tokens exceed this model's verified short-context pricing tier threshold (long-context pricing not modeled).",
  EXCLUDED_UNKNOWN_CACHE_PRICING:
    "Excluded: workload uses prompt caching, but cache read or write pricing is unknown or expired after its validUntil date.",
  EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE:
    "Excluded from caching: model bills an hourly cache storage fee ($/1M tokens/hour) that depends on uncaptured retention duration.",
  EXCLUDED_UNKNOWN_BATCH_PRICING:
    "Excluded: workload has batch-eligible traffic, but Batch API pricing on this model is unknown.",
  EXCLUDED_BELOW_QUALITY_TIER:
    "Excluded from primary downgrade pool: model tier sits below your selected quality requirement (still eligible for routing if mid/adequate settings allow).",
  CACHE_BELOW_LOW_TRAFFIC_THRESHOLD:
    "Prompt caching yielded $0.00 because request volume or repeated-prefix length falls below the conservative cache-reuse threshold.",
  PRICING_EXPIRED_AFTER_VALID_UNTIL:
    "Published promotional or scheduled pricing passed its validUntil date; affected fields were treated as unknown.",
};

export function mapExclusionReasonToMessage(
  code: ExclusionReasonCode,
  detail?: string
): string {
  const base = EXCLUSION_REASON_LABELS[code] ?? code;
  return detail ? `${base} (${detail})` : base;
}

export function createEmptyWorkload(
  defaultOfferingId: string
): ManualWorkloadFormValues {
  return {
    id: undefined,
    offeringId: defaultOfferingId,
    taskType: "chat",
    qualityRequirement: "good_enough",
    requestsPerMonth: 100_000,
    avgInputTokens: 2_000,
    avgOutputTokens: 500,
    repeatedPrefixPct: 40,
    batchEligiblePct: 25,
    requiresToolCalling: false,
    requiresStrictJson: false,
    existingCacheHitPct: 0,
    existingBatchPct: 0,
  };
}

export function buildSampleStack(
  catalog: readonly VerifiedCatalogEntry[]
): ManualWorkloadFormValues[] {
  const ids = new Set(catalog.map((m) => m.id));
  const primaryId = ids.has("anthropic::claude-opus-5-5")
    ? "anthropic::claude-opus-5-5"
    : catalog[0]?.id ?? "";
  const secondaryId = ids.has("openai::gpt-6.3-astra")
    ? "openai::gpt-6.3-astra"
    : catalog[0]?.id ?? "";

  return [
    {
      offeringId: primaryId,
      taskType: "classification_extraction",
      qualityRequirement: "cheapest_that_works",
      requestsPerMonth: 250_000,
      avgInputTokens: 1_500,
      avgOutputTokens: 150,
      repeatedPrefixPct: 60,
      batchEligiblePct: 80,
      requiresToolCalling: false,
      requiresStrictJson: true,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    },
    {
      offeringId: secondaryId,
      taskType: "rag_qa",
      qualityRequirement: "good_enough",
      requestsPerMonth: 120_000,
      avgInputTokens: 4_000,
      avgOutputTokens: 600,
      repeatedPrefixPct: 70,
      batchEligiblePct: 0,
      requiresToolCalling: true,
      requiresStrictJson: true,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    },
  ];
}
