import { z } from "zod";

/**
 * Zod runtime validation schemas for Meterline's Stage 01 catalogue and
 * external OpenRouter API responses.
 *
 * Unknown values stay explicitly marked as "unknown" or null — schemas never
 * silently coerce missing fields to 0 or false.
 */

export const TriStateCapabilitySchema = z.enum(["true", "false", "unknown"]);

export const LifecycleStatusSchema = z.enum([
  "active",
  "preview",
  "legacy",
  "retired",
  "unknown",
]);

export const ApiSurfaceSchema = z.enum([
  "direct_api",
  "hosted_inference",
  "router",
  "unknown",
]);

export const CapabilityVerificationStatusSchema = z.enum([
  "verified",
  "candidate_unverified",
  "pending_verification",
  "unknown",
]);

export const PricingVerificationStatusSchema = z.enum([
  "verified_official",
  "candidate_router",
  "pending_verification",
  "unknown",
  "suspicious",
]);

export const BillingUnitSchema = z.enum([
  "per_token",
  "per_1k_tokens",
  "per_1m_tokens",
  "per_request",
  "per_image",
  "per_web_search",
  "mixed_token_and_request",
  "mixed_token_and_non_token",
  "unsupported_or_other",
  "unknown",
]);

export const ModalitySchema = z.enum([
  "text",
  "image",
  "audio",
  "video",
  "file",
  "unknown",
]);

export const CanonicalModelSchema = z.object({
  id: z.string().min(1),
  creator: z.string().min(1),
  modelName: z.string().min(1),
  version: z.string().min(1).nullable(),
  aliases: z.array(z.string().min(1)),
  isOpenWeight: TriStateCapabilitySchema,
  lifecycleStatus: LifecycleStatusSchema,
});

export const OfferingCapabilitiesSchema = z.object({
  toolCalling: TriStateCapabilitySchema,
  structuredOutput: TriStateCapabilitySchema,
  cachingSupport: TriStateCapabilitySchema,
  batchSupport: TriStateCapabilitySchema,
});

export const ModelOfferingSchema = z.object({
  id: z.string().min(1),
  canonicalModelId: z.string().min(1),
  hostProvider: z.string().min(1),
  providerModelId: z.string().min(1),
  endpointName: z.string().min(1).nullable(),
  endpoint: z.string().min(1).nullable(),
  endpointTag: z.string().min(1).nullable(),
  serviceTier: z.string().min(1).nullable(),
  quantization: z.string().min(1).nullable(),
  apiSurface: ApiSurfaceSchema,
  inputModalities: z.array(ModalitySchema).min(1),
  outputModalities: z.array(ModalitySchema).min(1),
  contextWindow: z.number().int().positive().nullable(),
  maxOutputTokens: z.number().int().positive().nullable(),
  capabilities: OfferingCapabilitiesSchema,
  capabilityVerificationStatus: CapabilityVerificationStatusSchema,
  rawMetadata: z.record(z.string(), z.unknown()).nullable(),
});

const NonNegativeFiniteOrNull = z.number().finite().nonnegative().nullable();

export const OriginalPricingValuesSchema = z.object({
  input: z.string().nullable(),
  output: z.string().nullable(),
  cachedInput: z.string().nullable(),
  cacheWrite: z.string().nullable(),
  batchInput: z.string().nullable(),
  batchOutput: z.string().nullable(),
  internalReasoning: z.string().nullable(),
  perRequest: z.string().nullable(),
  perImage: z.string().nullable(),
  webSearch: z.string().nullable(),
});

export const ExactDecimalPricingStringsSchema = z.object({
  input: z.string().nullable(),
  output: z.string().nullable(),
  cachedInput: z.string().nullable(),
  cacheWrite: z.string().nullable(),
  batchInput: z.string().nullable(),
  batchOutput: z.string().nullable(),
  internalReasoning: z.string().nullable(),
});

export const NonTokenChargesSchema = z.object({
  perRequestUsd: NonNegativeFiniteOrNull,
  perImageUsd: NonNegativeFiniteOrNull,
  webSearchUsd: NonNegativeFiniteOrNull,
  otherRawCharges: z.record(z.string(), z.string()),
});

export const PricingRuleSchema = z.object({
  offeringId: z.string().min(1),
  currency: z.literal("USD"),
  originalBillingUnit: BillingUnitSchema,
  originalValues: OriginalPricingValuesSchema,
  exactDecimalStrings: ExactDecimalPricingStringsSchema,
  inputUsdPer1m: NonNegativeFiniteOrNull,
  outputUsdPer1m: NonNegativeFiniteOrNull,
  cachedInputUsdPer1m: NonNegativeFiniteOrNull,
  cacheWriteUsdPer1m: NonNegativeFiniteOrNull,
  batchInputUsdPer1m: NonNegativeFiniteOrNull,
  batchOutputUsdPer1m: NonNegativeFiniteOrNull,
  internalReasoningUsdPer1m: NonNegativeFiniteOrNull,
  nonTokenCharges: NonTokenChargesSchema,
  effectiveDate: z.string().min(1).nullable(),
  sourceUrl: z.string().url(),
  verificationStatus: PricingVerificationStatusSchema,
  retrievedAt: z.string().datetime(),
  notes: z.array(z.string()),
});

