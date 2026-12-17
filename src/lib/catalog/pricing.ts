import type {
  BillingUnit,
  ExactDecimalPricingStrings,
  NonTokenCharges,
  OriginalPricingValues,
  PricingRule,
  PricingVerificationStatus,
} from "./types";
import type { OpenRouterRawPricing } from "./schemas";

export interface NormalizedAmountResult {
  status: "ok" | "unknown" | "suspicious";
  /** Decimal string preserved without binary float rounding noise (e.g. "0.29"). */
  decimalString: string | null;
  /** Numeric value in USD (or USD per 1M tokens when scaled). Null if unknown/suspicious. */
  numericValue: number | null;
  rawString: string | null;
  reason?: string;
}

const SCIENTIFIC_DECIMAL_RE =
  /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

/**
 * Bound exponent/padding length so pathological inputs like "1e1000000000"
 * fail safely instead of throwing RangeError inside String.prototype.repeat().
 */
const MAX_DECIMAL_SHIFT_MAGNITUDE = 350;

/**
 * Shifts a decimal string by `powerOfTen` places without IEEE-754 float drift.
 * Returns null for invalid syntax or unsafe/unbounded exponents.
 */
export function shiftDecimalString(raw: string, powerOfTen: number): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = SCIENTIFIC_DECIMAL_RE.exec(trimmed);
  if (!match) return null;

  const sign = match[1] === "-" ? "-" : "";
  const intPart = match[2] ?? "";
  const fracPart = match[3] ?? match[4] ?? "";
  const expRaw = match[5];

  let expPart = 0;
  if (expRaw !== undefined) {
    expPart = Number.parseInt(expRaw, 10);
    if (
      !Number.isSafeInteger(expPart) ||
      Math.abs(expPart) > MAX_DECIMAL_SHIFT_MAGNITUDE
    ) {
      return null;
    }
  }

  const digits = `${intPart}${fracPart}`;
  if (!digits || /^0+$/.test(digits)) {
    return "0";
  }

  const newDecimalPos = intPart.length + expPart + powerOfTen;
  if (
    Math.abs(newDecimalPos) > MAX_DECIMAL_SHIFT_MAGNITUDE ||
    Math.abs(newDecimalPos - digits.length) > MAX_DECIMAL_SHIFT_MAGNITUDE
  ) {
    return null;
  }

  let result: string;
  if (newDecimalPos <= 0) {
    result = `0.${"0".repeat(-newDecimalPos)}${digits}`;
  } else if (newDecimalPos >= digits.length) {
    result = `${digits}${"0".repeat(newDecimalPos - digits.length)}`;
  } else {
    result = `${digits.slice(0, newDecimalPos)}.${digits.slice(newDecimalPos)}`;
  }

  if (result.includes(".")) {
    const [rawWhole = "0", rawDec = ""] = result.split(".");
    const whole = rawWhole.replace(/^0+(?=\d)/, "") || "0";
    const dec = rawDec.replace(/0+$/, "");
    result = dec.length > 0 ? `${whole}.${dec}` : whole;
  } else {
    result = result.replace(/^0+(?=\d)/, "") || "0";
  }

  if (result === "0") return "0";
  return `${sign}${result}`;
}

export type TokenScaleUnit = "per_token" | "per_1k_tokens" | "per_1m_tokens";

const SCALE_POWERS: Record<TokenScaleUnit, number> = {
  per_token: 6,
  per_1k_tokens: 3,
  per_1m_tokens: 0,
};

/**
 * Normalizes a token price into USD per 1,000,000 tokens.
 * - Missing / null / empty values remain "unknown" (never coerced to 0).
 * - Negative values (e.g. OpenRouter "-1" dynamic marker) are flagged "suspicious".
 * - Positive values that underflow IEEE-754 number to 0 (e.g. 1e-330) are flagged
 *   "suspicious" instead of silently becoming 0.
 */
