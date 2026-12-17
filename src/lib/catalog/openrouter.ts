import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  OpenRouterRawEndpointSchema,
  OpenRouterRawModelSchema,
  type OpenRouterRawEndpoint,
  type OpenRouterRawModel,
} from "./schemas";
import { OPENROUTER_MODELS_URL, normalizeOpenRouterRecord } from "./normalize";
import {
  stageCatalogRecords,
  type SnapshotDiffSummary,
} from "./staging";
import type {
  CanonicalModel,
  CatalogSnapshot,
  ModelOffering,
  PricingRule,
} from "./types";

export const DEFAULT_OFFLINE_FIXTURE_PATH = path.join(
  process.cwd(),
  "data",
  "fixtures",
  "openrouter-sample.json"
);

export const REQUIRED_MODEL_FAMILIES = [
  "openai",
  "anthropic",
  "google",
  "mistralai",
  "deepseek",
  "meta-llama",
] as const;

const OpenRouterModelsEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
});

const OpenRouterEndpointsEnvelopeSchema = z.object({
  data: z
    .object({
      endpoints: z.array(z.unknown()).optional(),
    })
    .passthrough()
    .optional(),
});

const OfflineFixtureSchema = z.object({
  provenance: z.string().min(1),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  verificationStatus: z.string().min(1),
  retrievedAt: z.string().datetime(),
  models: z.array(z.unknown()).min(1),
  endpointsByModel: z.record(z.string(), z.array(z.unknown())).optional(),
});

export interface ValidationFailure {
  scope: "model" | "endpoint";
  identifier: string;
  reason: string;
}

export interface FamilyCoverageSummary {
  requiredFamilies: Record<string, number>;
  missingFamilies: string[];
  hostedOpenWeightOfferings: number;
  hostedProviders: string[];
}

export interface OpenRouterImportResult {
  modeUsed: "live" | "offline_fixture" | "offline_fallback";
  retrievedAt: string;
  sourceUrl: string;
  totalRawModels: number;
  validRawModels: number;
  invalidRawModels: number;
  endpointModelsAttempted: number;
  validEndpoints: number;
  invalidEndpoints: number;
  validationFailures: ValidationFailure[];
  warnings: string[];
  liveError: string | null;
  snapshot: CatalogSnapshot;
  diff: SnapshotDiffSummary;
  coverage: FamilyCoverageSummary;
  rawModels: OpenRouterRawModel[];
  rawEndpointsByModelId: Record<string, OpenRouterRawEndpoint[]>;
}

export interface OpenRouterImportOptions {
  mode?: "live" | "offline";
  allowOfflineFallback?: boolean;
  fixturePath?: string;
  previousSnapshot?: CatalogSnapshot | null;
  fetchEndpoints?: boolean;
  endpointPrefixes?: string[];
  maxEndpointModels?: number;
  endpointConcurrency?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  fetchFn: typeof fetch
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (response.status === 429) {
      throw new Error(`Rate limited by upstream API (HTTP 429) at ${url}`);
    }
    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status} at ${url}`);
    }

    return (await response.json()) as unknown;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Request timed out after ${timeoutMs}ms for ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  let index = 0;

  async function next(): Promise<void> {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      if (current !== undefined) {
        await worker(current);
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => next()));
}

function summarizeCoverage(
  canonicalModels: CanonicalModel[],
  offerings: ModelOffering[]
): FamilyCoverageSummary {
  const requiredFamilies: Record<string, number> = {};
  for (const family of REQUIRED_MODEL_FAMILIES) {
    requiredFamilies[family] = canonicalModels.filter(
      (m) => m.creator === family
    ).length;
  }

  const missingFamilies = REQUIRED_MODEL_FAMILIES.filter(
    (family) => (requiredFamilies[family] ?? 0) === 0
  );

  const openWeightModelIds = new Set(
    canonicalModels
      .filter((m) => m.isOpenWeight === "true")
      .map((m) => m.id)
  );

  const hostedOpenWeight = offerings.filter(
    (o) =>
      o.apiSurface === "hosted_inference" &&
      o.hostProvider !== "openrouter" &&
      openWeightModelIds.has(o.canonicalModelId)
  );

  const hostedProviders = Array.from(
    new Set(
      offerings
        .filter((o) => o.apiSurface === "hosted_inference")
        .map((o) => o.hostProvider)
    )
  ).sort();

  return {
    requiredFamilies,
    missingFamilies: [...missingFamilies],
    hostedOpenWeightOfferings: hostedOpenWeight.length,
    hostedProviders,
  };
}

function buildUrlFromDetailsLink(detailsPath: string): string | null {
  const trimmed = detailsPath.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://openrouter.ai/")) return trimmed;
  if (trimmed.startsWith("/")) return `https://openrouter.ai${trimmed}`;
  return null;
}

