import { z } from "zod";

export const TriStateFieldStatusSchema = z.enum([
  "offered",
  "not_offered",
  "unknown",
]);

export const TriStateCapabilityStatusSchema = z.enum([
  "supported",
  "not_supported",
  "unknown",
]);

function makeTriStateNumberSchema(options: { integer?: boolean; positive?: boolean } = {}) {
  const numSchema = options.integer
    ? z.number().int()
    : z.number().finite();
  const boundedSchema = options.positive
    ? numSchema.positive()
    : numSchema.nonnegative();

  return z
    .object({
      status: TriStateFieldStatusSchema,
      value: boundedSchema.nullable(),
    })
    .superRefine((field, ctx) => {
      if (field.status === "offered" && field.value === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Field with status 'offered' must provide a non-null numeric value.",
          path: ["value"],
        });
      }
      if (field.status !== "offered" && field.value !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Field with status '${field.status}' must have value: null.`,
          path: ["value"],
        });
      }
    });
}

export const TriStatePriceFieldSchema = makeTriStateNumberSchema();
export const TriStateTokenLimitSchema = makeTriStateNumberSchema({
  integer: true,
  positive: true,
});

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
  cachedInputUsdPer1m: TriStatePriceFieldSchema,
  cacheWriteUsdPer1m: TriStatePriceFieldSchema,
  cacheTtl: z.string().min(1).nullable(),
  batchInputUsdPer1m: TriStatePriceFieldSchema,
  batchOutputUsdPer1m: TriStatePriceFieldSchema,
  batchCachedInputUsdPer1m: TriStatePriceFieldSchema,
  cacheBatchStacking: z.enum([
    "verified_stacking",
    "non_stacking",
    "stacking_unverified",
  ]),
  shortContextMaxInputTokens: z.number().int().positive().nullable(),
  contextWindow: TriStateTokenLimitSchema,
  maxOutputTokens: TriStateTokenLimitSchema,
  toolCalling: TriStateCapabilityStatusSchema,
  structuredOutput: TriStateCapabilityStatusSchema,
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
  schemaVersion: z.literal("2.0"),
  generatedAt: z.string().datetime(),
  models: z.array(VerifiedCatalogEntrySchema).min(1),
});

export type TriStateFieldStatus = z.infer<typeof TriStateFieldStatusSchema>;
export type TriStateCapabilityStatus = z.infer<
  typeof TriStateCapabilityStatusSchema
>;
export type TriStatePriceField = z.infer<typeof TriStatePriceFieldSchema>;
export type TriStateTokenLimit = z.infer<typeof TriStateTokenLimitSchema>;
export type VerifiedCatalogEntry = z.infer<typeof VerifiedCatalogEntrySchema>;
export type VerifiedCatalogFile = z.infer<typeof VerifiedCatalogFileSchema>;
