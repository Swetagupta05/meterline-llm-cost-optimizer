import type {
  ApiSurface,
  CanonicalModel,
  Modality,
  ModelOffering,
  OfferingCapabilities,
  PricingRule,
  TriStateCapability,
} from "./types";
import type { OpenRouterRawEndpoint, OpenRouterRawModel } from "./schemas";
import { normalizeOpenRouterPricing } from "./pricing";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

const KNOWN_MODALITIES = new Set<Modality>([
  "text",
  "image",
  "audio",
  "video",
  "file",
]);

/**
 * Extracts the model creator namespace from an OpenRouter model ID or canonical slug
 * (e.g. "meta-llama/llama-3.3-70b-instruct" -> "meta-llama",
 * "~google/gemini-hydrogen-latest" -> "google").
 * This identifies who created the model, NOT who hosts the endpoint.
 */
export function extractModelCreator(modelId: string): string {
  const cleaned = modelId.trim().replace(/^~+/, "");
  const slashIndex = cleaned.indexOf("/");
  if (slashIndex > 0) {
    return cleaned.slice(0, slashIndex).toLowerCase();
  }
  return "unknown";
}

/**
 * Strips OpenRouter variant suffixes (e.g. ":free", ":nitro", ":batch") when
 * deriving a canonical model ID so variants map cleanly without guessing version identity.
 * Falls back to `raw.id` if `canonical_slug` is null or empty/whitespace.
 */
export function deriveCanonicalModelId(raw: OpenRouterRawModel): string {
  const slug = raw.canonical_slug?.trim();
  const base = slug && slug.length > 0 ? slug : raw.id.trim();
  const colonIdx = base.indexOf(":");
  return colonIdx > 0 ? base.slice(0, colonIdx) : base;
}

function normalizeModalities(
  rawModalities: string[] | null | undefined
): Modality[] {
  if (!rawModalities || rawModalities.length === 0) {
    return ["unknown"];
  }
  const normalized = rawModalities
    .map((m) => m.trim().toLowerCase())
    .map((m): Modality =>
      KNOWN_MODALITIES.has(m as Modality) ? (m as Modality) : "unknown"
    );
  return normalized.length > 0 ? Array.from(new Set(normalized)) : ["unknown"];
}

function toPositiveIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.trunc(value);
}

function toTriStateBoolean(value: boolean | null | undefined): TriStateCapability {
  if (value === true) return "true";
  if (value === false) return "false";
  return "unknown";
}

/**
 * Infers tri-state capabilities from OpenRouter supported_parameters and
 * explicit endpoint flags.
 * Important: absence of a parameter in a router listing does NOT prove the
 * underlying model lacks it -> missing evidence stays "unknown", never "false".
 */
export function inferCapabilitiesFromSupportedParams(
  supportedParameters: string[] | null | undefined,
  supportsImplicitCaching?: boolean | null
): OfferingCapabilities {
  const cachingSupport: TriStateCapability =
    supportsImplicitCaching === true ? "true" : "unknown";

  if (!supportedParameters || supportedParameters.length === 0) {
    return {
      toolCalling: "unknown",
      structuredOutput: "unknown",
      cachingSupport,
      batchSupport: "unknown",
    };
  }

  const paramSet = new Set(
    supportedParameters.map((p) => p.trim().toLowerCase())
  );

  const toolCalling: TriStateCapability =
    paramSet.has("tools") || paramSet.has("tool_choice") ? "true" : "unknown";
  const structuredOutput: TriStateCapability =
    paramSet.has("structured_outputs") || paramSet.has("response_format")
      ? "true"
      : "unknown";

  return {
    toolCalling,
    structuredOutput,
    cachingSupport,
    batchSupport: "unknown",
  };
}

