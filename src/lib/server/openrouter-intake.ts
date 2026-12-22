import {
  buildIntakeUserMessage,
  INTAKE_MAX_OUTPUT_TOKENS,
  INTAKE_SYSTEM_PROMPT,
  INTAKE_TEMPERATURE,
  INTAKE_TIMEOUT_MS,
} from "@/lib/intake/prompt";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD,
  MAX_SINGLE_SETTLEMENT_MICRO_USD,
} from "./budget-ledger";

/**
 * Conservative worst-case input tokens covering INTAKE_SYSTEM_PROMPT, serialized catalog IDs,
 * and max 2,000-char user description (at 1 token/char worst case + framing buffer).
 */
export const INTAKE_MAX_ESTIMATED_INPUT_TOKENS = 3_000;

/**
 * Safety multiplier (1.5x) applied to verified direct-provider prices to cushion external
 * OpenRouter router pricing variance. External OpenRouter billing (`usage.cost`) may still
 * differ from Meterline's conservative estimate; actual spend is settled honestly after return.
 */
export const INTAKE_EXTERNAL_BILLING_BUFFER_FACTOR = 1.5;

/**
 * Explicit allowlist mapping permitted OpenRouter model slugs (and catalog IDs) to
 * verified low-cost entries in `data/pricing/verified-catalog.json`.
 * Never infer cheapness solely from a model's name.
 */
export const PERMITTED_INTAKE_MODEL_CATALOG_IDS: Readonly<
  Record<string, string>
> = {
  "openai/gpt-6-luna": "openai::gpt-6-luna",
  "openai::gpt-6-luna": "openai::gpt-6-luna",
  "anthropic/claude-haiku-5.5": "anthropic::claude-haiku-5-5",
  "anthropic::claude-haiku-5-5": "anthropic::claude-haiku-5-5",
  "google/gemini-3.5-flash-lite": "google::gemini-3.5-flash-lite",
  "google::gemini-3.5-flash-lite": "google::gemini-3.5-flash-lite",
  "deepseek/deepseek-v4.1-flash-1017": "deepseek::deepseek-flash",
  "deepseek::deepseek-flash": "deepseek::deepseek-flash",
};

export interface VerifiedIntakeModelPolicy {
  configuredModel: string;
  catalogEntryId: string;
  inputUsdPer1m: number;
  outputUsdPer1m: number;
  conservativeReserveMicroUsd: number;
}

export class IntakeModelConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntakeModelConfigError";
  }
}

export interface OpenRouterIntakeCallResult {
  rawContent: string;
  usageMicroUsd?: number;
  usageCostStatus?: "valid" | "missing" | "invalid_or_out_of_range";
}

export type IntakeProviderErrorCode =
  | "DISABLED"
  | "TIMEOUT"
  | "AUTH_FAILED"
  | "RATE_LIMITED"
  | "BAD_REQUEST"
  | "UPSTREAM_5XX"
  | "UPSTREAM_ERROR";

export function parseOpenRouterUsageCostMicroUsd(rawCost: unknown): {
  usageMicroUsd: number | undefined;
  usageCostStatus: "valid" | "missing" | "invalid_or_out_of_range";
} {
  if (rawCost === undefined || rawCost === null) {
    return { usageMicroUsd: undefined, usageCostStatus: "missing" };
  }

  let usdNum: number;
  if (typeof rawCost === "number") {
    usdNum = rawCost;
  } else if (typeof rawCost === "string" && /^\d+(?:\.\d+)?$/.test(rawCost.trim())) {
    usdNum = Number(rawCost.trim());
  } else {
    return {
      usageMicroUsd: undefined,
      usageCostStatus: "invalid_or_out_of_range",
    };
  }

  if (!Number.isFinite(usdNum) || usdNum < 0) {
    return {
      usageMicroUsd: undefined,
      usageCostStatus: "invalid_or_out_of_range",
    };
  }

  const micro = Math.ceil(usdNum * 1_000_000);
  if (!Number.isSafeInteger(micro) || micro > MAX_SINGLE_SETTLEMENT_MICRO_USD) {
    return {
      usageMicroUsd: undefined,
      usageCostStatus: "invalid_or_out_of_range",
    };
  }

  return { usageMicroUsd: micro, usageCostStatus: "valid" };
}

export type OpenRouterIntakeCaller = (params: {
  model: string;
  systemPrompt: string;
  userMessage: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}) => Promise<OpenRouterIntakeCallResult>;

let customCallerForTests: OpenRouterIntakeCaller | null = null;

export function setOpenRouterIntakeCallerForTests(
  fn: OpenRouterIntakeCaller | null
): void {
  customCallerForTests = fn;
}

