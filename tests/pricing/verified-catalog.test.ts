import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findDuplicateJsonKeys,
  VerifiedCatalogEntrySchema,
  VerifiedCatalogFileSchema,
} from "@/lib/pricing/verified-schema";

const BASE_VALID_ENTRY = {
  id: "openai::test",
  creator: "openai",
  hostProvider: "openai",
  modelId: "test-model",
  tierSlot: "mid_tier" as const,
  isOpenWeight: false,
  inputUsdPer1m: 1,
  outputUsdPer1m: 2,
  cachedInputUsdPer1m: { status: "offered" as const, value: 0.1 },
  cacheWriteUsdPer1m: { status: "unknown" as const, value: null },
  cacheStorageUsdPer1mPerHour: { status: "not_offered" as const, value: null },
  cacheTtl: null,
  batchInputUsdPer1m: { status: "not_offered" as const, value: null },
  batchOutputUsdPer1m: { status: "not_offered" as const, value: null },
  batchCachedInputUsdPer1m: { status: "not_offered" as const, value: null },
  cacheBatchStacking: "non_stacking" as const,
  shortContextMaxInputTokens: null,
  contextWindow: { status: "offered" as const, value: 128000 },
  maxOutputTokens: { status: "offered" as const, value: 16384 },
  toolCalling: "supported" as const,
  structuredOutput: "unknown" as const,
  verificationStatus: "verified" as const,
  sourceUrl: "https://developers.openai.com/api/docs/pricing",
  checkedAt: "2026-12-17",
  validUntil: null,
  validUntilAppliesTo: [],
  notes: "Test",
};