function normalizeHostSlug(providerName: string): string {
  return providerName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildOpenRouterDetailsUrl(rawModel: OpenRouterRawModel): string {
  const detailsPath = rawModel.links?.details?.trim();
  if (detailsPath) {
    if (detailsPath.startsWith("http://") || detailsPath.startsWith("https://")) {
      return detailsPath;
    }
    if (detailsPath.startsWith("/")) {
      return `https://openrouter.ai${detailsPath}`;
    }
  }
  return OPENROUTER_MODELS_URL;
}

/**
 * Converts an OpenRouter model listing (and optional endpoint-level record)
 * into separated CanonicalModel, ModelOffering, and PricingRule records.
 */
export function normalizeOpenRouterRecord(params: {
  rawModel: OpenRouterRawModel;
  endpoint?: OpenRouterRawEndpoint;
  retrievedAt: string;
  sourceUrl?: string;
}): {
  canonicalModel: CanonicalModel;
  offering: ModelOffering;
  pricingRule: PricingRule;
} {
  const { rawModel, endpoint, retrievedAt } = params;
  const sourceUrl =
    params.sourceUrl ??
    (endpoint ? buildOpenRouterDetailsUrl(rawModel) : OPENROUTER_MODELS_URL);

  const canonicalModelId = deriveCanonicalModelId(rawModel);
  const creator = extractModelCreator(canonicalModelId);
  const aliases = Array.from(
    new Set(
      [rawModel.id, rawModel.canonical_slug]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
        .filter((v) => v !== canonicalModelId)
    )
  );

  const canonicalModel: CanonicalModel = {
    id: canonicalModelId,
    creator,
    modelName: rawModel.name?.trim() || rawModel.id.trim(),
    version: null,
    aliases,
    isOpenWeight: toTriStateBoolean(rawModel.is_open_weight),
    lifecycleStatus: "unknown",
  };

  const hostProvider = endpoint
    ? normalizeHostSlug(endpoint.provider_name) || "unknown"
    : "openrouter";

  const apiSurface: ApiSurface = endpoint ? "hosted_inference" : "router";
  const endpointName = endpoint?.name?.trim() || null;
  const endpointTag = endpoint?.tag?.trim() || null;
  const serviceTier = endpoint?.service_tier?.trim() || null;
  const quantization = endpoint?.quantization?.trim() || null;

  const offeringId = endpoint
    ? [
        "openrouter",
        hostProvider,
        rawModel.id.trim(),
        endpointTag ?? "no-tag",
        serviceTier ?? "default-tier",
        quantization ?? "default-quant",
      ].join("::")
    : `openrouter::router::${rawModel.id.trim()}`;

  const rawMetadata: Record<string, unknown> = endpoint
    ? { modelId: rawModel.id, endpoint: { ...endpoint } }
    : { ...rawModel };

  const offering: ModelOffering = {
    id: offeringId,
    canonicalModelId,
    hostProvider,
    providerModelId: rawModel.id.trim(),
    endpointName,
    endpoint: endpoint ? buildOpenRouterDetailsUrl(rawModel) : OPENROUTER_MODELS_URL,
    endpointTag,
    serviceTier,
    quantization,
    apiSurface,
    inputModalities: normalizeModalities(rawModel.architecture?.input_modalities),
    outputModalities: normalizeModalities(
      rawModel.architecture?.output_modalities
    ),
    contextWindow:
      toPositiveIntOrNull(endpoint?.context_length) ??
      toPositiveIntOrNull(rawModel.top_provider?.context_length) ??
      toPositiveIntOrNull(rawModel.context_length),
    maxOutputTokens:
      toPositiveIntOrNull(endpoint?.max_completion_tokens) ??
      toPositiveIntOrNull(rawModel.top_provider?.max_completion_tokens),
    capabilities: inferCapabilitiesFromSupportedParams(
      endpoint?.supported_parameters ?? rawModel.supported_parameters,
      endpoint?.supports_implicit_caching
    ),
    capabilityVerificationStatus: "candidate_unverified",
    rawMetadata,
  };

  const pricingRule = normalizeOpenRouterPricing({
    offeringId,
    pricing: endpoint?.pricing ?? rawModel.pricing,
    sourceUrl,
    retrievedAt,
    verificationStatus: "candidate_router",
  });

  return {
    canonicalModel,
    offering,
    pricingRule,
  };
}
