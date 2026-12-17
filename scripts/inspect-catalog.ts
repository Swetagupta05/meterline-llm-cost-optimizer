import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CatalogSnapshotSchema,
  importOpenRouterCatalog,
  type CatalogSnapshot,
  type PricingRule,
} from "../src/lib/catalog";

const DEFAULT_STAGING_PATH = path.join(
  process.cwd(),
  "data",
  "staging",
  "local-latest-candidate.json"
);

interface InspectArgs {
  filePath: string;
  family?: string;
  host?: string;
  surface?: string;
  suspiciousOnly: boolean;
  limit: number;
}

function parseArgs(argv: string[]): InspectArgs {
  let filePath = DEFAULT_STAGING_PATH;
  let family: string | undefined;
  let host: string | undefined;
  let surface: string | undefined;
  let suspiciousOnly = false;
  let limit = 20;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--file" && argv[i + 1]) {
      filePath = path.resolve(argv[i + 1] ?? DEFAULT_STAGING_PATH);
      i += 1;
    } else if (arg === "--family" && argv[i + 1]) {
      family = (argv[i + 1] ?? "").toLowerCase();
      i += 1;
    } else if (arg === "--host" && argv[i + 1]) {
      host = (argv[i + 1] ?? "").toLowerCase();
      i += 1;
    } else if (arg === "--surface" && argv[i + 1]) {
      surface = (argv[i + 1] ?? "").toLowerCase();
      i += 1;
    } else if (arg === "--suspicious") {
      suspiciousOnly = true;
    } else if (arg === "--limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1] ?? "", 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
      i += 1;
    }
  }

  return { filePath, family, host, surface, suspiciousOnly, limit };
}

function formatUsdOrUnknown(val: number | null): string {
  return val === null ? "unknown" : `$${val}`;
}

function formatPricingLine(rule: PricingRule | undefined): string {
  if (!rule) return "pricing=unknown (no rule)";
  const tokenPart = `in=${formatUsdOrUnknown(rule.inputUsdPer1m)}/1M (raw=${
    rule.originalValues.input ?? "unknown"
  }), out=${formatUsdOrUnknown(rule.outputUsdPer1m)}/1M (raw=${
    rule.originalValues.output ?? "unknown"
  }), cacheRead=${formatUsdOrUnknown(rule.cachedInputUsdPer1m)}/1M`;

  const nonTokenParts: string[] = [];
  if (rule.nonTokenCharges.perRequestUsd !== null) {
    nonTokenParts.push(`req=$${rule.nonTokenCharges.perRequestUsd}`);
  }
  if (rule.nonTokenCharges.perImageUsd !== null) {
    nonTokenParts.push(`img=$${rule.nonTokenCharges.perImageUsd}`);
  }
  if (rule.nonTokenCharges.webSearchUsd !== null) {
    nonTokenParts.push(`webSearch=$${rule.nonTokenCharges.webSearchUsd}`);
  }

  const nonTokenStr =
    nonTokenParts.length > 0 ? ` | nonToken=[${nonTokenParts.join(", ")}]` : "";

  return `unit=${rule.originalBillingUnit} | status=${rule.verificationStatus} | ${tokenPart}${nonTokenStr}`;
}

async function loadSnapshot(
  filePath: string
): Promise<{ snapshot: CatalogSnapshot; originLabel: string }> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = CatalogSnapshotSchema.parse(JSON.parse(raw));
    return { snapshot: parsed, originLabel: filePath };
  } catch {
    const fallback = await importOpenRouterCatalog({ mode: "offline" });
    return {
      snapshot: fallback.snapshot,
      originLabel: "offline fixture fallback (no staged local snapshot found)",
    };
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { snapshot, originLabel } = await loadSnapshot(args.filePath);

  const modelById = new Map(snapshot.canonicalModels.map((m) => [m.id, m]));
  const pricingByOfferingId = new Map(
    snapshot.pricingRules.map((r) => [r.offeringId, r])
  );

  const filtered = snapshot.offerings.filter((offering) => {
    const model = modelById.get(offering.canonicalModelId);
    const rule = pricingByOfferingId.get(offering.id);
    if (args.family && model?.creator.toLowerCase() !== args.family) {
      return false;
    }
    if (args.host && offering.hostProvider.toLowerCase() !== args.host) {
      return false;
    }
    if (args.surface && offering.apiSurface.toLowerCase() !== args.surface) {
      return false;
    }
    if (args.suspiciousOnly && rule?.verificationStatus !== "suspicious") {
      return false;
    }
    return true;
  });

  console.log("=== Meterline Stage 01 — Catalogue Inspector ===");
  console.log(`Source file:      ${originLabel}`);
  console.log(`Snapshot version: ${snapshot.version} (${snapshot.status})`);
  console.log(`Checked at:       ${snapshot.checkedAt}`);
  console.log(
    `Totals:           ${snapshot.canonicalModels.length} models, ${snapshot.offerings.length} offerings (${filtered.length} matching filters)`
  );
  console.log("");

  for (const offering of filtered.slice(0, args.limit)) {
    const model = modelById.get(offering.canonicalModelId);
    const rule = pricingByOfferingId.get(offering.id);
    console.log(
      `- [${model?.creator ?? "unknown"}] ${offering.canonicalModelId} (openWeight=${
        model?.isOpenWeight ?? "unknown"
      })`
    );
    console.log(
      `  offeringId: ${offering.id}`
    );
    console.log(
      `  host=${offering.hostProvider} | surface=${offering.apiSurface} | endpointName=${
        offering.endpointName ?? "unknown"
      } | tag=${offering.endpointTag ?? "none"} | tier=${
        offering.serviceTier ?? "none"
      } | quant=${offering.quantization ?? "none"}`
    );
    console.log(`  pricing: ${formatPricingLine(rule)}`);
    console.log(
      `  caps: tools=${offering.capabilities.toolCalling}, json=${offering.capabilities.structuredOutput}, cache=${offering.capabilities.cachingSupport}, batch=${offering.capabilities.batchSupport} (${offering.capabilityVerificationStatus})`
    );
    console.log(
      `  provenance: ${rule?.sourceUrl ?? snapshot.sourceUrl} (retrieved ${
        rule?.retrievedAt ?? snapshot.checkedAt
      })`
    );
  }
}

main().catch((err) => {
  console.error(
    `[catalog:inspect] Failed: ${
      err instanceof Error ? err.message : String(err)
    }`
  );
  process.exit(1);
});
