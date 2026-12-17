import { describe, expect, it } from "vitest";
import {
  normalizeFlatUsdFee,
  normalizeOpenRouterPricing,
  normalizeTokenPriceToPerMillion,
  shiftDecimalString,
} from "@/lib/catalog";

describe("decimal-safe price normalization", () => {
  it("normalizes standard decimal strings to USD per 1M without IEEE-754 drift", () => {
    const promptNorm = normalizeTokenPriceToPerMillion("0.00000029", "per_token");
    expect(promptNorm.status).toBe("ok");
    expect(promptNorm.decimalString).toBe("0.29");
    expect(promptNorm.numericValue).toBe(0.29);
    expect(promptNorm.rawString).toBe("0.00000029");

    const per1k = normalizeTokenPriceToPerMillion("0.0025", "per_1k_tokens");
    expect(per1k.numericValue).toBe(2.5);

    const per1m = normalizeTokenPriceToPerMillion("3.00", "per_1m_tokens");
    expect(per1m.numericValue).toBe(3);
  });

  it("handles lowercase and uppercase scientific notation accurately", () => {
    expect(shiftDecimalString("1.5e-7", 6)).toBe("0.15");
    expect(shiftDecimalString("1.5E-7", 6)).toBe("0.15");
    expect(shiftDecimalString(".000001", 6)).toBe("1");

    const rule = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::deepseek/test",
      pricing: {
        prompt: "1.5e-7",
        completion: "6e-7",
        input_cache_read: "3e-9",
      },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });

    expect(rule.inputUsdPer1m).toBe(0.15);
    expect(rule.outputUsdPer1m).toBe(0.6);
    expect(rule.cachedInputUsdPer1m).toBe(0.003);
    expect(rule.exactDecimalStrings.input).toBe("0.15");
    expect(rule.exactDecimalStrings.cachedInput).toBe("0.003");
  });

  it("bounds extreme exponents without crashing with RangeError", () => {
    expect(shiftDecimalString("1e1000000000", 6)).toBeNull();
    expect(shiftDecimalString("1e-1000000000", 6)).toBeNull();

    const huge = normalizeTokenPriceToPerMillion("1e1000000000", "per_token");
    expect(huge.status).toBe("suspicious");
    expect(huge.numericValue).toBeNull();

    const overflow = normalizeTokenPriceToPerMillion("1e309", "per_token");
    expect(overflow.status).toBe("suspicious");
    expect(overflow.numericValue).toBeNull();
  });

  it("flags positive underflow-to-zero as suspicious instead of silently returning 0", () => {
    const tiny = normalizeTokenPriceToPerMillion("1e-330", "per_token");
    expect(tiny.status).toBe("suspicious");
    expect(tiny.numericValue).toBeNull();
    expect(tiny.reason).toBe("positive_underflow_to_zero");
  });

  it("distinguishes missing pricing (unknown/null) from explicit zero pricing (0)", () => {
    const missing = normalizeTokenPriceToPerMillion(null, "per_token");
    expect(missing.status).toBe("unknown");
    expect(missing.numericValue).toBeNull();

    const empty = normalizeTokenPriceToPerMillion("   ", "per_token");
    expect(empty.status).toBe("unknown");
    expect(empty.numericValue).toBeNull();

    const explicitZero = normalizeTokenPriceToPerMillion("0", "per_token");
    expect(explicitZero.status).toBe("ok");
    expect(explicitZero.numericValue).toBe(0);
    expect(explicitZero.decimalString).toBe("0");

    const missingRule = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::test/unknown",
      pricing: undefined,
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(missingRule.verificationStatus).toBe("unknown");
    expect(missingRule.inputUsdPer1m).toBeNull();

    const freeRule = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::test/free:free",
      pricing: { prompt: "0", completion: "0" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(freeRule.verificationStatus).toBe("candidate_router");
    expect(freeRule.originalBillingUnit).toBe("per_token");
    expect(freeRule.inputUsdPer1m).toBe(0);
    expect(freeRule.outputUsdPer1m).toBe(0);
  });

  it("keeps request-based charges separate from token rates", () => {
    const flat = normalizeFlatUsdFee("0.1");
    expect(flat.numericValue).toBe(0.1);

    const requestOnly = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::google/lyria-4",
      pricing: { prompt: "0", completion: "0", request: "0.1" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });

    expect(requestOnly.originalBillingUnit).toBe("mixed_token_and_request");
    expect(requestOnly.inputUsdPer1m).toBe(0);
    expect(requestOnly.nonTokenCharges.perRequestUsd).toBe(0.1);

    const pureRequest = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::example/req-only",
      pricing: { request: "0.05" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(pureRequest.originalBillingUnit).toBe("per_request");
    expect(pureRequest.inputUsdPer1m).toBeNull();
    expect(pureRequest.nonTokenCharges.perRequestUsd).toBe(0.05);
  });

  it("classifies image-only and web-search-only pricing accurately", () => {
    const imageOnly = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::example/image-only",
      pricing: { image: "0.04" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(imageOnly.originalBillingUnit).toBe("per_image");
    expect(imageOnly.verificationStatus).toBe("candidate_router");
    expect(imageOnly.nonTokenCharges.perImageUsd).toBe(0.04);

    const webSearchOnly = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::example/search-only",
      pricing: { web_search: "0.025" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(webSearchOnly.originalBillingUnit).toBe("per_web_search");
    expect(webSearchOnly.verificationStatus).toBe("candidate_router");
    expect(webSearchOnly.nonTokenCharges.webSearchUsd).toBe(0.025);
  });

  it("flags invalid, negative sentinel, and suspicious extra raw fields safely", () => {
    const sentinel = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::openrouter/auto",
      pricing: { prompt: "-1", completion: "-1" },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(sentinel.verificationStatus).toBe("suspicious");
    expect(sentinel.inputUsdPer1m).toBeNull();
    expect(sentinel.originalValues.input).toBe("-1");

    const badExtra = normalizeOpenRouterPricing({
      offeringId: "openrouter::router::example/bad-audio",
      pricing: {
        prompt: "0.000001",
        completion: "0.000002",
        audio: "-1",
        overrides: [{ utc_days: ["monday"], prompt: "0.000002" }],
      },
      sourceUrl: "https://openrouter.ai/api/v1/models",
      retrievedAt: "2026-12-17T15:00:00.000Z",
    });
    expect(badExtra.verificationStatus).toBe("suspicious");
    expect(badExtra.nonTokenCharges.otherRawCharges.audio).toBe("-1");
    expect(badExtra.notes.some((n) => n.includes("override rule"))).toBe(true);
  });
});