export function normalizeTokenPriceToPerMillion(
  raw: string | number | null | undefined,
  unit: TokenScaleUnit = "per_token"
): NormalizedAmountResult {
  if (raw === null || raw === undefined) {
    return {
      status: "unknown",
      decimalString: null,
      numericValue: null,
      rawString: null,
      reason: "missing_value",
    };
  }

  const rawString = typeof raw === "number" ? String(raw) : raw.trim();
  if (rawString.length === 0) {
    return {
      status: "unknown",
      decimalString: null,
      numericValue: null,
      rawString: null,
      reason: "empty_string",
    };
  }

  const shifted = shiftDecimalString(rawString, SCALE_POWERS[unit]);
  if (shifted === null) {
    return {
      status: "suspicious",
      decimalString: null,
      numericValue: null,
      rawString,
      reason: "invalid_or_unbounded_number_format",
    };
  }

  if (shifted.startsWith("-")) {
    return {
      status: "suspicious",
      decimalString: null,
      numericValue: null,
      rawString,
      reason: "negative_or_dynamic_sentinel",
    };
  }

  const numericValue = Number(shifted);
  if (!Number.isFinite(numericValue)) {
    return {
      status: "suspicious",
      decimalString: null,
      numericValue: null,
      rawString,
      reason: "non_finite_number",
    };
  }

  // Guard against positive non-zero values underflowing to 0 in IEEE-754
  if (shifted !== "0" && numericValue === 0) {
    return {
      status: "suspicious",
      decimalString: shifted,
      numericValue: null,
      rawString,
      reason: "positive_underflow_to_zero",
    };
  }

  return {
    status: "ok",
    decimalString: shifted,
    numericValue,
    rawString,
  };
}

/**
 * Normalizes a flat USD fee (e.g. per_request, per_image, web_search) without
 * scaling it by 1,000,000.
 */
export function normalizeFlatUsdFee(
  raw: string | number | null | undefined
): NormalizedAmountResult {
  return normalizeTokenPriceToPerMillion(raw, "per_1m_tokens");
}

function toRawString(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const text = typeof raw === "number" ? String(raw) : raw.trim();
  return text.length > 0 ? text : null;
}

const KNOWN_OPENROUTER_PRICING_KEYS = new Set([
  "prompt",
  "completion",
  "input_cache_read",
  "input_cache_write",
  "internal_reasoning",
  "request",
  "image",
  "web_search",
  "overrides",
  "discount",
]);

function createEmptyOriginalValues(): OriginalPricingValues {
  return {
    input: null,
    output: null,
    cachedInput: null,
    cacheWrite: null,
    batchInput: null,
    batchOutput: null,
    internalReasoning: null,
    perRequest: null,
    perImage: null,
    webSearch: null,
  };
}

function createEmptyExactDecimals(): ExactDecimalPricingStrings {
  return {
    input: null,
    output: null,
    cachedInput: null,
    cacheWrite: null,
    batchInput: null,
    batchOutput: null,
    internalReasoning: null,
  };
}

/**
 * Builds a PricingRule from an OpenRouter pricing object while preserving
 * raw strings and exact decimal strings, separating non-token/request fees,
 * and guarding against missing or suspicious pricing.
 */
