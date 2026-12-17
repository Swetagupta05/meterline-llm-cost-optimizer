import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  VerifiedCatalogEntrySchema,
  VerifiedCatalogFileSchema,
} from "@/lib/pricing/verified-schema";

describe("verified pricing catalog provenance", () => {
  it("validates data/pricing/verified-catalog.json against VerifiedCatalogFileSchema", async () => {
    const filePath = path.join(
      process.cwd(),
      "data",
      "pricing",
      "verified-catalog.json"
    );
    const raw = await readFile(filePath, "utf8");
    const parsed = VerifiedCatalogFileSchema.parse(JSON.parse(raw));

    expect(parsed.models.length).toBeGreaterThanOrEqual(18);
    for (const model of parsed.models) {
      expect(model.sourceUrl).toMatch(/^https:\/\//);
      expect(model.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("rejects any catalog entry missing sourceUrl or checkedAt", () => {
    const base = {
      id: "openai::test",
      creator: "openai",
      hostProvider: "openai",
      modelId: "test-model",
      tierSlot: "mid_tier",
      isOpenWeight: false,
      inputUsdPer1m: 1,
      outputUsdPer1m: 2,
      cachedInputUsdPer1m: null,
      cacheWriteUsdPer1m: null,
      cacheTtl: null,
      batchInputUsdPer1m: null,
      batchOutputUsdPer1m: null,
      batchCachedInputUsdPer1m: null,
      cacheBatchStacking: "stacking_unverified",
      contextWindow: 128000,
      maxOutputTokens: 16384,
      toolCalling: "true",
      structuredOutput: "true",
      verificationStatus: "verified",
      sourceUrl: "https://developers.openai.com/api/docs/pricing",
      checkedAt: "2026-12-17",
      notes: "Test",
    };

    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...base, sourceUrl: "" })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...base, sourceUrl: undefined })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...base, checkedAt: "" })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...base, checkedAt: undefined })
    ).toThrow();
  });
});
