import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CatalogSnapshotSchema,
  normalizeOpenRouterRecord,
  OpenRouterRawModelSchema,
  type CatalogSnapshot,
} from "@/lib/catalog";
import { runImportCli } from "../../scripts/import-openrouter";

function makeSnapshot(status: CatalogSnapshot["status"], version: string): CatalogSnapshot {
  const raw = OpenRouterRawModelSchema.parse({
    id: "openai/gpt-5",
    name: "OpenAI: GPT-5",
    pricing: { prompt: "0.00000125", completion: "0.00001" },
  });
  const norm = normalizeOpenRouterRecord({
    rawModel: raw,
    retrievedAt: "2026-12-17T10:00:00.000Z",
  });
  return {
    version,
    status,
    sourceName: "Existing Snapshot",
    sourceUrl: "https://openrouter.ai/api/v1/models",
    checkedAt: "2026-12-17T10:00:00.000Z",
    canonicalModels: [norm.canonicalModel],
    offerings: [norm.offering],
    pricingRules: [
      {
        ...norm.pricingRule,
        verificationStatus:
          status === "verified" ? "verified_official" : "candidate_router",
      },
    ],
  };
}

const outageFetch: typeof fetch = async () => {
  throw new Error("Simulated upstream outage");
};

describe("CLI snapshot persistence on API outage", () => {
  let tmpDir = "";

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "meterline-cli-test-"));
  });

  afterEach(async () => {
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("preserves an existing live usable snapshot when API outage triggers offline_fallback", async () => {
    const outPath = path.join(tmpDir, "snapshot.json");
    const existingLive = makeSnapshot("staging", "openrouter-live-existing");
    await writeFile(outPath, JSON.stringify(existingLive), "utf8");

    const { result, decision } = await runImportCli({
      args: {
        offline: false,
        allowFallback: true,
        fetchEndpoints: false,
        endpointsLimit: 0,
        outPath,
      },
      fetchFn: outageFetch,
    });

    expect(result.modeUsed).toBe("offline_fallback");
    expect(decision.shouldWrite).toBe(false);
    expect(decision.reason).toBe("preserved_existing_usable_snapshot");

    const onDisk = CatalogSnapshotSchema.parse(
      JSON.parse(await readFile(outPath, "utf8"))
    );
    expect(onDisk.version).toBe("openrouter-live-existing");
    expect(onDisk.offerings).toHaveLength(1);
  });

  it("preserves an existing verified snapshot when API outage triggers offline_fallback", async () => {
    const outPath = path.join(tmpDir, "snapshot.json");
    const existingVerified = makeSnapshot("verified", "verified-official-v1");
    await writeFile(outPath, JSON.stringify(existingVerified), "utf8");

    const { result, decision } = await runImportCli({
      args: {
        offline: false,
        allowFallback: true,
        fetchEndpoints: false,
        endpointsLimit: 0,
        outPath,
      },
      fetchFn: outageFetch,
    });

    expect(result.modeUsed).toBe("offline_fallback");
    expect(decision.shouldWrite).toBe(false);
    expect(decision.reason).toBe("preserved_verified_snapshot");

    const onDisk = CatalogSnapshotSchema.parse(
      JSON.parse(await readFile(outPath, "utf8"))
    );
    expect(onDisk.version).toBe("verified-official-v1");
    expect(onDisk.status).toBe("verified");
  });

  it("saves the offline fixture when no existing snapshot file is present on outage", async () => {
    const outPath = path.join(tmpDir, "nested", "snapshot.json");

    const { result, decision } = await runImportCli({
      args: {
        offline: false,
        allowFallback: true,
        fetchEndpoints: false,
        endpointsLimit: 0,
        outPath,
      },
      fetchFn: outageFetch,
    });

    expect(result.modeUsed).toBe("offline_fallback");
    expect(decision.shouldWrite).toBe(true);
    expect(decision.reason).toBe("saved_fallback_snapshot");

    const onDisk = CatalogSnapshotSchema.parse(
      JSON.parse(await readFile(outPath, "utf8"))
    );
    expect(onDisk.offerings.length).toBeGreaterThan(10);
  });

  it("handles existing empty or invalid snapshot files safely by writing the fallback snapshot", async () => {
    const emptyPath = path.join(tmpDir, "empty-offerings.json");
    const emptySnapshot: CatalogSnapshot = {
      version: "empty-v1",
      status: "staging",
      sourceName: "Empty",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      checkedAt: "2026-12-17T10:00:00.000Z",
      canonicalModels: [],
      offerings: [],
      pricingRules: [],
    };
    await writeFile(emptyPath, JSON.stringify(emptySnapshot), "utf8");

    const emptyRun = await runImportCli({
      args: {
        offline: false,
        allowFallback: true,
        fetchEndpoints: false,
        endpointsLimit: 0,
        outPath: emptyPath,
      },
      fetchFn: outageFetch,
    });
    expect(emptyRun.decision.shouldWrite).toBe(true);
    expect(emptyRun.decision.reason).toBe("saved_fallback_snapshot");

    const invalidPath = path.join(tmpDir, "corrupt.json");
    await writeFile(invalidPath, "{ not valid json", "utf8");

    const invalidRun = await runImportCli({
      args: {
        offline: false,
        allowFallback: true,
        fetchEndpoints: false,
        endpointsLimit: 0,
        outPath: invalidPath,
      },
      fetchFn: outageFetch,
    });
    expect(invalidRun.decision.shouldWrite).toBe(true);
    expect(invalidRun.decision.reason).toBe("saved_fallback_snapshot");

    const repaired = CatalogSnapshotSchema.parse(
      JSON.parse(await readFile(invalidPath, "utf8"))
    );
    expect(repaired.offerings.length).toBeGreaterThan(10);
  });
});
