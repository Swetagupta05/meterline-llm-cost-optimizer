import {
  buildIntakeUserMessage,
  INTAKE_MAX_OUTPUT_TOKENS,
  INTAKE_SYSTEM_PROMPT,
  INTAKE_TEMPERATURE,
  INTAKE_TIMEOUT_MS,
} from "@/lib/intake/prompt";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";

export interface OpenRouterIntakeCallResult {
  rawContent: string;
  usageMicroUsd?: number;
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
  readonly code: "DISABLED" | "TIMEOUT" | "UPSTREAM_5XX" | "UPSTREAM_ERROR";
  constructor(
    code: "DISABLED" | "TIMEOUT" | "UPSTREAM_5XX" | "UPSTREAM_ERROR",
    message: string
  ) {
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
    return Boolean(getPinnedIntakeModel() ?? "test-pinned-model");
  }
  return Boolean(
    process.env.OPENROUTER_API_KEY?.trim() && getPinnedIntakeModel()
  );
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
  const model = getPinnedIntakeModel() ?? (customCallerForTests ? "pinned-test-model" : null);
  const userMessage = buildIntakeUserMessage(
    params.description,
    params.catalog
  );

  if (customCallerForTests) {
    if (!model) {
      throw new IntakeProviderError(
        "DISABLED",
        "OPENROUTER_INTAKE_MODEL is not configured."
      );
    }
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
  if (!apiKey || !model) {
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
    if (!response.ok) {
      throw new IntakeProviderError(
        "UPSTREAM_ERROR",
        `OpenRouter returned HTTP ${response.status}.`
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: { cost?: number };
    };
    const rawContent = data.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      throw new IntakeProviderError(
        "UPSTREAM_ERROR",
        "OpenRouter returned an empty response."
      );
    }

    const usageCost = data.usage?.cost;
    const usageMicroUsd =
      typeof usageCost === "number" &&
      Number.isFinite(usageCost) &&
      usageCost >= 0
        ? Math.ceil(usageCost * 1_000_000)
        : undefined;

    return { rawContent, usageMicroUsd };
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
