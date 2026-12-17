import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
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
  cachedInputUsdPer1m: null,
  cacheWriteUsdPer1m: null,
  cacheTtl: null,
  batchInputUsdPer1m: null,
  batchOutputUsdPer1m: null,
  batchCachedInputUsdPer1m: null,
  cacheBatchStacking: "stacking_unverified" as const,
  shortContextMaxInputTokens: null,
  contextWindow: 128000,
  maxOutputTokens: 16384,
  toolCalling: "true" as const,
  structuredOutput: "true" as const,
  verificationStatus: "verified" as const,
  sourceUrl: "https://developers.openai.com/api/docs/pricing",
  checkedAt: "2026-12-17",
  validUntil: null,
  notes: "Test",
};

describe("verified pricing catalog provenance, long-context, and expiry", () => {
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
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...BASE_VALID_ENTRY, sourceUrl: "" })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        sourceUrl: undefined,
      })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({ ...BASE_VALID_ENTRY, checkedAt: "" })
    ).toThrow();
    expect(() =>
      VerifiedCatalogEntrySchema.parse({
        ...BASE_VALID_ENTRY,
        checkedAt: undefined,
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
        shortContextMaxInputTokens: -100,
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
    expect(byId.get("openai::gpt-6.2-sol")?.shortContextMaxInputTokens).toBe(
      272000
    );
    expect(byId.get("openai::gpt-6-luna")?.shortContextMaxInputTokens).toBe(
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
