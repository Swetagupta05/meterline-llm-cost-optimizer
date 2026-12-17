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

export const ExpiringPricingFieldSchema = z.enum([
  "inputUsdPer1m",
  "outputUsdPer1m",
  "cachedInputUsdPer1m",
  "cacheWriteUsdPer1m",
  "cacheStorageUsdPer1mPerHour",
  "batchInputUsdPer1m",
  "batchOutputUsdPer1m",
  "batchCachedInputUsdPer1m",
]);

function makeTriStateNumberSchema(
  options: { integer?: boolean; positive?: boolean } = {}
) {
  const numSchema = options.integer ? z.number().int() : z.number().finite();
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
          message:
            "Field with status 'offered' must provide a non-null numeric value.",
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

export const VerifiedCatalogEntrySchema = z
  .object({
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
    cacheStorageUsdPer1mPerHour: TriStatePriceFieldSchema,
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
    checkedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
    validUntil: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
      .nullable(),
    validUntilAppliesTo: z.array(ExpiringPricingFieldSchema),
    notes: z.string(),
  })
  .superRefine((entry, ctx) => {
    if (entry.validUntil === null && entry.validUntilAppliesTo.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "validUntilAppliesTo must be empty when validUntil is null.",
        path: ["validUntilAppliesTo"],
      });
    }
    if (entry.validUntil !== null && entry.validUntilAppliesTo.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "validUntilAppliesTo must specify at least one expiring field when validUntil is non-null.",
        path: ["validUntilAppliesTo"],
      });
    }
    const seenFields = new Set<string>();
    for (const field of entry.validUntilAppliesTo) {
      if (seenFields.has(field)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate field '${field}' in validUntilAppliesTo.`,
          path: ["validUntilAppliesTo"],
        });
      }
      seenFields.add(field);
    }
  });

export const VerifiedCatalogFileSchema = z
  .object({
    schemaVersion: z.literal("2.0"),
    generatedAt: z.string().datetime(),
    models: z.array(VerifiedCatalogEntrySchema).min(1),
  })
  .superRefine((file, ctx) => {
    const seenIds = new Set<string>();
    file.models.forEach((model, index) => {
      if (seenIds.has(model.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate catalog model id '${model.id}'.`,
          path: ["models", index, "id"],
        });
      }
      seenIds.add(model.id);
    });
  });

/**
 * Recursive-descent JSON scanner that detects duplicate keys within any JSON object.
 * Standard `JSON.parse()` silently keeps the last key when duplicates appear.
 */
export function findDuplicateJsonKeys(rawJson: string): string[] {
  const duplicates: string[] = [];
  let index = 0;

  function skipWhitespace(): void {
    while (index < rawJson.length && /\s/.test(rawJson[index]!)) {
      index += 1;
    }
  }

  function parseString(): string {
    if (rawJson[index] !== '"') {
      throw new SyntaxError(`Expected string at index ${index}`);
    }
    const start = index;
    index += 1;
    while (index < rawJson.length) {
      const ch = rawJson[index]!;
      if (ch === "\\") {
        index += 2;
        continue;
      }
      if (ch === '"') {
        index += 1;
        return JSON.parse(rawJson.slice(start, index)) as string;
      }
      index += 1;
    }
    throw new SyntaxError(`Unterminated string starting at index ${start}`);
  }

  function parsePrimitive(): void {
    while (
      index < rawJson.length &&
      !/[\s,\]\}:]/.test(rawJson[index]!)
    ) {
      index += 1;
    }
  }

  function parseValue(pathPrefix: string): void {
    skipWhitespace();
    const ch = rawJson[index];
    if (ch === "{") {
      parseObject(pathPrefix);
    } else if (ch === "[") {
      parseArray(pathPrefix);
    } else if (ch === '"') {
      parseString();
    } else {
      parsePrimitive();
    }
  }

  function parseArray(pathPrefix: string): void {
    index += 1; // consume '['
    skipWhitespace();
    if (rawJson[index] === "]") {
      index += 1;
      return;
    }
    let itemIdx = 0;
    while (index < rawJson.length) {
      parseValue(`${pathPrefix}[${itemIdx}]`);
      itemIdx += 1;
      skipWhitespace();
      if (rawJson[index] === ",") {
        index += 1;
        skipWhitespace();
        continue;
      }
      if (rawJson[index] === "]") {
        index += 1;
        return;
      }
      throw new SyntaxError(`Expected ',' or ']' in array at index ${index}`);
    }
    throw new SyntaxError(`Unterminated array at index ${index}`);
  }

  function parseObject(pathPrefix: string): void {
    index += 1; // consume '{'
    skipWhitespace();
    if (rawJson[index] === "}") {
      index += 1;
      return;
    }
    const seen = new Set<string>();
    while (index < rawJson.length) {
      skipWhitespace();
      const key = parseString();
      const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (seen.has(key)) {
        duplicates.push(fullPath);
      }
      seen.add(key);

      skipWhitespace();
      if (rawJson[index] !== ":") {
        throw new SyntaxError(`Expected ':' after key '${key}' at index ${index}`);
      }
      index += 1;
      parseValue(fullPath);
      skipWhitespace();
      if (rawJson[index] === ",") {
        index += 1;
        continue;
      }
      if (rawJson[index] === "}") {
        index += 1;
        return;
      }
      throw new SyntaxError(`Expected ',' or '}' in object at index ${index}`);
    }
    throw new SyntaxError(`Unterminated object at index ${index}`);
  }

  parseValue("");
  return duplicates;
}

export type TriStateFieldStatus = z.infer<typeof TriStateFieldStatusSchema>;
export type TriStateCapabilityStatus = z.infer<
  typeof TriStateCapabilityStatusSchema
>;
export type ExpiringPricingField = z.infer<typeof ExpiringPricingFieldSchema>;
export type TriStatePriceField = z.infer<typeof TriStatePriceFieldSchema>;
export type TriStateTokenLimit = z.infer<typeof TriStateTokenLimitSchema>;
export type VerifiedCatalogEntry = z.infer<typeof VerifiedCatalogEntrySchema>;
export type VerifiedCatalogFile = z.infer<typeof VerifiedCatalogFileSchema>;
