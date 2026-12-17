import { describe, expect, it } from "vitest";
import {
  CanonicalModelSchema,
  ModelOfferingSchema,
  OpenRouterRawEndpointSchema,
  OpenRouterRawModelSchema,
  PricingRuleSchema,
  PromptGuidelineSchema,
  deriveCanonicalModelId,
  extractModelCreator,
  inferCapabilitiesFromSupportedParams,
  normalizeOpenRouterRecord,
} from "@/lib/catalog";

describe("model and endpoint normalization", () => {
  it("separates creator from host provider and keeps tag, serviceTier, and quantization distinct", () => {
    const rawModel = OpenRouterRawModelSchema.parse({
      id: "deepseek/deepseek-chat",
      canonical_slug: "deepseek/deepseek-v3-0324",
      is_open_weight: true,
      name: "DeepSeek: DeepSeek V3",
      context_length: 163840,
      architecture: {
        input_modalities: ["text"],
        output_modalities: ["text"],
      },
      supported_parameters: ["tools"],
      links: {
        details: "/api/v1/models/deepseek/deepseek-chat/endpoints",
      },
      pricing: {
        prompt: "0.0000003",
        completion: "0.0000012",
      },
    });

    const flexEndpoint = OpenRouterRawEndpointSchema.parse({
      name: "DeepInfra | deepseek/deepseek-v3-0324",
      provider_name: "DeepInfra",
      tag: "deepinfra/fp4/flex",
      service_tier: "flex",
      quantization: "fp4",
      context_length: 163840,
      max_completion_tokens: 16384,
      supported_parameters: ["tools"],
      supports_implicit_caching: true,
      pricing: {
        prompt: "0.00000025",
        completion: "0.000001",
      },
    });

    const standardEndpoint = OpenRouterRawEndpointSchema.parse({
      name: "DeepInfra | deepseek/deepseek-v3-0324",
      provider_name: "DeepInfra",
      tag: "deepinfra/fp4",
      service_tier: null,
      quantization: "fp4",
      context_length: 163840,
      max_completion_tokens: 16384,
      supported_parameters: ["tools"],
      pricing: {
        prompt: "0.0000003",
        completion: "0.0000012",
      },
    });

    const flexNorm = normalizeOpenRouterRecord({
      rawModel,
      endpoint: flexEndpoint,
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    const stdNorm = normalizeOpenRouterRecord({
      rawModel,
      endpoint: standardEndpoint,
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });

    expect(flexNorm.canonicalModel.creator).toBe("deepseek");
    expect(flexNorm.canonicalModel.isOpenWeight).toBe("true");
    expect(flexNorm.offering.hostProvider).toBe("deepinfra");
    expect(flexNorm.offering.endpointName).toBe(
      "DeepInfra | deepseek/deepseek-v3-0324"
    );
    expect(flexNorm.offering.endpoint).toBe(
      "https://openrouter.ai/api/v1/models/deepseek/deepseek-chat/endpoints"
    );
    expect(flexNorm.offering.endpointTag).toBe("deepinfra/fp4/flex");
    expect(flexNorm.offering.serviceTier).toBe("flex");
    expect(flexNorm.offering.quantization).toBe("fp4");
    expect(flexNorm.offering.capabilities.cachingSupport).toBe("true");
    expect(stdNorm.offering.capabilities.cachingSupport).toBe("unknown");
    expect(flexNorm.offering.id).not.toBe(stdNorm.offering.id);

    expect(() =>
      CanonicalModelSchema.parse(flexNorm.canonicalModel)
    ).not.toThrow();
    expect(() => ModelOfferingSchema.parse(flexNorm.offering)).not.toThrow();
    expect(() => PricingRuleSchema.parse(flexNorm.pricingRule)).not.toThrow();
  });

  it("falls back safely on empty canonical_slug and preserves tilde creator stripping", () => {
    const raw = OpenRouterRawModelSchema.parse({
      id: "~google/gemini-hydrogen-latest:free",
      canonical_slug: "   ",
      name: "Google Hydrogen",
      context_length: 0,
    });

    const canonicalId = deriveCanonicalModelId(raw);
    expect(canonicalId).toBe("~google/gemini-hydrogen-latest");
    expect(extractModelCreator(canonicalId)).toBe("google");

    const normalized = normalizeOpenRouterRecord({
      rawModel: raw,
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });

    expect(normalized.canonicalModel.aliases).toContain(
      "~google/gemini-hydrogen-latest:free"
    );
    expect(normalized.offering.contextWindow).toBeNull();
    expect(normalized.canonicalModel.isOpenWeight).toBe("unknown");
    expect(normalized.offering.capabilities).toEqual({
      toolCalling: "unknown",
      structuredOutput: "unknown",
      cachingSupport: "unknown",
      batchSupport: "unknown",
    });
  });

  it("preserves raw passthrough metadata and unknown capability states", () => {
    const raw = OpenRouterRawModelSchema.parse({
      id: "meta-llama/llama-3.3-70b-instruct",
      is_open_weight: true,
      hugging_face_id: "meta-llama/Llama-3.3-70B-Instruct",
      knowledge_cutoff: "2024-12",
      supported_parameters: [],
    });

    const normalized = normalizeOpenRouterRecord({
      rawModel: raw,
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });

    expect(normalized.offering.rawMetadata).toMatchObject({
      hugging_face_id: "meta-llama/Llama-3.3-70B-Instruct",
      knowledge_cutoff: "2024-12",
    });
    expect(inferCapabilitiesFromSupportedParams([])).toEqual({
      toolCalling: "unknown",
      structuredOutput: "unknown",
      cachingSupport: "unknown",
      batchSupport: "unknown",
    });
  });

  it("rejects malformed upstream records and validates PromptGuidelineSchema", () => {
    expect(() =>
      OpenRouterRawModelSchema.parse({
        id: "   ",
        context_length: -5,
      })
    ).toThrow();

    expect(() =>
      PromptGuidelineSchema.parse({
        modelFamily: "openai-reasoning",
        ruleCategory: "reasoning",
        appliesTo: "o-series / GPT-5 reasoning",
        triggerCondition: "Prompt instructs explicit chain-of-thought text",
        recommendation:
          "Use direct goals and schema constraints; tune reasoning_effort.",
        caveat: null,
        sourceUrl: "https://developers.openai.com/api/docs/guides/reasoning",
        checkedAt: "2026-12-16",
      })
    ).not.toThrow();
  });
});