function processNormalizedDataset(params: {
  rawModelCandidates: unknown[];
  rawEndpointsInput: Record<string, unknown[]>;
  retrievedAt: string;
  sourceName: string;
  sourceUrl: string;
  modeUsed: "live" | "offline_fixture" | "offline_fallback";
  endpointModelsAttempted: number;
  warnings: string[];
  liveError: string | null;
  previousSnapshot?: CatalogSnapshot | null;
}): OpenRouterImportResult {
  const validationFailures: ValidationFailure[] = [];
  const validRawModels: OpenRouterRawModel[] = [];
  const validEndpointsByModel: Record<string, OpenRouterRawEndpoint[]> = {};

  const canonicalModels: CanonicalModel[] = [];
  const offerings: ModelOffering[] = [];
  const pricingRules: PricingRule[] = [];

  for (let i = 0; i < params.rawModelCandidates.length; i += 1) {
    const candidate = params.rawModelCandidates[i];
    const parsed = OpenRouterRawModelSchema.safeParse(candidate);
    if (!parsed.success) {
      const idGuess =
        typeof candidate === "object" &&
        candidate !== null &&
        "id" in candidate &&
        typeof (candidate as { id?: unknown }).id === "string"
          ? (candidate as { id: string }).id
          : `index:${i}`;
      validationFailures.push({
        scope: "model",
        identifier: idGuess,
        reason: parsed.error.issues
          .map((iss) => `${iss.path.join(".") || "root"}: ${iss.message}`)
          .join("; "),
      });
      continue;
    }

    const rawModel = parsed.data;
    validRawModels.push(rawModel);

    const routerNormalized = normalizeOpenRouterRecord({
      rawModel,
      retrievedAt: params.retrievedAt,
      sourceUrl: params.sourceUrl,
    });
    canonicalModels.push(routerNormalized.canonicalModel);
    offerings.push(routerNormalized.offering);
    pricingRules.push(routerNormalized.pricingRule);

    const rawEndpoints = params.rawEndpointsInput[rawModel.id] ?? [];
    if (rawEndpoints.length > 0) {
      const validEps: OpenRouterRawEndpoint[] = [];
      for (let j = 0; j < rawEndpoints.length; j += 1) {
        const epParsed = OpenRouterRawEndpointSchema.safeParse(rawEndpoints[j]);
        if (!epParsed.success) {
          validationFailures.push({
            scope: "endpoint",
            identifier: `${rawModel.id}#${j}`,
            reason: epParsed.error.issues
              .map((iss) => `${iss.path.join(".") || "root"}: ${iss.message}`)
              .join("; "),
          });
          continue;
        }
        validEps.push(epParsed.data);
        const epNormalized = normalizeOpenRouterRecord({
          rawModel,
          endpoint: epParsed.data,
          retrievedAt: params.retrievedAt,
        });
        offerings.push(epNormalized.offering);
        pricingRules.push(epNormalized.pricingRule);
      }
      if (validEps.length > 0) {
        validEndpointsByModel[rawModel.id] = validEps;
      }
    }
  }

  const version = `openrouter-${params.modeUsed}-${params.retrievedAt}`;
  const staged = stageCatalogRecords({
    canonicalModels,
    offerings,
    pricingRules,
    previousSnapshot: params.previousSnapshot,
    version,
    sourceName: params.sourceName,
    sourceUrl: params.sourceUrl,
    checkedAt: params.retrievedAt,
  });

  const validEndpoints = Object.values(validEndpointsByModel).reduce(
    (sum, list) => sum + list.length,
    0
  );
  const invalidModels = validationFailures.filter(
    (f) => f.scope === "model"
  ).length;
  const invalidEndpoints = validationFailures.filter(
    (f) => f.scope === "endpoint"
  ).length;

  return {
    modeUsed: params.modeUsed,
    retrievedAt: params.retrievedAt,
    sourceUrl: params.sourceUrl,
    totalRawModels: params.rawModelCandidates.length,
    validRawModels: validRawModels.length,
    invalidRawModels: invalidModels,
    endpointModelsAttempted: params.endpointModelsAttempted,
    validEndpoints,
    invalidEndpoints,
    validationFailures,
    warnings: params.warnings,
    liveError: params.liveError,
    snapshot: staged.snapshot,
    diff: staged.diff,
    coverage: summarizeCoverage(
      staged.snapshot.canonicalModels,
      staged.snapshot.offerings
    ),
    rawModels: validRawModels,
    rawEndpointsByModelId: validEndpointsByModel,
  };
}