describe("verified pricing catalog tri-state schema, long-context, and expiry", () => {
  it("validates data/pricing/verified-catalog.json against VerifiedCatalogFileSchema v2.0", async () => {
    const filePath = path.join(
      process.cwd(),
      "data",
      "pricing",
      "verified-catalog.json"
    );
    const raw = await readFile(filePath, "utf8");
    expect(findDuplicateJsonKeys(raw)).toEqual([]);
    const parsed = VerifiedCatalogFileSchema.parse(JSON.parse(raw));

    expect(parsed.models.length).toBeGreaterThanOrEqual(18);
    expect(new Set(parsed.models.map((m) => m.id)).size).toBe(
      parsed.models.length
    );
    for (const model of parsed.models) {
      expect(model.sourceUrl).toMatch(/^https:\/\//);
      expect(model.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    const byId = new Map(parsed.models.map((m) => [m.id, m]));
    // Gemini 4 cacheWrite is offered at 1.0x input until 2027-01-12 with per-field expiry
    expect(byId.get("google::gemini-4-carbon")?.cacheWriteUsdPer1m).toEqual({
      status: "offered",
      value: 4.0,
    });
    expect(byId.get("google::gemini-4-carbon")?.validUntilAppliesTo).toEqual([
      "cacheWriteUsdPer1m",
    ]);
    expect(byId.get("google::gemini-4-hydrogen")?.cacheWriteUsdPer1m).toEqual({
      status: "offered",
      value: 1.5,
    });
    // Gemini 3.5 Flash Lite explicit hourly storage fee is recorded
    expect(
      byId.get("google::gemini-3.5-flash-lite")?.cacheStorageUsdPer1mPerHour
    ).toEqual({
      status: "offered",
      value: 1.0,
    });

    // Explicit official absence -> not_offered
    expect(byId.get("deepseek::deepseek-flash")?.batchInputUsdPer1m).toEqual({
      status: "not_offered",
      value: null,
    });
    expect(byId.get("mistral::mistral-small-4")?.cachedInputUsdPer1m).toEqual({
      status: "not_offered",
      value: null,
    });
    // Unconfirmed capability -> unknown
    expect(byId.get("groq::openai/gpt-oss-120b")?.toolCalling).toBe("unknown");
  });

  it("fails on duplicate JSON keys and duplicate model IDs", () => {
    const duplicateKeyJson = JSON.stringify({
      schemaVersion: "2.0",
      models: [],
    }).replace('"models"', '"schemaVersion":"2.0","models"');
    expect(findDuplicateJsonKeys(duplicateKeyJson)).toContain("schemaVersion");

    const nestedDupJson = '{"models":[{"id":"a","nested":{"status":"offered","status":"unknown"}}]}';
    expect(findDuplicateJsonKeys(nestedDupJson)).toEqual([
      "models[0].nested.status",
    ]);

    expect(() =>
      VerifiedCatalogFileSchema.parse({
        schemaVersion: "2.0",
        generatedAt: "2026-12-17T00:00:00.000Z",
        models: [BASE_VALID_ENTRY, BASE_VALID_ENTRY],
      })
    ).toThrow(/Duplicate catalog model id/);

    // validUntil requires non-empty validUntilAppliesTo
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        validUntil: "2027-01-12",
        validUntilAppliesTo: [],
      })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        validUntil: null,
        validUntilAppliesTo: ["cacheWriteUsdPer1m"],
      })
    ).toThrow();
  });

  it("enforces tri-state invariants and rejects missing sourceUrl or checkedAt", () => {
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...BASE_VALID_ENTRY, sourceUrl: "" })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...BASE_VALID_ENTRY, checkedAt: "" })
    ).toThrow();

    // 'offered' requires non-null value
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        cachedInputUsdPer1m: { status: "offered", value: null },
      })
    ).toThrow();

    // 'not_offered' / 'unknown' require null value
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        batchInputUsdPer1m: { status: "not_offered", value: 0.5 },
      })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        contextWindow: { status: "unknown", value: 128000 },
      })
    ).toThrow();
  });

  it("validates shortContextMaxInputTokens and rejects non-positive or non-integer thresholds", () => {
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        shortContextMaxInputTokens: 272000,
      })
    ).not.toThrow();

    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        shortContextMaxInputTokens: 0,
      })
    ).toThrow();

    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        shortContextMaxInputTokens: 100.5,
      })
    ).toThrow();
  });

  it("records explicit shortContextMaxInputTokens on tiered models and null on flat-rate models", async () => {
    const filePath = path.join(
      process.cwd(),
      "data",
      "pricing",
      "verified-catalog.json"
    );
    const parsed = VerifiedCatalogFileSchema.parse(
      JSON.parse(await readFile(filePath, "utf8"))
    );

    const byId = new Map(parsed.models.map((m) => [m.id, m]));
    expect(byId.get("openai::gpt-6.3-astra")?.shortContextMaxInputTokens).toBe(
      272000
    );
    expect(
      byId.get("anthropic::claude-haiku-5-5")?.shortContextMaxInputTokens
    ).toBe(100000);
    expect(
      byId.get("anthropic::claude-opus-5-5")?.shortContextMaxInputTokens
    ).toBeNull();
  });

  it("reports any catalog entry whose validUntil is within 30 days of checkedAt in docs/PRICING_GAPS.md", async () => {
    const catalogPath = path.join(
      process.cwd(),
      "data",
      "pricing",
      "verified-catalog.json"
    );
    const gapsPath = path.join(process.cwd(), "docs", "PRICING_GAPS.md");

    const parsed = VerifiedCatalogFileSchema.parse(
      JSON.parse(await readFile(catalogPath, "utf8"))
    );
    const gapsMarkdown = await readFile(gapsPath, "utf8");

    const msPerDay = 86_400_000;
    const expiringSoon = parsed.models.filter((model) => {
      if (!model.validUntil) return false;
      const checkedMs = Date.parse(`${model.checkedAt}T00:00:00.000Z`);
      const validUntilMs = Date.parse(`${model.validUntil}T00:00:00.000Z`);
      const diffDays = (validUntilMs - checkedMs) / msPerDay;
      return diffDays <= 30;
    });

    expect(expiringSoon.map((m) => m.id)).toEqual([
      "google::gemini-4-carbon",
      "google::gemini-4-hydrogen",
    ]);

    for (const model of expiringSoon) {
      expect(gapsMarkdown).toContain(model.id);
      expect(gapsMarkdown).toContain(model.validUntil!);
    }
  });
});
