import { describe, expect, it } from "vitest";
import { computeReport } from "@/lib/engine";
import {
  buildMigrationPlans,
  exportMigrationPlansCsv,
  exportMigrationPlansMarkdown,
} from "@/lib/migration/guidance";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { buildAlternativeDisplayDetails } from "@/lib/workloads/alternatives";
import {
  buildEngineAssumptions,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  toEngineWorkloads,
} from "@/lib/workloads/validation";

describe("Deterministic alternatives trade-off & Stage 08 migration/eval guidance", () => {
  it("builds explicit price, quality-tier, delta, and honest trade-off metadata per alternative", async () => {
    const catalog = await loadVerifiedCatalog();
    const report = computeReport(
      catalog.models,
      toEngineWorkloads([
        {
          offeringId: "anthropic::claude-opus-5-5",
          taskType: "classification_extraction",
          qualityRequirement: "cheapest_that_works",
          requestsPerMonth: 200_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 50,
          batchEligiblePct: 40,
          requiresToolCalling: true,
          requiresStrictJson: true,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
        },
      ]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-20"
    );

    const w = report.workloads[0]!;
    expect(w.qualifiedAlternatives.length).toBeGreaterThanOrEqual(3);
    const catalogById = new Map(catalog.models.map((m) => [m.id, m]));
    const details = buildAlternativeDisplayDetails({
      alternative: w.qualifiedAlternatives[0]!,
      currentModelId: w.currentModelId,
      recommendedPrimaryModelId: w.recommendedPrimaryModelId,
      currentMonthlyMicroUsd: w.currentMonthlyMicroUsd,
      catalogEntry: catalogById.get(w.qualifiedAlternatives[0]!.modelId),
    });

    expect(details.tierLabel.length).toBeGreaterThan(5);
    expect(details.deltaLabel).toMatch(/lower vs current|Same list cost/i);
    expect(details.tradeOffSummary).toContain("Cache + batch stacking verified");
    expect(details.sourceUrl).toMatch(/^https:\/\//);
  });

  it("generates sanitized deterministic migration checks and exportable CSV/Markdown eval templates", async () => {
    const catalog = await loadVerifiedCatalog();
    const report = computeReport(
      catalog.models,
      toEngineWorkloads([
        {
          offeringId: "openai::gpt-6.3-astra",
          taskType: "agentic_multi_step",
          qualityRequirement: "good_enough",
          requestsPerMonth: 150_000,
          avgInputTokens: 3_000,
          avgOutputTokens: 400,
          repeatedPrefixPct: 60,
          batchEligiblePct: 30,
          requiresToolCalling: true,
          requiresStrictJson: true,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
        },
      ]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-20"
    );

    const plans = buildMigrationPlans(report.workloads);
    expect(plans).toHaveLength(1);
    const plan = plans[0]!;
    expect(plan.checks).toHaveLength(5);
    expect(plan.evalSteps).toHaveLength(3);
    expect(plan.evalRows).toHaveLength(2);

    const csv = exportMigrationPlansCsv(plans);
    expect(csv).toContain("case_id,workload,task_type,current_model,target_model");
    expect(csv).toContain("agentic_multi_step");
    expect(csv).toContain("Workload 1");

    const md = exportMigrationPlansMarkdown(plans);
    expect(md).toContain("Meterline Deterministic Migration & Evaluation Checklist");
    expect(md).toContain("Transition Checks");
    expect(md).toContain("https://");

    const formulaCsv = exportMigrationPlansCsv([
      {
        ...plan,
        evalRows: [
          {
            ...plan.evalRows[0]!,
            workloadLabel: "=CMD('calc')",
            inputSample: "+SUM(A1:A2)",
          },
        ],
      },
    ]);
    expect(formulaCsv).toContain("\"'=CMD('calc')\"");
    expect(formulaCsv).toContain("\"'+SUM(A1:A2)\"");
  });
});