export async function loadOfflineOpenRouterFixture(
  fixturePath: string = DEFAULT_OFFLINE_FIXTURE_PATH
): Promise<{
  retrievedAt: string;
  sourceName: string;
  sourceUrl: string;
  models: unknown[];
  endpointsByModel: Record<string, unknown[]>;
}> {
  const rawText = await readFile(fixturePath, "utf8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Malformed JSON in offline fixture ${fixturePath}: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  const validated = OfflineFixtureSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Invalid offline fixture schema at ${fixturePath}: ${validated.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }

  return {
    retrievedAt: validated.data.retrievedAt,
    sourceName: `${validated.data.sourceName} (offline fixture)`,
    sourceUrl: validated.data.sourceUrl,
    models: validated.data.models,
    endpointsByModel: validated.data.endpointsByModel ?? {},
  };
}

/**
 * Imports the public OpenRouter model catalogue (without an API key),
 * selectively retrieves endpoint-level host pricing for open-weight/target
 * families, validates and normalizes records, and falls back to the offline
 * fixture on API outage when permitted.
 */
export async function importOpenRouterCatalog(
  options: OpenRouterImportOptions = {}
): Promise<OpenRouterImportResult> {
  const mode = options.mode ?? "live";
  const allowOfflineFallback = options.allowOfflineFallback ?? true;
  const fixturePath = options.fixturePath ?? DEFAULT_OFFLINE_FIXTURE_PATH;
  const fetchEndpoints = options.fetchEndpoints ?? true;
  const endpointPrefixes = options.endpointPrefixes ?? [
    "meta-llama/",
    "deepseek/",
    "mistralai/",
  ];
  const maxEndpointModels = options.maxEndpointModels ?? 12;
  const endpointConcurrency = options.endpointConcurrency ?? 4;
  const timeoutMs = options.timeoutMs ?? 12000;
  const fetchFn = options.fetchFn ?? fetch;

  if (mode === "offline") {
    const fixture = await loadOfflineOpenRouterFixture(fixturePath);
    return processNormalizedDataset({
      rawModelCandidates: fixture.models,
      rawEndpointsInput: fixture.endpointsByModel,
      retrievedAt: fixture.retrievedAt,
      sourceName: fixture.sourceName,
      sourceUrl: fixture.sourceUrl,
      modeUsed: "offline_fixture",
      endpointModelsAttempted: Object.keys(fixture.endpointsByModel).length,
      warnings: [
        "Loaded source-derived offline development fixture; prices are candidate_router and not verified official rates.",
      ],
      liveError: null,
      previousSnapshot: options.previousSnapshot,
    });
  }

  const retrievedAt = new Date().toISOString();
  const warnings: string[] = [];

  try {
    const payload = await fetchJsonWithTimeout(
      OPENROUTER_MODELS_URL,
      timeoutMs,
      fetchFn
    );
    const envelope = OpenRouterModelsEnvelopeSchema.safeParse(payload);
    if (!envelope.success) {
      throw new Error(
        `Unexpected OpenRouter /api/v1/models envelope: ${envelope.error.message}`
      );
    }
    if (envelope.data.data.length === 0) {
      throw new Error("OpenRouter /api/v1/models returned an empty data array.");
    }

    const rawEndpointsInput: Record<string, unknown[]> = {};
    let endpointModelsAttempted = 0;

    if (fetchEndpoints) {
      const parsedModels: OpenRouterRawModel[] = [];
      for (const item of envelope.data.data) {
        const parsed = OpenRouterRawModelSchema.safeParse(item);
        if (parsed.success) parsedModels.push(parsed.data);
      }

      const selectedIds = new Set<string>();
      const candidatesForEndpoints: Array<{ id: string; detailsUrl: string }> = [];
      const perPrefixQuota = Math.max(
        1,
        Math.floor(maxEndpointModels / Math.max(1, endpointPrefixes.length))
      );

      // First allocate balanced slots across each configured prefix (e.g. meta-llama, deepseek, mistralai)
      for (const prefix of endpointPrefixes) {
        let countForPrefix = 0;
        for (const model of parsedModels) {
          if (candidatesForEndpoints.length >= maxEndpointModels) break;
          if (countForPrefix >= perPrefixQuota) break;
          if (selectedIds.has(model.id) || !model.id.startsWith(prefix)) continue;

          const detailsUrl = model.links?.details
            ? buildUrlFromDetailsLink(model.links.details)
            : null;
          if (!detailsUrl) continue;

          selectedIds.add(model.id);
          candidatesForEndpoints.push({ id: model.id, detailsUrl });
          countForPrefix += 1;
        }
      }

      // Fill any remaining endpoint budget with other open-weight models
      for (const model of parsedModels) {
        if (candidatesForEndpoints.length >= maxEndpointModels) break;
        if (selectedIds.has(model.id)) continue;
        const matchesPrefix = endpointPrefixes.some((p) =>
          model.id.startsWith(p)
        );
        if (!matchesPrefix && model.is_open_weight !== true) continue;

        const detailsUrl = model.links?.details
          ? buildUrlFromDetailsLink(model.links.details)
          : null;
        if (!detailsUrl) continue;

        selectedIds.add(model.id);
        candidatesForEndpoints.push({ id: model.id, detailsUrl });
      }

      endpointModelsAttempted = candidatesForEndpoints.length;

      await runWithConcurrency(
        candidatesForEndpoints,
        endpointConcurrency,
        async (target) => {
          try {
            const epPayload = await fetchJsonWithTimeout(
              target.detailsUrl,
              timeoutMs,
              fetchFn
            );
            const epEnv = OpenRouterEndpointsEnvelopeSchema.safeParse(epPayload);
            if (epEnv.success && epEnv.data.data?.endpoints) {
              rawEndpointsInput[target.id] = epEnv.data.data.endpoints;
            }
          } catch (err) {
            warnings.push(
              `Endpoint fetch skipped for ${target.id}: ${
                err instanceof Error ? err.message : String(err)
              }`
            );
          }
        }
      );
    }

    return processNormalizedDataset({
      rawModelCandidates: envelope.data.data,
      rawEndpointsInput,
      retrievedAt,
      sourceName: "OpenRouter Public Catalogue API",
      sourceUrl: OPENROUTER_MODELS_URL,
      modeUsed: "live",
      endpointModelsAttempted,
      warnings,
      liveError: null,
      previousSnapshot: options.previousSnapshot,
    });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (!allowOfflineFallback) {
      throw new Error(`Live OpenRouter import failed: ${errorMessage}`);
    }

    const fixture = await loadOfflineOpenRouterFixture(fixturePath);
    return processNormalizedDataset({
      rawModelCandidates: fixture.models,
      rawEndpointsInput: fixture.endpointsByModel,
      retrievedAt: fixture.retrievedAt,
      sourceName: fixture.sourceName,
      sourceUrl: fixture.sourceUrl,
      modeUsed: "offline_fallback",
      endpointModelsAttempted: Object.keys(fixture.endpointsByModel).length,
      warnings: [
        `Live OpenRouter API failed (${errorMessage}); fell back to offline fixture snapshot (${fixture.retrievedAt}).`,
      ],
      liveError: errorMessage,
      previousSnapshot: options.previousSnapshot,
    });
  }
}
