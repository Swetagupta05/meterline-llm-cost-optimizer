import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_OFFLINE_FIXTURE_PATH,
  importOpenRouterCatalog,
  normalizeOpenRouterRecord,
  OpenRouterRawModelSchema,
  selectActiveVerifiedSnapshot,
  stageCatalogRecords,
  type CatalogSnapshot,
} from "@/lib/catalog";

function makeMockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("staging, deduplication, and OpenRouter importer", () => {
  it("detects duplicates, price changes, suspicious swings, and preserves verified snapshots", () => {
    const raw = OpenRouterRawModelSchema.parse({
      id: "openai/gpt-5",
      name: "OpenAI: GPT-5",
      pricing: { prompt: "0.000002", completion: "0.000008" },
    });

    const first = normalizeOpenRouterRecord({
      rawModel: raw,
      retrievedAt: "2026-12-17T10:00:00.000Z",
    });

    const verifiedSnapshot: CatalogSnapshot = {
      version: "verified-v1",
      status: "verified",
      sourceName: "Official",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      checkedAt: "2026-12-17T10:00:00.000Z",
      canonicalModels: [first.canonicalModel],
      offerings: [first.offering],
      pricingRules: [
        { ...first.pricingRule, verificationStatus: "verified_official" },
      ],
    };

    // Duplicate + suspicious 75% drop + paid->zero simulation
    const changedRaw = OpenRouterRawModelSchema.parse({
      id: "openai/gpt-5",
      name: "OpenAI: GPT-5",
      pricing: { prompt: "0", completion: "0.000002" },
    });
    const dup1 = normalizeOpenRouterRecord({
      rawModel: changedRaw,
      retrievedAt: "2026-12-17T12:00:00.000Z",
    });
    const dup2 = normalizeOpenRouterRecord({
      rawModel: changedRaw,
      retrievedAt: "2026-12-17T12:00:00.000Z",
    });

    const staged = stageCatalogRecords({
      canonicalModels: [dup1.canonicalModel, dup2.canonicalModel],
      offerings: [dup1.offering, dup2.offering],
      pricingRules: [dup1.pricingRule, dup2.pricingRule],
      previousSnapshot: verifiedSnapshot,
      version: "staging-v2",
      sourceName: "OpenRouter",
      sourceUrl: "https://openrouter.ai/api/v1/models",
      checkedAt: "2026-12-17T12:00:00.000Z",
    });

    expect(staged.diff.duplicateCanonicalModelIds).toEqual(["openai/gpt-5"]);
    expect(staged.diff.duplicateOfferingIds).toEqual([
      "openrouter::router::openai/gpt-5",
    ]);
    expect(staged.snapshot.offerings).toHaveLength(1);
    expect(staged.diff.priceChanges.some((c) => c.reasons.includes("paid_to_zero"))).toBe(true);
    expect(
      staged.diff.priceChanges.some((c) =>
        c.reasons.includes("large_price_swing_gte_50pct")
      )
    ).toBe(true);
    expect(staged.diff.suspiciousOfferingIds).toContain(
      "openrouter::router::openai/gpt-5"
    );

    const active = selectActiveVerifiedSnapshot({
      lastVerifiedSnapshot: verifiedSnapshot,
      candidateSnapshot: staged.snapshot,
    });
    expect(active.preservedLastVerified).toBe(true);
    expect(active.activeSnapshot?.version).toBe("verified-v1");
  });

  it("is idempotent across repeated imports of the offline fixture and covers all 6 families", async () => {
    const first = await importOpenRouterCatalog({
      mode: "offline",
      fixturePath: DEFAULT_OFFLINE_FIXTURE_PATH,
    });

    expect(first.modeUsed).toBe("offline_fixture");
    expect(first.coverage.missingFamilies).toEqual([]);
    expect(first.coverage.hostedOpenWeightOfferings).toBeGreaterThan(0);
    expect(first.coverage.hostedProviders.length).toBeGreaterThan(0);
    expect(
      first.snapshot.pricingRules.some(
        (r) => r.verificationStatus === "verified_official"
      )
    ).toBe(false);

    const second = await importOpenRouterCatalog({
      mode: "offline",
      fixturePath: DEFAULT_OFFLINE_FIXTURE_PATH,
      previousSnapshot: first.snapshot,
    });

    expect(second.diff.isIdempotentNoOp).toBe(true);
    expect(second.diff.addedCanonicalModelIds).toEqual([]);
    expect(second.diff.addedOfferingIds).toEqual([]);
    expect(second.diff.missingOfferingIds).toEqual([]);
    expect(second.diff.priceChanges).toEqual([]);
    expect(second.diff.duplicateOfferingIds).toEqual([]);
  });

  it("falls back to offline fixture on API outage, 429 rate-limit, or malformed response", async () => {
    const outageFetch: typeof fetch = async () => {
      throw new Error("Simulated network disconnect");
    };
    const outageResult = await importOpenRouterCatalog({
      mode: "live",
      allowOfflineFallback: true,
      fetchFn: outageFetch,
    });
    expect(outageResult.modeUsed).toBe("offline_fallback");
    expect(outageResult.liveError).toContain("Simulated network disconnect");
    expect(outageResult.snapshot.offerings.length).toBeGreaterThan(0);

    const rateLimitFetch: typeof fetch = async () =>
      makeMockJsonResponse({ error: "rate limit" }, 429);
    const rateLimitResult = await importOpenRouterCatalog({
      mode: "live",
      allowOfflineFallback: true,
      fetchFn: rateLimitFetch,
    });
    expect(rateLimitResult.modeUsed).toBe("offline_fallback");
    expect(rateLimitResult.liveError).toContain("HTTP 429");

    await expect(
      importOpenRouterCatalog({
        mode: "live",
        allowOfflineFallback: false,
        fetchFn: rateLimitFetch,
      })
    ).rejects.toThrow(/429/);
  });

  it("quarantines invalid records while keeping valid models and fetched endpoints in mocked live mode", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://openrouter.ai/api/v1/models") {
        return makeMockJsonResponse({
          data: [
            {
              id: "meta-llama/llama-3.3-70b-instruct",
              is_open_weight: true,
              name: "Meta Llama 3.3 70B",
              pricing: { prompt: "0.0000001", completion: "0.0000003" },
              links: {
                details:
                  "/api/v1/models/meta-llama/llama-3.3-70b-instruct/endpoints",
              },
            },
            {
              // Malformed: empty id
              id: "",
              pricing: { prompt: "0.000001" },
            },
          ],
        });
      }

      if (url.endsWith("/endpoints")) {
        return makeMockJsonResponse({
          data: {
            endpoints: [
              {
                name: "Groq | meta-llama/llama-3.3-70b-instruct",
                provider_name: "Groq",
                tag: "groq",
                quantization: "unknown",
                pricing: { prompt: "0.00000059", completion: "0.00000079" },
              },
              {
                // Malformed endpoint: missing provider_name
                name: "Broken",
                provider_name: "",
              },
            ],
          },
        });
      }

      return makeMockJsonResponse({}, 404);
    };

    const result = await importOpenRouterCatalog({
      mode: "live",
      allowOfflineFallback: false,
      fetchFn: mockFetch,
    });

    expect(result.modeUsed).toBe("live");
    expect(result.validRawModels).toBe(1);
    expect(result.invalidRawModels).toBe(1);
    expect(result.validEndpoints).toBe(1);
    expect(result.invalidEndpoints).toBe(1);
    expect(result.snapshot.offerings).toHaveLength(2);
    expect(result.coverage.hostedProviders).toEqual(["groq"]);
  });

  it("throws a clear error on malformed offline fixture files", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "meterline-fixture-"));
    const badPath = path.join(tmpDir, "bad-fixture.json");
    try {
      await writeFile(badPath, "{ invalid json", "utf8");
      await expect(
        importOpenRouterCatalog({ mode: "offline", fixturePath: badPath })
      ).rejects.toThrow(/Malformed JSON/);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