export const BenchmarkEvidenceSchema = z.object({
  canonicalModelId: z.string().min(1),
  modelVersion: z.string().min(1).nullable(),
  benchmarkName: z.string().min(1),
  benchmarkVersion: z.string().min(1).nullable(),
  metric: z.string().min(1),
  score: z.number().finite().nullable(),
  direction: z.enum(["higher_is_better", "lower_is_better"]),
  harness: z.string().min(1).nullable(),
  effort: z.string().min(1).nullable(),
  evaluatedAt: z.string().min(1).nullable(),
  origin: z.enum([
    "independent_leaderboard",
    "provider_reported",
    "official_paper",
    "unknown",
  ]),
  sourceUrl: z.string().url(),
  reusePermission: z.string().min(1),
  verificationStatus: z.enum([
    "verified",
    "pending_verification",
    "unknown",
    "restricted_do_not_republish",
  ]),
});

export const PromptGuidelineSchema = z.object({
  modelFamily: z.string().min(1),
  ruleCategory: z.enum([
    "reasoning",
    "prompt_structure",
    "api_parameters",
    "tool_use",
    "caching",
    "context_output",
  ]),
  appliesTo: z.string().min(1),
  triggerCondition: z.string().min(1),
  recommendation: z.string().min(1),
  caveat: z.string().min(1).nullable(),
  sourceUrl: z.string().url(),
  checkedAt: z.string().min(1),
});

export const CatalogSnapshotSchema = z.object({
  version: z.string().min(1),
  status: z.enum(["staging", "verified", "superseded", "failed"]),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  checkedAt: z.string().datetime(),
  canonicalModels: z.array(CanonicalModelSchema),
  offerings: z.array(ModelOfferingSchema),
  pricingRules: z.array(PricingRuleSchema),
});

/**
 * Raw OpenRouter /api/v1/models pricing object schema.
 * Accepts string/number pricing fields, optional time-band `overrides`,
 * numeric `discount`, and unknown upstream keys via `.passthrough()`.
 */
export const OpenRouterRawPricingSchema = z
  .object({
    prompt: z.union([z.string(), z.number()]).nullable().optional(),
    completion: z.union([z.string(), z.number()]).nullable().optional(),
    request: z.union([z.string(), z.number()]).nullable().optional(),
    image: z.union([z.string(), z.number()]).nullable().optional(),
    image_output: z.union([z.string(), z.number()]).nullable().optional(),
    audio: z.union([z.string(), z.number()]).nullable().optional(),
    audio_output: z.union([z.string(), z.number()]).nullable().optional(),
    input_audio_cache: z.union([z.string(), z.number()]).nullable().optional(),
    web_search: z.union([z.string(), z.number()]).nullable().optional(),
    internal_reasoning: z.union([z.string(), z.number()]).nullable().optional(),
    input_cache_read: z.union([z.string(), z.number()]).nullable().optional(),
    input_cache_write: z.union([z.string(), z.number()]).nullable().optional(),
    input_cache_write_1h: z.union([z.string(), z.number()]).nullable().optional(),
    discount: z.union([z.string(), z.number()]).nullable().optional(),
    overrides: z.unknown().optional(),
  })
  .passthrough();

export const OpenRouterRawModelSchema = z
  .object({
    id: z.string().trim().min(1),
    canonical_slug: z.string().nullable().optional(),
    hugging_face_id: z.string().nullable().optional(),
    is_open_weight: z.boolean().nullable().optional(),
    name: z.string().nullable().optional(),
    context_length: z.number().int().nonnegative().nullable().optional(),
    architecture: z
      .object({
        modality: z.string().nullable().optional(),
        input_modalities: z.array(z.string()).nullable().optional(),
        output_modalities: z.array(z.string()).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    pricing: OpenRouterRawPricingSchema.nullable().optional(),
    top_provider: z
      .object({
        context_length: z.number().int().nonnegative().nullable().optional(),
        max_completion_tokens: z
          .number()
          .int()
          .nonnegative()
          .nullable()
          .optional(),
        is_moderated: z.boolean().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    supported_parameters: z.array(z.string()).nullable().optional(),
    endpoints: z.array(z.string()).nullable().optional(),
    links: z
      .object({
        details: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export const OpenRouterRawEndpointSchema = z
  .object({
    name: z.string().nullable().optional(),
    provider_name: z.string().trim().min(1),
    tag: z.string().nullable().optional(),
    service_tier: z.string().nullable().optional(),
    context_length: z.number().int().nonnegative().nullable().optional(),
    max_completion_tokens: z
      .number()
      .int()
      .nonnegative()
      .nullable()
      .optional(),
    quantization: z.string().nullable().optional(),
    pricing: OpenRouterRawPricingSchema.nullable().optional(),
    supported_parameters: z.array(z.string()).nullable().optional(),
    supports_implicit_caching: z.boolean().nullable().optional(),
    status: z.union([z.string(), z.number()]).nullable().optional(),
  })
  .passthrough();

export type OpenRouterRawModel = z.infer<typeof OpenRouterRawModelSchema>;
export type OpenRouterRawEndpoint = z.infer<typeof OpenRouterRawEndpointSchema>;
export type OpenRouterRawPricing = z.infer<typeof OpenRouterRawPricingSchema>;