export class IntakeProviderError extends Error {
  readonly code: IntakeProviderErrorCode;
  constructor(code: IntakeProviderErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function getPinnedIntakeModel(): string | null {
  const model = process.env.OPENROUTER_INTAKE_MODEL?.trim();
  return model ? model : null;
}

export function isIntakeConfigured(): boolean {
  if (customCallerForTests) {
    return Boolean(getPinnedIntakeModel());
  }
  return Boolean(
    process.env.OPENROUTER_API_KEY?.trim() && getPinnedIntakeModel()
  );
}

/**
 * Resolves and strictly validates the pinned `OPENROUTER_INTAKE_MODEL` against
 * verified catalog pricing before reserving budget or calling OpenRouter.
 * Fails closed (`IntakeModelConfigError`) if unpermitted, unverified, unpriced,
 * expired, or above `MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD` ($0.10/call).
 *
 * Note: `verified-catalog.json` reflects official provider rates; external OpenRouter
 * billing may differ slightly from this upfront estimate.
 */
export function resolveVerifiedIntakeModelPolicy(params: {
  configuredModel: string | null;
  catalog: readonly VerifiedCatalogEntry[];
  runDate: string;
}): VerifiedIntakeModelPolicy {
  const configured = params.configuredModel?.trim();
  if (!configured) {
    throw new IntakeModelConfigError(
      "OPENROUTER_INTAKE_MODEL is not configured."
    );
  }

  const catalogEntryId = PERMITTED_INTAKE_MODEL_CATALOG_IDS[configured];
  if (!catalogEntryId) {
    throw new IntakeModelConfigError(
      "Configured OPENROUTER_INTAKE_MODEL is not on the verified permitted intake model allowlist."
    );
  }

  const entry = params.catalog.find((m) => m.id === catalogEntryId);
  if (!entry) {
    throw new IntakeModelConfigError(
      "Configured intake model is missing from the verified pricing catalog."
    );
  }

  if (entry.verificationStatus !== "verified") {
    throw new IntakeModelConfigError(
      "Configured intake model does not have verified pricing status."
    );
  }

  if (
    entry.inputUsdPer1m === null ||
    entry.outputUsdPer1m === null ||
    !Number.isFinite(entry.inputUsdPer1m) ||
    !Number.isFinite(entry.outputUsdPer1m) ||
    entry.inputUsdPer1m < 0 ||
    entry.outputUsdPer1m < 0
  ) {
    throw new IntakeModelConfigError(
      "Configured intake model is missing verified input/output pricing."
    );
  }

  if (entry.validUntil !== null && params.runDate > entry.validUntil) {
    throw new IntakeModelConfigError(
      "Configured intake model pricing has expired past validUntil and requires re-verification."
    );
  }

  const rawWorstCaseMicroUsd =
    (INTAKE_MAX_ESTIMATED_INPUT_TOKENS * entry.inputUsdPer1m +
      INTAKE_MAX_OUTPUT_TOKENS * entry.outputUsdPer1m) *
    INTAKE_EXTERNAL_BILLING_BUFFER_FACTOR;

  const conservativeReserveMicroUsd = Math.max(
    1,
    Math.ceil(rawWorstCaseMicroUsd)
  );

  if (conservativeReserveMicroUsd > MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD) {
    throw new IntakeModelConfigError(
      `Configured intake model worst-case per-call cost (${conservativeReserveMicroUsd} micro-USD) exceeds allowed per-call cap (${MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD} micro-USD).`
    );
  }

  return {
    configuredModel: configured,
    catalogEntryId: entry.id,
    inputUsdPer1m: entry.inputUsdPer1m,
    outputUsdPer1m: entry.outputUsdPer1m,
    conservativeReserveMicroUsd,
  };
}

/**
 * Invokes the pinned OpenRouter structured-output model with temperature 0,
 * capped max_tokens, no tools, XML-delimited user input, and a strict 12s timeout.
 * Never logs raw user descriptions.
 */
export async function callOpenRouterIntake(params: {
  description: string;
  catalog: readonly VerifiedCatalogEntry[];
}): Promise<OpenRouterIntakeCallResult> {
  const model = getPinnedIntakeModel();
  if (!model) {
    throw new IntakeProviderError(
      "DISABLED",
      "OPENROUTER_INTAKE_MODEL is not configured."
    );
  }

  const userMessage = buildIntakeUserMessage(
    params.description,
    params.catalog
  );

  if (customCallerForTests) {
    return customCallerForTests({
      model,
      systemPrompt: INTAKE_SYSTEM_PROMPT,
      userMessage,
      temperature: INTAKE_TEMPERATURE,
      maxTokens: INTAKE_MAX_OUTPUT_TOKENS,
      timeoutMs: INTAKE_TIMEOUT_MS,
    });
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new IntakeProviderError(
      "DISABLED",
      "AI extraction is not configured on this server."
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INTAKE_TIMEOUT_MS);

  try {
    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: INTAKE_TEMPERATURE,
          max_tokens: INTAKE_MAX_OUTPUT_TOKENS,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: INTAKE_SYSTEM_PROMPT },
            { role: "user", content: userMessage },
          ],
        }),
        signal: controller.signal,
        cache: "no-store",
      }
    );

    if (response.status >= 500) {
      throw new IntakeProviderError(
        "UPSTREAM_5XX",
        `OpenRouter returned HTTP ${response.status}.`
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new IntakeProviderError(
        "AUTH_FAILED",
        `OpenRouter rejected server credentials (HTTP ${response.status}).`
      );
    }
    if (response.status === 429) {
      throw new IntakeProviderError(
        "RATE_LIMITED",
        "OpenRouter rate limit reached (HTTP 429)."
      );
    }
    if (response.status === 400) {
      throw new IntakeProviderError(
        "BAD_REQUEST",
        "OpenRouter rejected the request payload (HTTP 400)."
      );
    }
    if (!response.ok) {
      throw new IntakeProviderError(
        "UPSTREAM_ERROR",
        `OpenRouter returned HTTP ${response.status}.`
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: { cost?: unknown };
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      throw new IntakeProviderError(
        "UPSTREAM_ERROR",
        "OpenRouter returned an empty response."
      );
    }

    const parsedCost = parseOpenRouterUsageCostMicroUsd(data.usage?.cost);

    return {
      rawContent,
      usageMicroUsd: parsedCost.usageMicroUsd,
      usageCostStatus: parsedCost.usageCostStatus,
    };
  } catch (err) {
    if (err instanceof IntakeProviderError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new IntakeProviderError(
        "TIMEOUT",
        "AI workload extraction timed out after 12 seconds."
      );
    }
    throw new IntakeProviderError(
      "UPSTREAM_ERROR",
      "Upstream AI extraction request failed."
    );
  } finally {
    clearTimeout(timer);
  }
}
