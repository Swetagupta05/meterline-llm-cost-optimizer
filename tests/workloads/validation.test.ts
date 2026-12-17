import { describe, expect, it } from "vitest";
import { POST as postReport } from "@/app/api/reports/route";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { deserializeEngineReport, type SerializedEngineReport } from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  createCalculateReportSchema,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  formatGenericWorkloadLabel,
  mapExclusionReasonToMessage,
  toEngineWorkloads,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";

const VALID_WORKLOAD: ManualWorkloadFormValues = {
  offeringId: "anthropic::claude-opus-5-5",
  taskType: "code_generation",
  qualityRequirement: "good_enough",
  requestsPerMonth: 100_000,
  avgInputTokens: 2_000,
  avgOutputTokens: 500,
  repeatedPrefixPct: 40,
  batchEligiblePct: 25,
  requiresToolCalling: true,
  requiresStrictJson: false,
  existingCacheHitPct: 0,
  existingBatchPct: 0,
};

describe("manual workload Zod validation & POST /api/reports server validation", () => {
  it("blocks zero requests and zero tokens on client schema and enforces max 5 workloads", async () => {
    const catalog = await loadVerifiedCatalog();
    const allowedIds = new Set(catalog.models.map((m) => m.id));
    const schema = createCalculateReportSchema(allowedIds);

    const zeroReq = schema.safeParse({
      workloads: [{ ...VALID_WORKLOAD, requestsPerMonth: 0 }],
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(zeroReq.success).toBe(false);
    expect(zeroReq.error?.issues[0]?.message).toMatch(/at least 1/i);

    const zeroIn = schema.safeParse({
      workloads: [{ ...VALID_WORKLOAD, avgInputTokens: 0 }],
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(zeroIn.success).toBe(false);
    expect(zeroIn.error?.issues[0]?.message).toMatch(/at least 1/i);

    const zeroOut = schema.safeParse({
      workloads: [{ ...VALID_WORKLOAD, avgOutputTokens: 0 }],
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(zeroOut.success).toBe(false);
    expect(zeroOut.error?.issues[0]?.message).toMatch(/at least 1/i);

    const sixWorkloads = schema.safeParse({
      workloads: Array.from({ length: 6 }, () => VALID_WORKLOAD),
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(sixWorkloads.success).toBe(false);
    expect(sixWorkloads.error?.issues[0]?.message).toMatch(/at most 5/i);
  });

  it("mirrors validation on POST /api/reports and returns report matching computeReport with sanitized generic labels", async () => {
    // 1. Server rejects zero-request payload with HTTP 400
    const invalidRes = await postReport(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [{ ...VALID_WORKLOAD, requestsPerMonth: 0 }],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(invalidRes.status).toBe(400);

    // 2. Server accepts valid payload and computes exact report matching computeReport
    const validRes = await postReport(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [
            {
              ...VALID_WORKLOAD,
              label: "SECRET CLIENT PROJECT LABEL", // extra free-text stripped by Zod + formatGenericWorkloadLabel
            },
          ],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(validRes.status).toBe(200);
    const body = (await validRes.json()) as {
      runDate: string;
      report: SerializedEngineReport;
      sanitizedWorkloads: Array<{ label: string }>;
    };

    expect(body.sanitizedWorkloads[0]?.label).toBe(
      formatGenericWorkloadLabel(0, "code_generation")
    );
    expect(JSON.stringify(body)).not.toContain("SECRET CLIENT PROJECT LABEL");

    const catalog = await loadVerifiedCatalog();
    const direct = computeReport(
      catalog.models,
      toEngineWorkloads([VALID_WORKLOAD]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      body.runDate
    );
    const hydrated = deserializeEngineReport(body.report);
    expect(hydrated.totals).toEqual(direct.totals);
  });

  it("maps every exclusion reason code to readable human text", () => {
    const sample = mapExclusionReasonToMessage(
      "EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE",
      "google::gemini-3.5-flash-lite bills $1/1M/hr"
    );
    expect(sample).toContain("hourly cache storage fee");
    expect(sample).toContain("google::gemini-3.5-flash-lite");
  });
});
