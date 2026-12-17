import { z } from "zod";

export const VerifiedCatalogEntrySchema = z.object({
  id: z.string().min(1),
  creator: z.string().min(1),
  hostProvider: z.string().min(1),
  modelId: z.string().min(1),
  tierSlot: z.enum([
    "flagship",
    "mid_tier",
    "smallest",
    "direct",
    "hosted_open_weight",
  ]),
  isOpenWeight: z.boolean(),
  inputUsdPer1m: z.number().finite().nonnegative().nullable(),
  outputUsdPer1m: z.number().finite().nonnegative().nullable(),
  cachedInputUsdPer1m: z.number().finite().nonnegative().nullable(),
  cacheWriteUsdPer1m: z.number().finite().nonnegative().nullable(),
  cacheTtl: z.string().min(1).nullable(),
  batchInputUsdPer1m: z.number().finite().nonnegative().nullable(),
  batchOutputUsdPer1m: z.number().finite().nonnegative().nullable(),
  batchCachedInputUsdPer1m: z.number().finite().nonnegative().nullable(),
  cacheBatchStacking: z.enum([
    "verified_stacking",
    "non_stacking",
    "stacking_unverified",
  ]),
  shortContextMaxInputTokens: z.number().int().positive().nullable(),
  contextWindow: z.number().int().positive().nullable(),
  maxOutputTokens: z.number().int().positive().nullable(),
  toolCalling: z.enum(["true", "false", "unknown"]),
  structuredOutput: z.enum(["true", "false", "unknown"]),
  verificationStatus: z.enum(["verified", "unverified"]),
  sourceUrl: z.string().url(),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
    .nullable(),
  notes: z.string(),
});

export const VerifiedCatalogFileSchema = z.object({
  schemaVersion: z.literal("1.0"),
  generatedAt: z.string().datetime(),
  models: z.array(VerifiedCatalogEntrySchema).min(1),
});

export type VerifiedCatalogEntry = z.infer<typeof VerifiedCatalogEntrySchema>;
export type VerifiedCatalogFile = z.infer<typeof VerifiedCatalogFileSchema>;
