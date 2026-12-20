import { describe, expect, it } from "vitest";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  CsvImportError,
  MAX_USAGE_CSV_BYTES,
  parseUsageCsvToWorkloads,
  SAMPLE_USAGE_CSV,
} from "@/lib/workloads/csv-import";

describe("OpenAI / Anthropic / Generic CSV Usage Import", () => {
  it("parses the built-in SAMPLE_USAGE_CSV into verified catalog workloads cleanly", async () => {
    const catalog = await loadVerifiedCatalog();
    const res = parseUsageCsvToWorkloads(SAMPLE_USAGE_CSV, catalog.models);

    expect(res.detectedFormat).toBe("generic_usage");
    expect(res.workloads).toHaveLength(2);
    expect(res.unmatchedModels).toEqual([]);
    expect(res.workloads[0]?.offeringId).toBe("openai::gpt-6.3-astra");
    expect(res.workloads[1]?.offeringId).toBe("anthropic::claude-opus-5-5");
  });

  it("parses and aggregates OpenAI Console CSV exports accurately without inventing unknown models", async () => {
    const catalog = await loadVerifiedCatalog();
    const csv = [
      "model,n_requests,n_context_tokens_total,n_generated_tokens_total,n_cached_context_tokens_total",
      "gpt-6.2-sol,100000,200000000,50000000,100000000",
      "gpt-6.2-sol-20261101,50000,100000000,25000000,50000000",
      "legacy-custom-internal-v1,10000,5000000,1000000,0",
    ].join("\n");

    const res = parseUsageCsvToWorkloads(csv, catalog.models);
    expect(res.detectedFormat).toBe("openai_console");
    expect(res.workloads).toHaveLength(3);

    const exact = res.workloads.find((w) => w.offeringId === "openai::gpt-6.2-sol");
    expect(exact?.requestsPerMonth).toBe(100_000);
    expect(exact?.avgInputTokens).toBe(2_000);
    expect(exact?.avgOutputTokens).toBe(500);
    expect(exact?.existingCacheHitPct).toBe(50);
    expect(exact?.repeatedPrefixPct).toBe(50);

    // Unknown legacy model is NOT silently remapped
    const unknownIdx = res.workloads.findIndex((w) => w.offeringId === "");
    expect(unknownIdx).toBeGreaterThanOrEqual(0);
    expect(res.unmatchedModels).toContain("legacy-custom-internal-v1");
    expect(res.fieldSources[unknownIdx]?.offeringId).toBe("unknown");
  });

  it("parses Anthropic Console CSV exports including cached read and write token buckets", async () => {
    const catalog = await loadVerifiedCatalog();
    const csv = [
      "model,requests,input_tokens,output_tokens,cache_read_input_tokens,cache_creation_input_tokens",
      "claude-sonnet-5-5,40000,20000000,8000000,50000000,10000000",
      "claude-sonnet-5-5,10000,5000000,2000000,12500000,2500000",
    ].join("\n");

    const res = parseUsageCsvToWorkloads(csv, catalog.models);
    expect(res.detectedFormat).toBe("anthropic_console");
    expect(res.workloads).toHaveLength(1);
    const w = res.workloads[0]!;
    expect(w.offeringId).toBe("anthropic::claude-sonnet-5-5");
    expect(w.requestsPerMonth).toBe(50_000);
    // Total input = (20M + 5M uncached) + (50M + 12.5M read) + (10M + 2.5M write) = 100M / 50k = 2000 avg
    expect(w.avgInputTokens).toBe(2_000);
    expect(w.avgOutputTokens).toBe(200);
    // Existing cache hit = 62.5M / 100M = 62.5%
    expect(w.existingCacheHitPct).toBe(62.5);
  });

  it("caps aggregated groups at 5 workloads and rejects oversized or malformed CSVs", async () => {
    const catalog = await loadVerifiedCatalog();
    const rows = ["provider,model,requests_per_month,avg_input_tokens,avg_output_tokens"];
    for (let i = 0; i < 7; i += 1) {
      rows.push(`custom,custom-model-${i},${(i + 1) * 1000},1000,200`);
    }
    const capped = parseUsageCsvToWorkloads(rows.join("\n"), catalog.models);
    expect(capped.workloads).toHaveLength(5);
    expect(capped.truncatedGroupCount).toBe(2);

    const huge = "model,input_tokens,output_tokens\n" + "a,1,1\n".repeat(45_000);
    expect(new TextEncoder().encode(huge).byteLength).toBeGreaterThan(
      MAX_USAGE_CSV_BYTES
    );
    expect(() => parseUsageCsvToWorkloads(huge, catalog.models)).toThrow(
      CsvImportError
    );
    expect(() =>
      parseUsageCsvToWorkloads("foo,bar\n1,2", catalog.models)
    ).toThrow(CsvImportError);
  });

  it("skips rows with negative or invalid numeric request cells instead of coercing to 1", async () => {
    const catalog = await loadVerifiedCatalog();
    const csv = [
      "model,n_requests,n_context_tokens_total,n_generated_tokens_total",
      "gpt-6.2-sol,-50,100000,20000",
      "gpt-6.2-sol,bad,100000,20000",
      "gpt-6.2-sol,5000,10000000,2500000",
    ].join("\n");

    const res = parseUsageCsvToWorkloads(csv, catalog.models);
    expect(res.workloads).toHaveLength(1);
    expect(res.workloads[0]?.requestsPerMonth).toBe(5000);
    expect(res.summaryNotes.join(" ")).toMatch(/Skipped 2/);
  });
});
