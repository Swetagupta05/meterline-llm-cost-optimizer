import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CatalogSnapshotSchema,
  importOpenRouterCatalog,
  type CatalogSnapshot,
  type OpenRouterImportResult,
} from "../src/lib/catalog";

const DEFAULT_STAGING_OUTPUT_PATH = path.join(
  process.cwd(),
  "data",
  "staging",
  "local-latest-candidate.json"
);

export interface CliArgs {
  offline: boolean;
  allowFallback: boolean;
  fetchEndpoints: boolean;
  endpointsLimit: number;
  outPath: string;
}

export function parseArgs(argv: string[]): CliArgs {
  let offline = false;
  let allowFallback = true;
  let fetchEndpoints = true;
  let endpointsLimit = 12;
  let outPath = DEFAULT_STAGING_OUTPUT_PATH;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--offline") {
      offline = true;
    } else if (arg === "--no-fallback") {
      allowFallback = false;
    } else if (arg === "--no-endpoints") {
      fetchEndpoints = false;
    } else if (arg === "--endpoints-limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] ?? "", 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        endpointsLimit = parsed;
      }
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = path.resolve(argv[i + 1] ?? DEFAULT_STAGING_OUTPUT_PATH);
      i += 1;
    }
  }

  return {
    offline,
    allowFallback,
    fetchEndpoints,
    endpointsLimit,
    outPath,
  };
}

export async function readPreviousSnapshot(
  filePath: string
): Promise<CatalogSnapshot | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = CatalogSnapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface SnapshotWriteDecision {
  shouldWrite: boolean;
  reason:
    | "preserved_verified_snapshot"
    | "preserved_existing_usable_snapshot"
    | "saved_fallback_snapshot"
    | "saved_snapshot";
}

/**
 * Decides whether to persist the newly imported snapshot or preserve an
 * existing usable snapshot at `outPath`.
 * - Never overwrites an existing verified snapshot with an unverified one.
 * - On live API outage (`offline_fallback`), preserves any existing usable
 *   snapshot (e.g. a previously imported live snapshot) rather than replacing
 *   it with the smaller offline fixture.
 * - Writes the fallback fixture when no usable previous snapshot exists.
 */
export function decideSnapshotPersistence(params: {
  previousSnapshot: CatalogSnapshot | null;
  result: OpenRouterImportResult;
}): SnapshotWriteDecision {
  const { previousSnapshot, result } = params;
  const hasUsablePrevious =
    previousSnapshot !== null && previousSnapshot.offerings.length > 0;

  if (
    hasUsablePrevious &&
    previousSnapshot.status === "verified" &&
    result.snapshot.status !== "verified"
  ) {
    return {
      shouldWrite: false,
      reason: "preserved_verified_snapshot",
    };
  }

  if (result.modeUsed === "offline_fallback" && hasUsablePrevious) {
    return {
      shouldWrite: false,
      reason: "preserved_existing_usable_snapshot",
    };
  }

  if (
    result.modeUsed === "offline_fallback" ||
    result.modeUsed === "offline_fixture"
  ) {
    return {
      shouldWrite: true,
      reason: "saved_fallback_snapshot",
    };
  }

  return {
    shouldWrite: true,
    reason: "saved_snapshot",
  };
}

export async function runImportCli(options: {
  args: CliArgs;
  fetchFn?: typeof fetch;
  fixturePath?: string;
}): Promise<{
  result: OpenRouterImportResult;
  decision: SnapshotWriteDecision;
}> {
  const { args } = options;
  const previousSnapshot = await readPreviousSnapshot(args.outPath);

  const result = await importOpenRouterCatalog({
    mode: args.offline ? "offline" : "live",
    allowOfflineFallback: args.allowFallback,
    fetchEndpoints: args.fetchEndpoints,
    maxEndpointModels: args.endpointsLimit,
    previousSnapshot,
    fetchFn: options.fetchFn,
    fixturePath: options.fixturePath,
  });

  const decision = decideSnapshotPersistence({ previousSnapshot, result });

  if (decision.shouldWrite) {
    await mkdir(path.dirname(args.outPath), { recursive: true });
    await writeFile(
      args.outPath,
      JSON.stringify(result.snapshot, null, 2) + "\n",
      "utf8"
    );
  }

  return { result, decision };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { result, decision } = await runImportCli({ args });

  console.log("=== Meterline Stage 01 — OpenRouter Catalogue Import ===");
  console.log(`Mode used:            ${result.modeUsed}`);
  console.log(`Retrieved at:         ${result.retrievedAt}`);
  console.log(`Source URL:           ${result.sourceUrl}`);
  console.log(`Snapshot status:      ${result.snapshot.status}`);
  console.log(
    `Raw models:           ${result.validRawModels} valid / ${result.invalidRawModels} invalid (${result.totalRawModels} total)`
  );
  console.log(
    `Endpoint details:     ${result.validEndpoints} valid / ${result.invalidEndpoints} invalid (${result.endpointModelsAttempted} models queried)`
  );
  console.log(
    `Staged totals:        ${result.snapshot.canonicalModels.length} canonical models, ${result.snapshot.offerings.length} offerings, ${result.snapshot.pricingRules.length} pricing rules`
  );
  console.log(
    `Required 6 families:  ${Object.entries(result.coverage.requiredFamilies)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ")}`
  );
  console.log(
    `Missing families:     ${
      result.coverage.missingFamilies.length === 0
        ? "none"
        : result.coverage.missingFamilies.join(", ")
    }`
  );
  console.log(
    `Hosted open-weight:   ${result.coverage.hostedOpenWeightOfferings} offerings (hosts: ${
      result.coverage.hostedProviders.join(", ") || "none"
    })`
  );
  console.log(
    `Staging diff:         hasPrev=${result.diff.hasPreviousSnapshot}, addedModels=${result.diff.addedCanonicalModelIds.length}, addedOfferings=${result.diff.addedOfferingIds.length}, missingOfferings=${result.diff.missingOfferingIds.length}, priceChanges=${result.diff.priceChanges.length}, suspicious=${result.diff.suspiciousOfferingIds.length}, idempotentNoOp=${result.diff.isIdempotentNoOp}`
  );

  if (result.warnings.length > 0) {
    console.log("Warnings:");
    for (const w of result.warnings) {
      console.log(`  - ${w}`);
    }
  }

  if (decision.shouldWrite) {
    console.log(
      `Snapshot persistence: ${decision.reason} -> ${args.outPath}`
    );
  } else {
    console.log(
      `Snapshot persistence: ${decision.reason}; preserved existing snapshot at ${args.outPath}`
    );
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(
      `[catalog:import] Unrecoverable failure: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
    process.exit(1);
  });
}
