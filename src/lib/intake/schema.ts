import { z } from "zod";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  QualityRequirementSchema,
  TaskTypeSchema,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";
import {
  INTAKE_DESCRIPTION_MAX_CHARS,
  INTAKE_DESCRIPTION_MIN_CHARS,
} from "./prompt";

export const FieldSourceSchema = z.enum(["explicit", "inferred", "unknown"]);
export type FieldSource = z.infer<typeof FieldSourceSchema>;

export const IntakeRequestSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(
        INTAKE_DESCRIPTION_MIN_CHARS,
        `Enter at least ${INTAKE_DESCRIPTION_MIN_CHARS} characters describing your LLM workloads.`
      )
      .max(
        INTAKE_DESCRIPTION_MAX_CHARS,
        `Description cannot exceed ${INTAKE_DESCRIPTION_MAX_CHARS} characters.`
      ),
  })
  .strict();

export const ExtractedFieldSourcesSchema = z
  .object({
    taskType: FieldSourceSchema,
    offeringId: FieldSourceSchema,
    qualityRequirement: FieldSourceSchema,
    requestsPerMonth: FieldSourceSchema,
    avgInputTokens: FieldSourceSchema,
    avgOutputTokens: FieldSourceSchema,
    repeatedPrefixPct: FieldSourceSchema,
    batchEligiblePct: FieldSourceSchema,
    requiresToolCalling: FieldSourceSchema,
    requiresStrictJson: FieldSourceSchema,
  })
  .strict();

export const ExtractedWorkloadSchema = z
  .object({
    taskType: TaskTypeSchema,
    offeringId: z.string().min(1).max(120).nullable(),
    qualityRequirement: QualityRequirementSchema,
    requestsPerMonth: z.number().int().min(1).max(100_000_000).nullable(),
    avgInputTokens: z.number().int().min(1).max(2_000_000).nullable(),
    avgOutputTokens: z.number().int().min(1).max(200_000).nullable(),
    repeatedPrefixPct: z.number().finite().min(0).max(100).nullable(),
    batchEligiblePct: z.number().finite().min(0).max(100).nullable(),
    requiresToolCalling: z.boolean().nullable(),
    requiresStrictJson: z.boolean().nullable(),
    fieldSources: ExtractedFieldSourcesSchema,
  })
  .strict();

export const IntakeExtractionResponseSchema = z
  .object({
    workloads: z.array(ExtractedWorkloadSchema).min(1).max(5),
  })
  .strict();

export type ExtractedWorkload = z.infer<typeof ExtractedWorkloadSchema>;
export type ExtractedFieldSources = z.infer<typeof ExtractedFieldSourcesSchema>;
export type IntakeExtractionResponse = z.infer<
  typeof IntakeExtractionResponseSchema
>;

/**
 * Reconciles LLM-returned offering IDs strictly against the verified catalog:
 * - Exact catalog ID matches are preserved.
 * - Unambiguous `modelId` matches are remapped and marked `"inferred"`.
 * - Any unknown or hallucinated ID becomes `null` with `fieldSources.offeringId = "unknown"`.
 */
export function reconcileIntakeCatalogIds(
  extracted: IntakeExtractionResponse,
  catalog: readonly VerifiedCatalogEntry[]
): {
  workloads: ExtractedWorkload[];
  remappedCount: number;
  unknownIdsDropped: string[];
} {
  const exactIds = new Set(catalog.map((m) => m.id));
  const modelIdCounts = new Map<string, string[]>();
  for (const m of catalog) {
    const key = m.modelId.toLowerCase();
    const list = modelIdCounts.get(key) ?? [];
    list.push(m.id);
    modelIdCounts.set(key, list);
  }

  let remappedCount = 0;
  const unknownIdsDropped: string[] = [];

  const workloads = extracted.workloads.map((w) => {
    if (!w.offeringId) {
      return {
        ...w,
        offeringId: null,
        fieldSources: {
          ...w.fieldSources,
          offeringId: "unknown" as const,
        },
      };
    }

    if (exactIds.has(w.offeringId)) {
      return w;
    }

    const candidates = modelIdCounts.get(w.offeringId.trim().toLowerCase());
    if (candidates && candidates.length === 1) {
      remappedCount += 1;
      return {
        ...w,
        offeringId: candidates[0]!,
        fieldSources: {
          ...w.fieldSources,
          offeringId: "inferred" as const,
        },
      };
    }

    unknownIdsDropped.push(w.offeringId);
    return {
      ...w,
      offeringId: null,
      fieldSources: {
        ...w.fieldSources,
        offeringId: "unknown" as const,
      },
    };
  });

  return { workloads, remappedCount, unknownIdsDropped };
}

/**
 * Maps validated AI-extracted workloads into editable manual form values
 * plus per-field provenance markers so nothing calculates without user confirmation.
 */
export function toEditableDraftsFromIntake(
  extractedWorkloads: readonly ExtractedWorkload[]
): {
  drafts: ManualWorkloadFormValues[];
  sources: ExtractedFieldSources[];
} {
  const drafts: ManualWorkloadFormValues[] = extractedWorkloads.map((w) => ({
    offeringId: w.offeringId ?? "",
    taskType: w.taskType,
    qualityRequirement: w.qualityRequirement,
    requestsPerMonth: w.requestsPerMonth ?? Number.NaN,
    avgInputTokens: w.avgInputTokens ?? Number.NaN,
    avgOutputTokens: w.avgOutputTokens ?? Number.NaN,
    repeatedPrefixPct: w.repeatedPrefixPct ?? 0,
    batchEligiblePct: w.batchEligiblePct ?? 0,
    requiresToolCalling: w.requiresToolCalling ?? false,
    requiresStrictJson: w.requiresStrictJson ?? false,
    existingCacheHitPct: 0,
    existingBatchPct: 0,
  }));

  const sources = extractedWorkloads.map((w) => w.fieldSources);
  return { drafts, sources };
}