export function normalizeOpenRouterPricing(params: {
  offeringId: string;
  pricing: OpenRouterRawPricing | null | undefined;
  sourceUrl: string;
  retrievedAt: string;
  verificationStatus?: PricingVerificationStatus;
}): PricingRule {
  const { offeringId, pricing, sourceUrl, retrievedAt } = params;
  const notes: string[] = [];

  if (!pricing) {
    return {
      offeringId,
      currency: "USD",
      originalBillingUnit: "unknown",
      originalValues: createEmptyOriginalValues(),
      exactDecimalStrings: createEmptyExactDecimals(),
      inputUsdPer1m: null,
      outputUsdPer1m: null,
      cachedInputUsdPer1m: null,
      cacheWriteUsdPer1m: null,
      batchInputUsdPer1m: null,
      batchOutputUsdPer1m: null,
      internalReasoningUsdPer1m: null,
      nonTokenCharges: {
        perRequestUsd: null,
        perImageUsd: null,
        webSearchUsd: null,
        otherRawCharges: {},
      },
      effectiveDate: null,
      sourceUrl,
      verificationStatus: "unknown",
      retrievedAt,
      notes: ["Pricing object missing from source record."],
    };
  }

  const inputNorm = normalizeTokenPriceToPerMillion(pricing.prompt, "per_token");
  const outputNorm = normalizeTokenPriceToPerMillion(
    pricing.completion,
    "per_token"
  );
  const cacheReadNorm = normalizeTokenPriceToPerMillion(
    pricing.input_cache_read,
    "per_token"
  );
  const cacheWriteNorm = normalizeTokenPriceToPerMillion(
    pricing.input_cache_write,
    "per_token"
  );
  const reasoningNorm = normalizeTokenPriceToPerMillion(
    pricing.internal_reasoning,
    "per_token"
  );

  // Non-token / flat charges (MUST NOT be multiplied by 1,000,000)
  const requestNorm = normalizeFlatUsdFee(pricing.request);
  const imageNorm = normalizeFlatUsdFee(pricing.image);
  const webSearchNorm = normalizeFlatUsdFee(pricing.web_search);

  const otherRawCharges: Record<string, string> = {};
  let hasSuspiciousOtherCharge = false;
  let hasPositiveOtherCharge = false;

  if (pricing.overrides !== undefined && pricing.overrides !== null) {
    const count = Array.isArray(pricing.overrides)
      ? pricing.overrides.length
      : 1;
    notes.push(
      `Upstream pricing includes ${count} time/condition override rule(s); base rates shown as candidate_router.`
    );
  }

  if (pricing.discount !== undefined && pricing.discount !== null) {
    const discountText = String(pricing.discount).trim();
    if (discountText.length > 0 && discountText !== "0") {
      notes.push(`Upstream endpoint reports discount=${discountText}.`);
    }
  }

  for (const [key, val] of Object.entries(pricing)) {
    if (KNOWN_OPENROUTER_PRICING_KEYS.has(key) || val === null || val === undefined) {
      continue;
    }

    if (typeof val === "string" || typeof val === "number") {
      const check = normalizeFlatUsdFee(val);
      otherRawCharges[key] = check.rawString ?? String(val);
      if (check.status === "suspicious") {
        hasSuspiciousOtherCharge = true;
      } else if (check.numericValue !== null && check.numericValue > 0) {
        hasPositiveOtherCharge = true;
      }
    } else {
      otherRawCharges[key] = JSON.stringify(val);
      hasSuspiciousOtherCharge = true;
    }
  }

  const originalValues: OriginalPricingValues = {
    input: toRawString(pricing.prompt),
    output: toRawString(pricing.completion),
    cachedInput: toRawString(pricing.input_cache_read),
    cacheWrite: toRawString(pricing.input_cache_write),
    batchInput: null,
    batchOutput: null,
    internalReasoning: toRawString(pricing.internal_reasoning),
    perRequest: toRawString(pricing.request),
    perImage: toRawString(pricing.image),
    webSearch: toRawString(pricing.web_search),
  };

  const exactDecimalStrings: ExactDecimalPricingStrings = {
    input: inputNorm.decimalString,
    output: outputNorm.decimalString,
    cachedInput: cacheReadNorm.decimalString,
    cacheWrite: cacheWriteNorm.decimalString,
    batchInput: null,
    batchOutput: null,
    internalReasoning: reasoningNorm.decimalString,
  };

  const nonTokenCharges: NonTokenCharges = {
    perRequestUsd: requestNorm.numericValue,
    perImageUsd: imageNorm.numericValue,
    webSearchUsd: webSearchNorm.numericValue,
    otherRawCharges,
  };

  const hasTokenPricing =
    inputNorm.numericValue !== null || outputNorm.numericValue !== null;
  const hasPositiveRequestFee =
    requestNorm.numericValue !== null && requestNorm.numericValue > 0;
  const hasPositiveImageFee =
    imageNorm.numericValue !== null && imageNorm.numericValue > 0;
  const hasPositiveWebSearchFee =
    webSearchNorm.numericValue !== null && webSearchNorm.numericValue > 0;
  const hasAnyNonTokenFee =
    hasPositiveRequestFee ||
    hasPositiveImageFee ||
    hasPositiveWebSearchFee ||
    hasPositiveOtherCharge;

  let originalBillingUnit: BillingUnit = "unknown";
  if (hasTokenPricing && hasPositiveRequestFee && !hasPositiveImageFee && !hasPositiveWebSearchFee && !hasPositiveOtherCharge) {
    originalBillingUnit = "mixed_token_and_request";
    notes.push(
      "Record includes per-request charge alongside token pricing; stored separately."
    );
  } else if (hasTokenPricing && hasAnyNonTokenFee) {
    originalBillingUnit = "mixed_token_and_non_token";
    notes.push(
      "Record includes non-token charges (request, image, web_search, or audio) alongside token pricing; stored separately."
    );
  } else if (hasTokenPricing) {
    originalBillingUnit = "per_token";
  } else if (hasPositiveRequestFee) {
    originalBillingUnit = "per_request";
    notes.push("Request-based pricing only; token rates are unknown/absent.");
  } else if (hasPositiveImageFee) {
    originalBillingUnit = "per_image";
    notes.push("Image-based pricing only; token rates are unknown/absent.");
  } else if (hasPositiveWebSearchFee) {
    originalBillingUnit = "per_web_search";
    notes.push("Web-search pricing only; token rates are unknown/absent.");
  } else if (hasPositiveOtherCharge) {
    originalBillingUnit = "unsupported_or_other";
    notes.push(
      "Additional non-token charge unit detected without standard token rates; flagged for review."
    );
  }

  const allNormalized = [
    inputNorm,
    outputNorm,
    cacheReadNorm,
    cacheWriteNorm,
    reasoningNorm,
    requestNorm,
    imageNorm,
    webSearchNorm,
  ];
  const hasSuspicious =
    allNormalized.some((r) => r.status === "suspicious") ||
    hasSuspiciousOtherCharge;

  if (hasSuspicious) {
    notes.push(
      "Suspicious, unbounded, underflowing, or sentinel price detected (e.g. negative or non-numeric value)."
    );
  }

  let verificationStatus: PricingVerificationStatus =
    params.verificationStatus ?? "candidate_router";

  if (hasSuspicious) {
    verificationStatus = "suspicious";
  } else if (originalBillingUnit === "unsupported_or_other") {
    verificationStatus = "pending_verification";
  } else if (!hasTokenPricing && !hasAnyNonTokenFee) {
    verificationStatus = "unknown";
    notes.push("No valid input, output, request, image, or web-search pricing found.");
  }

  return {
    offeringId,
    currency: "USD",
    originalBillingUnit,
    originalValues,
    exactDecimalStrings,
    inputUsdPer1m: inputNorm.numericValue,
    outputUsdPer1m: outputNorm.numericValue,
    cachedInputUsdPer1m: cacheReadNorm.numericValue,
    cacheWriteUsdPer1m: cacheWriteNorm.numericValue,
    batchInputUsdPer1m: null,
    batchOutputUsdPer1m: null,
    internalReasoningUsdPer1m: reasoningNorm.numericValue,
    nonTokenCharges,
    effectiveDate: null,
    sourceUrl,
    verificationStatus,
    retrievedAt,
    notes,
  };
}
