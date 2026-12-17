/**
 * Domain types for Meterline's provenance-backed model catalogue (Stage 01).
 *
 * Key design rules:
 * 1. Canonical models (underlying model identity) are strictly separated from
 *    model offerings (a specific host, endpoint, API surface, and rate card).
 * 2. Model creator (e.g. "meta-llama", "deepseek") is separated from hosting
 *    provider (e.g. "groq", "together", "deepinfra", "openrouter").
 * 3. Unknown prices and capabilities are explicitly represented as "unknown"
 *    or null — never silently coerced to 0 or false.
 * 4. Request-based and non-token charges are stored separately from
 *    per-1M-token rates so they are never confused or scaled by 1,000,000.
 */

export type TriStateCapability = "true" | "false" | "unknown";

export type LifecycleStatus =
  | "active"
  | "preview"
  | "legacy"
  | "retired"
  | "unknown";

export type ApiSurface =
  | "direct_api"
  | "hosted_inference"
  | "router"
  | "unknown";

export type CapabilityVerificationStatus =
  | "verified"
  | "candidate_unverified"
  | "pending_verification"
  | "unknown";

export type PricingVerificationStatus =
  | "verified_official"
  | "candidate_router"
  | "pending_verification"
  | "unknown"
  | "suspicious";

export type BillingUnit =
  | "per_token"
  | "per_1k_tokens"
  | "per_1m_tokens"
  | "per_request"
  | "per_image"
  | "per_web_search"
  | "mixed_token_and_request"
  | "mixed_token_and_non_token"
  | "unsupported_or_other"
  | "unknown";

export type Modality = "text" | "image" | "audio" | "video" | "file" | "unknown";

export interface CanonicalModel {
  /** Stable canonical identifier, e.g. "openai/gpt-4o" or "deepseek/deepseek-chat". */
  id: string;
  /** Organization that created/trained the model (distinct from hostProvider). */
  creator: string;
  /** Human-readable model name. */
  modelName: string;
  /** Specific version identifier if known, otherwise null. */
  version: string | null;
  /** Known alternative IDs / aliases across providers. */
  aliases: string[];
  /** Explicit open-weight indicator from source metadata; never assumed from creator alone. */
  isOpenWeight: TriStateCapability;
  lifecycleStatus: LifecycleStatus;
}

export interface OfferingCapabilities {
  toolCalling: TriStateCapability;
  structuredOutput: TriStateCapability;
  cachingSupport: TriStateCapability;
  batchSupport: TriStateCapability;
}

export interface ModelOffering {
  /** Deterministic offering key distinguishing host, model, tag, tier, and quantization. */
  id: string;
  canonicalModelId: string;
  /** Host serving the inference (e.g. "openai", "groq", "together", "deepinfra", "openrouter"). */
  hostProvider: string;
  /** Model identifier used by this specific host/provider. */
  providerModelId: string;
  /** Human-readable endpoint/provider label, distinct from endpoint URL. */
  endpointName: string | null;
  /** Optional endpoint URL or route identifier. */
  endpoint: string | null;
  /** Optional OpenRouter/host endpoint tag (e.g. "deepinfra/fp8", "relace/prime"). */
  endpointTag: string | null;
  /** Optional service tier label from endpoint metadata (e.g. "priority", "flex"). */
  serviceTier: string | null;
  /** Optional quantization identifier (e.g. "fp8", "fp4", "bf16"). */
  quantization: string | null;
  apiSurface: ApiSurface;
  inputModalities: Modality[];
  outputModalities: Modality[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  capabilities: OfferingCapabilities;
  capabilityVerificationStatus: CapabilityVerificationStatus;
  /** Preserved raw upstream record (model or endpoint) for full auditability. */
  rawMetadata: Record<string, unknown> | null;
}

export interface OriginalPricingValues {
  input: string | null;
  output: string | null;
  cachedInput: string | null;
  cacheWrite: string | null;
  batchInput: string | null;
  batchOutput: string | null;
  internalReasoning: string | null;
  perRequest: string | null;
  perImage: string | null;
  webSearch: string | null;
}

export interface ExactDecimalPricingStrings {
  input: string | null;
  output: string | null;
  cachedInput: string | null;
  cacheWrite: string | null;
  batchInput: string | null;
  batchOutput: string | null;
  internalReasoning: string | null;
}

export interface NonTokenCharges {
  /** Flat USD charged per API request (never multiplied by 1,000,000). */
  perRequestUsd: number | null;
  /** Flat USD charged per image unit. */
  perImageUsd: number | null;
  /** Flat USD charged per web-search invocation. */
  webSearchUsd: number | null;
  /** Additional non-token or unit-specific raw charge strings preserved for auditability. */
  otherRawCharges: Record<string, string>;
}

export interface PricingRule {
  offeringId: string;
  currency: "USD";
  originalBillingUnit: BillingUnit;
  originalValues: OriginalPricingValues;
  /** Normalized decimal string values (USD per 1M tokens) preserved without float rounding. */
  exactDecimalStrings: ExactDecimalPricingStrings;
  /** Normalized USD per 1,000,000 tokens. Null means unknown/unpriced/suspicious. */
  inputUsdPer1m: number | null;
  outputUsdPer1m: number | null;
  cachedInputUsdPer1m: number | null;
  cacheWriteUsdPer1m: number | null;
  batchInputUsdPer1m: number | null;
  batchOutputUsdPer1m: number | null;
  internalReasoningUsdPer1m: number | null;
  /** Non-token / request-based fees kept strictly separate from token rates. */
  nonTokenCharges: NonTokenCharges;
  effectiveDate: string | null;
  sourceUrl: string;
  verificationStatus: PricingVerificationStatus;
  retrievedAt: string;
  notes: string[];
}

export interface BenchmarkEvidence {
  canonicalModelId: string;
  modelVersion: string | null;
  benchmarkName: string;
  benchmarkVersion: string | null;
  metric: string;
  score: number | null;
  direction: "higher_is_better" | "lower_is_better";
  harness: string | null;
  effort: string | null;
  evaluatedAt: string | null;
  origin:
    | "independent_leaderboard"
    | "provider_reported"
    | "official_paper"
    | "unknown";
  sourceUrl: string;
  reusePermission: string;
  verificationStatus:
    | "verified"
    | "pending_verification"
    | "unknown"
    | "restricted_do_not_republish";
}

export interface PromptGuideline {
  modelFamily: string;
  ruleCategory:
    | "reasoning"
    | "prompt_structure"
    | "api_parameters"
    | "tool_use"
    | "caching"
    | "context_output";
  appliesTo: string;
  triggerCondition: string;
  recommendation: string;
  caveat: string | null;
  sourceUrl: string;
  checkedAt: string;
}

export interface CatalogSnapshot {
  version: string;
  status: "staging" | "verified" | "superseded" | "failed";
  sourceName: string;
  sourceUrl: string;
  checkedAt: string;
  canonicalModels: CanonicalModel[];
  offerings: ModelOffering[];
  pricingRules: PricingRule[];
}
