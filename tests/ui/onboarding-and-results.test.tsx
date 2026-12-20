// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssumptionsPanel } from "@/components/meterline/AssumptionsPanel";
import { MeterlineWorkspace } from "@/components/meterline/MeterlineWorkspace";
import { ResultsDashboard } from "@/components/meterline/ResultsDashboard";
import { computeReport } from "@/lib/engine";
import {
  VerifiedCatalogFileSchema,
  type VerifiedCatalogEntry,
} from "@/lib/pricing/verified-schema";
import {
  buildEngineAssumptions,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  DRAFT_STORAGE_KEY,
  formatGenericWorkloadLabel,
  toEngineWorkloads,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";

function loadTestCatalog(): VerifiedCatalogEntry[] {
  const filePath = path.join(
    process.cwd(),
    "data",
    "pricing",
    "verified-catalog.json"
  );
  const raw = readFileSync(filePath, "utf8");
  return VerifiedCatalogFileSchema.parse(JSON.parse(raw)).models;
}

const CATALOG = loadTestCatalog();

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Manual onboarding form validation & max workloads", () => {
  it("blocks zero requests and zero input tokens in the UI with field-tied errors and enforces max 5 workloads", async () => {
    render(
      <MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-17" />
    );

    // Try exceeding max 5 workloads
    const addButton = screen.getByRole("button", { name: /\+ Add Workload/i });
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(addButton);
    }
    expect(screen.getByText(/Your LLM Workloads \(5 \/ 5\)/i)).toBeTruthy();

    fireEvent.click(addButton);
    expect(
      screen.getByText(/Maximum of 5 workloads reached/i)
    ).toBeTruthy();
    expect(screen.getByText(/Your LLM Workloads \(5 \/ 5\)/i)).toBeTruthy();

    // Remove back to 1 workload and set requests=0 and avgInputTokens=0
    for (let i = 5; i >= 2; i -= 1) {
      fireEvent.click(
        screen.getByRole("button", { name: `Remove Workload ${i}` })
      );
    }

    const reqInput = screen.getByLabelText(/Requests \/ Month/i) as HTMLInputElement;
    const inTokInput = screen.getByLabelText(/Avg Input Tokens/i) as HTMLInputElement;

    fireEvent.change(reqInput, { target: { value: "0" } });
    fireEvent.change(inTokInput, { target: { value: "0" } });

    fireEvent.click(
      screen.getByRole("button", { name: /Calculate Savings/i })
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    expect(reqInput.getAttribute("aria-invalid")).toBe("true");
    expect(inTokInput.getAttribute("aria-invalid")).toBe("true");
    const reqErrId = reqInput.getAttribute("aria-describedby")!;
    const inErrId = inTokInput.getAttribute("aria-describedby")!;
    expect(document.getElementById(reqErrId)?.textContent).toMatch(
      /at least 1/i
    );
    expect(document.getElementById(inErrId)?.textContent).toMatch(
      /at least 1/i
    );
    expect(screen.queryByText(/Cost Optimization Report/i)).toBeNull();
  });

  it("blocks batchEligiblePct < existingBatchPct without silent correction and lets user accept raising it", async () => {
    render(<MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-18" />);

    const reqInput = document.getElementById("w-0-requests") as HTMLInputElement;
    const inInput = document.getElementById("w-0-avgInputTokens") as HTMLInputElement;
    const outInput = document.getElementById("w-0-avgOutputTokens") as HTMLInputElement;
    const batchInput = document.getElementById("w-0-batchEligiblePct") as HTMLInputElement;
    const existBatchInput = document.getElementById("w-0-existingBatchPct") as HTMLInputElement;

    fireEvent.change(reqInput, { target: { value: "50000" } });
    fireEvent.change(inInput, { target: { value: "1000" } });
    fireEvent.change(outInput, { target: { value: "300" } });
    fireEvent.change(existBatchInput, { target: { value: "60" } });
    fireEvent.change(batchInput, { target: { value: "20" } });

    // No silent correction before user action
    expect(batchInput.value).toBe("20");

    fireEvent.click(screen.getByRole("button", { name: /Calculate Savings/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(
        /cannot be lower than existing batch usage/i
      );
    });
    expect(screen.queryByText("Cost Optimization Report")).toBeNull();

    // User clicks explicit accept button to raise batchEligiblePct to 60%
    fireEvent.click(
      screen.getByRole("button", { name: /Raise batch-eligible share to 60%/i })
    );
    expect(batchInput.value).toBe("60");

    fireEvent.click(screen.getByRole("button", { name: /Calculate Savings/i }));
    await waitFor(() => {
      expect(screen.getByText("Cost Optimization Report")).toBeTruthy();
    });
  });
});

describe("AssumptionsPanel & ResultsDashboard rendering", () => {
  it("labels estimate vs Meterline assumption (fixed) read-only, displays checkedAt, and warns when pricingMayHaveChanged is true", () => {
    const expiredReport = computeReport(
      CATALOG,
      toEngineWorkloads([
        {
          offeringId: "anthropic::claude-opus-5-5",
          taskType: "rag_qa",
          qualityRequirement: "good_enough",
          requestsPerMonth: 100_000,
          avgInputTokens: 4_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 50,
          batchEligiblePct: 0,
          requiresToolCalling: true,
          requiresStrictJson: true,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
        },
      ]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2027-01-13"
    );

    render(
      <AssumptionsPanel
        assumptions={DEFAULT_EDITABLE_ASSUMPTIONS}
        errors={{}}
        oldestCheckedAt={expiredReport.oldestPricingCheckedAt}
        newestCheckedAt={expiredReport.newestPricingCheckedAt}
        pricingMayHaveChanged={expiredReport.pricingMayHaveChanged}
        expiredPricingModels={expiredReport.expiredPricingModels}
        runDate="2027-01-13"
        onChangeAssumption={() => {}}
        onResetDefaults={() => {}}
      />
    );

    expect(screen.getAllByText(/^estimate$/i).length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText(/Meterline assumption \(fixed\)/i)).toBeTruthy();
    expect(
      screen.getByText(
        /cache writes are charged on the full repeated prefix, so expansion savings are understated/i
      )
    ).toBeTruthy();

    const fixedInput = screen.getByLabelText(
      /Committed-Capacity Discount/i
    ) as HTMLInputElement;
    expect(fixedInput.readOnly).toBe(true);
    expect(fixedInput.value).toBe("20");

    expect(screen.getByText(/2026-12-17/)).toBeTruthy();
    expect(
      screen.getByText(/Pricing may have changed since last verification/i)
    ).toBeTruthy();
  });

  it("renders excluded models with human-readable reasons and labels downgrade as estimate based on model tier", () => {
    const report = computeReport(
      CATALOG,
      [
        {
          id: "workload_1",
          label: formatGenericWorkloadLabel(0, "agentic_multi_step"),
          taskType: "agentic_multi_step",
          requestsPerMonth: 100_000,
          avgInputTokens: 300_000, // triggers long_context_pricing_unverified on gpt-6-luna & haiku-5-5
          avgOutputTokens: 500,
          repeatedPrefixPct: 40, // triggers EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE on gemini-3.5-flash-lite
          batchEligiblePct: 0,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
          qualityRequirement: "cheapest_that_works",
          requiresToolCalling: true,
          requiresStrictJson: true,
          applyMeterline20Pct: true,
          currentModelId: "anthropic::claude-opus-5-5",
        },
      ],
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-17"
    );

    render(<ResultsDashboard report={report} catalog={CATALOG} />);

    expect(
      screen.getByText(/estimate based on model tier, not a quality benchmark\./i)
    ).toBeTruthy();
    expect(screen.getAllByText(/long_context_pricing_unverified/).length).toBeGreaterThanOrEqual(
      1
    );
    expect(
      screen.getAllByText(/short-context pricing tier threshold/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE/)
    ).toBeTruthy();
  });

  it("computes purely locally with network/DB unavailable, validates assumptions live with Zod, and requires public-share acknowledgment before saving", async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error("Database and network disabled");
    });
    vi.stubGlobal("fetch", fetchSpy);

    render(
      <MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-17" />
    );

    const taskSelect = screen.getByLabelText(/Task Type/i);
    const modelSelect = screen.getByLabelText(/Current Model Offering/i);
    const qualitySelect = screen.getByLabelText(/Quality Requirement/i);
    const reqInput = screen.getByLabelText(/Requests \/ Month/i);
    const inInput = screen.getByLabelText(/Avg Input Tokens/i);
    const outInput = screen.getByLabelText(/Avg Output Tokens/i);
    const prefixInput = screen.getByLabelText(/Repeated Prefix Share/i);
    const batchInput = screen.getByLabelText(/Batch-Eligible Share/i);

    const chosenWorkload: ManualWorkloadFormValues = {
      offeringId: "anthropic::claude-opus-5-5",
      taskType: "classification_extraction",
      qualityRequirement: "good_enough",
      requestsPerMonth: 100_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 500,
      repeatedPrefixPct: 50,
      batchEligiblePct: 40,
      requiresToolCalling: false,
      requiresStrictJson: false,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    };

    fireEvent.change(taskSelect, { target: { value: chosenWorkload.taskType } });
    fireEvent.change(modelSelect, {
      target: { value: chosenWorkload.offeringId },
    });
    fireEvent.change(qualitySelect, {
      target: { value: chosenWorkload.qualityRequirement },
    });
    fireEvent.change(reqInput, {
      target: { value: String(chosenWorkload.requestsPerMonth) },
    });
    fireEvent.change(inInput, {
      target: { value: String(chosenWorkload.avgInputTokens) },
    });
    fireEvent.change(outInput, {
      target: { value: String(chosenWorkload.avgOutputTokens) },
    });
    fireEvent.change(prefixInput, {
      target: { value: String(chosenWorkload.repeatedPrefixPct) },
    });
    fireEvent.change(batchInput, {
      target: { value: String(chosenWorkload.batchEligiblePct) },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Calculate Savings/i })
    );

    const expectedDefault = computeReport(
      CATALOG,
      toEngineWorkloads([chosenWorkload]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-17"
    );

    await waitFor(() => {
      expect(screen.getByTestId("kpi-current-monthly")).toBeTruthy();
    });
    // Zero network requests made for calculation!
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(screen.getByTestId("kpi-current-monthly").textContent).toContain(
      expectedDefault.totals.display.currentMonthlyUsd
    );
    expect(screen.getByTestId("kpi-final-monthly").textContent).toContain(
      expectedDefault.totals.display.finalMonthlyUsd
    );
    expect(screen.getByTestId("kpi-savings-monthly").textContent).toContain(
      expectedDefault.totals.display.monthlySavingsUsd
    );
    expect(screen.getByTestId("kpi-savings-annual").textContent).toContain(
      expectedDefault.totals.display.annualSavingsUsd
    );

    // Client Zod assumption check rejects cacheReadHitPct (90) + cacheWritePct (25) > 100
    const cacheWriteInput = screen.getByLabelText(/Cache Write Share/i);
    fireEvent.change(cacheWriteInput, { target: { value: "25" } });
    expect(
      screen.getAllByText(/cannot exceed 100%/i).length
    ).toBeGreaterThanOrEqual(1);

    // Fix cacheWritePct back to 10, then edit routingEasySharePct (40 -> 10) for live recompute
    fireEvent.change(cacheWriteInput, { target: { value: "10" } });
    const routingInput = screen.getByLabelText(/Routable Easy-Request Share/i);
    fireEvent.change(routingInput, { target: { value: "10" } });

    const expectedEdited = computeReport(
      CATALOG,
      toEngineWorkloads([chosenWorkload]),
      buildEngineAssumptions({
        ...DEFAULT_EDITABLE_ASSUMPTIONS,
        routingEasySharePct: 10,
      }),
      "2026-12-17"
    );

    expect(screen.getByTestId("kpi-final-monthly").textContent).toContain(
      expectedEdited.totals.display.finalMonthlyUsd
    );

    // Public share acknowledgment checkbox is required before saving snapshot
    fireEvent.click(
      screen.getByRole("button", { name: /Save Public Report Link/i })
    );
    expect(
      screen.getByText(/Please check the acknowledgment box/i)
    ).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Check acknowledgment box -> proceeds to POST /api/reports (mocked to return DB-down failure gracefully)
    fireEvent.click(
      screen.getByLabelText(/anyone with the \/report\/\[id\] link/i)
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Save Public Report Link/i })
    );
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("persists edited workload inputs across remount/reload in localStorage without overwriting", async () => {
    const firstRender = render(
      <MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-20" />
    );

    const reqInput = screen.getByLabelText(/Requests \/ Month/i) as HTMLInputElement;
    fireEvent.change(reqInput, { target: { value: "777000" } });

    await waitFor(() => {
      const saved = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      expect(saved).toContain("777000");
    });

    firstRender.unmount();

    render(<MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-20" />);
    const restoredReq = screen.getByLabelText(/Requests \/ Month/i) as HTMLInputElement;
    await waitFor(() => {
      expect(restoredReq.value).toBe("777000");
    });
    expect(screen.getByRole("button", { name: /Clear draft/i })).toBeTruthy();
  });

  it("renders prominent Meterline CTA when savings >= $1,000/mo and honest no-savings + price-alert action when savings < $50/mo", () => {
    // High savings report (>= $1,000/mo)
    const highReport = computeReport(
      CATALOG,
      toEngineWorkloads([
        {
          offeringId: "anthropic::claude-opus-5-5",
          taskType: "rag_qa",
          qualityRequirement: "cheapest_that_works",
          requestsPerMonth: 500_000,
          avgInputTokens: 2_000,
          avgOutputTokens: 500,
          repeatedPrefixPct: 40,
          batchEligiblePct: 20,
          requiresToolCalling: false,
          requiresStrictJson: false,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
        },
      ]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-20"
    );

    const noop = vi.fn();
    const { rerender } = render(
      <ResultsDashboard
        report={highReport}
        catalog={CATALOG}
        onThresholdAction={noop}
      />
    );
    expect(
      screen.getByRole("button", { name: /Save Snapshot & Book Consultation/i })
    ).toBeTruthy();

    // Minimal / already-efficient savings report (< $50/mo)
    const lowReport = computeReport(
      CATALOG,
      toEngineWorkloads([
        {
          offeringId: "openai::gpt-6-luna",
          taskType: "chat",
          qualityRequirement: "cheapest_that_works",
          requestsPerMonth: 1_000,
          avgInputTokens: 500,
          avgOutputTokens: 100,
          repeatedPrefixPct: 0,
          batchEligiblePct: 0,
          requiresToolCalling: false,
          requiresStrictJson: false,
          existingCacheHitPct: 0,
          existingBatchPct: 0,
        },
      ]),
      {
        ...buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
        commitmentDiscountPct: 0,
      },
      "2026-12-20"
    );

    rerender(
      <ResultsDashboard
        report={lowReport}
        catalog={CATALOG}
        onThresholdAction={noop}
      />
    );
    expect(
      screen.getByRole("button", { name: /Sign Up for Price Alerts/i })
    ).toBeTruthy();
    expect(screen.getByText(/Your current configuration is already cost-efficient/i)).toBeTruthy();
  });

  it("renders top-3 model trade-offs, existing-discounts context, and deterministic migration guidance", () => {
    const report = computeReport(
      CATALOG,
      toEngineWorkloads([
        {
          offeringId: "anthropic::claude-opus-5-5",
          taskType: "code_generation",
          qualityRequirement: "good_enough",
          requestsPerMonth: 120_000,
          avgInputTokens: 2_500,
          avgOutputTokens: 600,
          repeatedPrefixPct: 60,
          batchEligiblePct: 30,
          requiresToolCalling: true,
          requiresStrictJson: true,
          existingCacheHitPct: 20,
          existingBatchPct: 10,
        },
      ]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-20"
    );

    render(<ResultsDashboard report={report} catalog={CATALOG} />);

    // Existing discount list-price reference banner is visible
    expect(screen.getByTestId("existing-optimizations-note").textContent).toMatch(
      /never double-counted/i
    );

    // Top-3 alternatives display trade-off summaries and provenance links
    expect(screen.getAllByText(/Trade-off:/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Pricing source/i).length).toBeGreaterThanOrEqual(1);

    // Stage 08 deterministic migration & eval checklist panel renders
    expect(screen.getByTestId("migration-guidance-panel").textContent).toMatch(
      /Deterministic Migration & Evaluation Checklist/i
    );
    expect(screen.getByRole("button", { name: /Export Eval CSV/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Export Checklist/i })).toBeTruthy();
  });

  it("duplicates workload cards up to max 5 and imports usage CSV drafts cleanly without auto-calculating", async () => {
    render(<MeterlineWorkspace catalog={CATALOG} initialRunDate="2026-12-20" />);

    fireEvent.click(screen.getByRole("button", { name: "Duplicate Workload 1" }));
    expect(screen.getByText(/Your LLM Workloads \(2 \/ 5\)/i)).toBeTruthy();

    const csvFile = new File(
      [
        "model,n_requests,n_context_tokens_total,n_generated_tokens_total,n_cached_context_tokens_total\n" +
          "gpt-6.2-sol,80000,160000000,32000000,64000000\n",
      ],
      "openai-usage.csv",
      { type: "text/csv" }
    );
    Object.defineProperty(csvFile, "text", {
      value: async () =>
        "model,n_requests,n_context_tokens_total,n_generated_tokens_total,n_cached_context_tokens_total\n" +
        "gpt-6.2-sol,80000,160000000,32000000,64000000\n",
    });

    const input = document.getElementById("usage-csv-upload") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [csvFile] } });

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toMatch(
        /Imported 1 workload\(s\) from 1 CSV row\(s\)/i
      );
    });

    expect(
      screen.getAllByText(/Imported from CSV, please check/i).length
    ).toBeGreaterThanOrEqual(5);
    expect(screen.queryByText("Cost Optimization Report")).toBeNull();
    expect((document.getElementById("w-0-requests") as HTMLInputElement).value).toBe(
      "80000"
    );
  });
});
