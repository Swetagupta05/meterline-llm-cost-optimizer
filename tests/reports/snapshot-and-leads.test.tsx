// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PublicReportPage from "@/app/report/[id]/page";
import { LeadCaptureForm } from "@/components/meterline/LeadCaptureForm";
import { PublicReportView } from "@/components/meterline/PublicReportView";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  buildSanitizedWorkloadSnapshots,
  buildSnapshotInsertRow,
  getPublicReportById,
  setReportsStoreForTests,
  type ReportSnapshotRecord,
} from "@/lib/server/reports-store";
import {
  buildEngineAssumptions,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  toEngineWorkloads,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_HTTP_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

afterEach(() => {
  cleanup();
  setReportsStoreForTests(null);
  vi.restoreAllMocks();
  notFoundMock.mockClear();
});

describe("/report/[id] public report page & LeadCaptureForm UI", () => {
  it("calls notFound() (404) for invalid or unknown report IDs", async () => {
    setReportsStoreForTests({
      async insertReport() {
        throw new Error("unused");
      },
      async getReportById() {
        return null;
      },
    });

    await expect(
      PublicReportPage({ params: Promise.resolve({ id: "bad-id" }) })
    ).rejects.toThrow("NEXT_HTTP_NOT_FOUND");

    await expect(
      PublicReportPage({
        params: Promise.resolve({ id: "22222222-2222-4222-8222-222222222222" }),
      })
    ).rejects.toThrow("NEXT_HTTP_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(2);
  });

  it("renders strictly from stored snapshot data (immutable even if defaults change) with zero PII or free-text leakage", async () => {
    const catalog = await loadVerifiedCatalog();
    const workload: ManualWorkloadFormValues = {
      offeringId: "anthropic::claude-opus-5-5",
      taskType: "rag_qa",
      qualityRequirement: "good_enough",
      requestsPerMonth: 100_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 500,
      repeatedPrefixPct: 50,
      batchEligiblePct: 25,
      requiresToolCalling: false,
      requiresStrictJson: false,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    };

    // Compute snapshot using non-default assumptions (routingEasySharePct=15, cacheReadHitPct=70, cacheWritePct=30)
    const customAssumptions = buildEngineAssumptions({
      ...DEFAULT_EDITABLE_ASSUMPTIONS,
      routingEasySharePct: 15,
      cacheReadHitPct: 70,
      cacheWritePct: 30,
    });
    const report = computeReport(
      catalog.models,
      toEngineWorkloads([workload]),
      customAssumptions,
      "2026-12-18"
    );

    const row: ReportSnapshotRecord = {
      ...buildSnapshotInsertRow({
        catalog: catalog.models,
        sanitizedWorkloads: buildSanitizedWorkloadSnapshots([workload]),
        report,
        runDate: "2026-12-18",
      }),
      created_at: "2026-12-18T12:00:00.000Z",
    };

    // Inject toxic private PII fields on raw DB row to verify PublicReportPage strips them
    const rawWithPii = {
      ...row,
      email: "vip@secret-enterprise.com",
      companyName: "SecretEnterpriseInc",
    };

    setReportsStoreForTests({
      async insertReport() {
        return row;
      },
      async getReportById(id) {
        return id === row.id ? (rawWithPii as unknown as ReportSnapshotRecord) : null;
      },
    });

    const projection = await getPublicReportById(row.id);
    expect(projection).not.toBeNull();

    render(<PublicReportView projection={projection!} />);

    // Renders custom stored assumptions (15% and 70%) rather than global defaults (40% and 90%)
    expect(screen.getByText("15%")).toBeTruthy();
    expect(screen.getByText("70%")).toBeTruthy();
    expect(
      screen.getAllByText(/Meterline assumption \(fixed\)/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/estimate based on model tier, not a quality benchmark\./i)
    ).toBeTruthy();
    expect(
      screen.getByText(
        /cache writes are charged on the full repeated prefix, so expansion savings are understated/i
      )
    ).toBeTruthy();
    expect(screen.getByTestId("kpi-final-monthly").textContent).toContain(
      report.totals.display.finalMonthlyUsd
    );

    // Zero leaked PII
    expect(document.body.textContent).not.toContain("vip@secret-enterprise.com");
    expect(document.body.textContent).not.toContain("SecretEnterpriseInc");
  });

  it("LeadCaptureForm blocks unchecked consent and shows an honest failure message when Resend email delivery fails", async () => {
    const reportId = "33333333-3333-4333-8333-333333333333";
    const reportUrl = `/report/${reportId}`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            saved: true,
            emailSent: false,
            reportUrl,
            error:
              "Your request was saved, but sending the transactional email failed. Please copy your report link directly below.",
          }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    render(<LeadCaptureForm reportId={reportId} reportUrl={reportUrl} />);

    fireEvent.change(screen.getByLabelText(/Work Email/i), {
      target: { value: "alex@company.com" },
    });
    // Submit without checking consentTransactional -> blocked by client Zod
    fireEvent.click(screen.getByRole("button", { name: /Email Report Link/i }));
    await waitFor(() => {
      expect(screen.getByText(/confirm permission/i)).toBeTruthy();
    });

    // Check consent and submit -> server returns 502 (saved=true, emailSent=false)
    fireEvent.click(
      screen.getByLabelText(/Send me this transactional report link email/i)
    );
    fireEvent.click(screen.getByRole("button", { name: /Email Report Link/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(
        /sending the transactional email failed/i
      );
    });
    expect(screen.queryByText(/Report link emailed/i)).toBeNull();
  });
});
