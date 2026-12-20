// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PublicReportPage, {
  generateMetadata as generatePublicReportMetadata,
} from "@/app/report/[id]/page";
import ReportOpenGraphImage from "@/app/report/[id]/opengraph-image";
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
import { serializeEngineReport } from "@/lib/workloads/serialize";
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

    // Zero leaked PII and no synthetic stub stacking misrepresentation on snapshot views
    expect(document.body.textContent).not.toContain("vip@secret-enterprise.com");
    expect(document.body.textContent).not.toContain("SecretEnterpriseInc");
    expect(document.body.textContent).not.toContain(
      "Cache/batch discounts do not stack"
    );
  });

  it("scans the serialized public projection and rejects any key or label outside the strict allowlist", async () => {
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
      requiresToolCalling: true,
      requiresStrictJson: true,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    };
    const report = computeReport(
      catalog.models,
      toEngineWorkloads([workload]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-18"
    );
    const baseRow: ReportSnapshotRecord = {
      ...buildSnapshotInsertRow({
        catalog: catalog.models,
        sanitizedWorkloads: buildSanitizedWorkloadSnapshots([workload]),
        report,
        runDate: "2026-12-18",
      }),
      created_at: "2026-12-18T12:00:00.000Z",
    };

    const poisonedRow = {
      ...baseRow,
      email: "leak@example.com",
      freeTextDescription: "LEAKED_FREE_TEXT",
      sanitized_workloads: [
        {
          ...baseRow.sanitized_workloads[0]!,
          label: "LEAKED_CUSTOM_LABEL",
          userDescription: "LEAKED_DESC",
        },
      ],
      source_references: [
        {
          ...baseRow.source_references[0]!,
          internalSecretNote: "LEAKED_SOURCE_KEY",
        },
      ],
      engine_result: {
        ...baseRow.engine_result,
        extraEnvelopeKey: "LEAKED_ENV_KEY",
        assumptions: {
          ...baseRow.engine_result.assumptions,
          injectedAssumptionKey: "LEAKED_ASSUMPTION",
          metadata: baseRow.engine_result.assumptions.metadata.map((m) => ({
            ...m,
            injectedMetaKey: "LEAKED_META",
          })),
        },
        report: {
          ...baseRow.engine_result.report,
          injectedReportKey: "LEAKED_REPORT_KEY",
          workloads: baseRow.engine_result.report.workloads.map((w) => ({
            ...w,
            label: "LEAKED_ENGINE_LABEL",
            freeTextLabel: "LEAKED_ENGINE_FREE_TEXT",
          })),
          totals: {
            ...baseRow.engine_result.report.totals,
            injectedTotalKey: "LEAKED_TOTAL",
          },
        },
      },
    };

    setReportsStoreForTests({
      async insertReport() {
        return baseRow;
      },
      async getReportById(id) {
        return id === baseRow.id
          ? (poisonedRow as unknown as ReportSnapshotRecord)
          : null;
      },
    });

    const projection = await getPublicReportById(baseRow.id);
    expect(projection).not.toBeNull();

    const serialized = {
      ...projection!,
      report: serializeEngineReport(projection!.report),
    };
    const serializedJson = JSON.stringify(serialized);

    // Zero private text or custom labels survive anywhere
    expect(serializedJson).not.toContain("LEAKED_");
    expect(serializedJson).not.toContain("leak@example.com");
    expect(serialized.sanitizedWorkloads[0]?.label).toBe("Workload 1 — RAG / Document Q&A");
    expect(serialized.report.workloads[0]?.label).toBe("Workload 1 — RAG / Document Q&A");

    // Exhaustive recursive key allowlist scan across the entire serialized projection
    const allowedKeysByPath = {
      root: new Set([
        "id",
        "createdAt",
        "catalogVersion",
        "catalogHash",
        "engineVersion",
        "pricingCheckedAt",
        "runDate",
        "sanitizedWorkloads",
        "assumptions",
        "report",
        "sourceReferences",
      ]),
      sanitizedWorkload: new Set([
        "id",
        "label",
        "taskType",
        "offeringId",
        "qualityRequirement",
        "requestsPerMonth",
        "avgInputTokens",
        "avgOutputTokens",
        "repeatedPrefixPct",
        "batchEligiblePct",
        "requiresToolCalling",
        "requiresStrictJson",
        "existingCacheHitPct",
        "existingBatchPct",
      ]),
      assumptions: new Set([
        "routingEasySharePct",
        "cacheReadHitPct",
        "cacheWritePct",
        "commitmentDiscountPct",
        "lowTrafficMinRequests",
        "lowTrafficMinPrefixTokens",
        "metadata",
      ]),
      assumptionMeta: new Set(["key", "value", "category", "label", "rationale"]),
      sourceRef: new Set([
        "modelId",
        "creator",
        "hostProvider",
        "sourceUrl",
        "checkedAt",
        "verificationStatus",
      ]),
      report: new Set([
        "runDate",
        "status",
        "assumptions",
        "pricingCheckedAtDates",
        "oldestPricingCheckedAt",
        "newestPricingCheckedAt",
        "pricingMayHaveChanged",
        "expiredPricingModels",
        "workloads",
        "totals",
        "excludedModels",
      ]),
      reportWorkload: new Set([
        "id",
        "label",
        "status",
        "currentModelId",
        "recommendedPrimaryModelId",
        "recommendedRoutedModelId",
        "listReferenceMicroUsd",
        "currentMonthlyMicroUsd",
        "afterRoutingMicroUsd",
        "afterDowngradeMicroUsd",
        "afterCachingMicroUsd",
        "afterBatchMicroUsd",
        "independentOptimizedMonthlyMicroUsd",
        "finalMonthlyMicroUsd",
        "monthlySavingsMicroUsd",
        "annualSavingsMicroUsd",
        "leversMicroUsd",
        "display",
        "excludedModels",
        "excludedReasons",
        "notices",
        "qualifiedAlternatives",
        "reasons",
      ]),
      totals: new Set([
        "listReferenceMicroUsd",
        "currentMonthlyMicroUsd",
        "afterRoutingMicroUsd",
        "afterDowngradeMicroUsd",
        "afterCachingMicroUsd",
        "afterBatchMicroUsd",
        "independentOptimizedMonthlyMicroUsd",
        "finalMonthlyMicroUsd",
        "monthlySavingsMicroUsd",
        "annualSavingsMicroUsd",
        "leversMicroUsd",
        "display",
      ]),
      levers: new Set([
        "routing",
        "downgrade",
        "caching",
        "batch",
        "meterline20Pct",
      ]),
      display: new Set([
        "currentMonthlyUsd",
        "independentOptimizedMonthlyUsd",
        "finalMonthlyUsd",
        "monthlySavingsUsd",
        "annualSavingsUsd",
        "savingsPct",
      ]),
      alt: new Set([
        "modelId",
        "hostProvider",
        "creator",
        "tierSlot",
        "qualityTier",
        "verificationStatus",
        "primaryMonthlyMicroUsd",
        "displayPrimaryMonthlyUsd",
      ]),
      excluded: new Set(["modelId", "reasonCode", "detail", "workloadLabel"]),
      expired: new Set(["modelId", "validUntil", "expiredFields", "sourceUrl"]),
    };

    const assertKeysAllowed = (
      obj: Record<string, unknown>,
      allowed: Set<string>,
      label: string
    ) => {
      for (const k of Object.keys(obj)) {
        expect(allowed.has(k), `Unexpected key "${k}" in ${label}`).toBe(true);
      }
    };

    assertKeysAllowed(serialized, allowedKeysByPath.root, "root");
    for (const w of serialized.sanitizedWorkloads) {
      assertKeysAllowed(w as unknown as Record<string, unknown>, allowedKeysByPath.sanitizedWorkload, "sanitizedWorkload");
    }
    assertKeysAllowed(serialized.assumptions as unknown as Record<string, unknown>, allowedKeysByPath.assumptions, "assumptions");
    for (const m of serialized.assumptions.metadata) {
      assertKeysAllowed(m as unknown as Record<string, unknown>, allowedKeysByPath.assumptionMeta, "assumptionMeta");
    }
    for (const s of serialized.sourceReferences) {
      assertKeysAllowed(s as unknown as Record<string, unknown>, allowedKeysByPath.sourceRef, "sourceRef");
    }
    assertKeysAllowed(serialized.report as unknown as Record<string, unknown>, allowedKeysByPath.report, "report");
    assertKeysAllowed(serialized.report.assumptions as unknown as Record<string, unknown>, allowedKeysByPath.assumptions, "report.assumptions");
    for (const m of serialized.report.assumptions.metadata) {
      assertKeysAllowed(m as unknown as Record<string, unknown>, allowedKeysByPath.assumptionMeta, "report.assumptions.metadata");
    }
    assertKeysAllowed(serialized.report.totals as unknown as Record<string, unknown>, allowedKeysByPath.totals, "report.totals");
    assertKeysAllowed(serialized.report.totals.leversMicroUsd as unknown as Record<string, unknown>, allowedKeysByPath.levers, "report.totals.leversMicroUsd");
    assertKeysAllowed(serialized.report.totals.display as unknown as Record<string, unknown>, allowedKeysByPath.display, "report.totals.display");
    for (const w of serialized.report.workloads) {
      assertKeysAllowed(w as unknown as Record<string, unknown>, allowedKeysByPath.reportWorkload, "report.workload");
      assertKeysAllowed(w.leversMicroUsd as unknown as Record<string, unknown>, allowedKeysByPath.levers, "report.workload.levers");
      assertKeysAllowed(w.display as unknown as Record<string, unknown>, allowedKeysByPath.display, "report.workload.display");
      for (const alt of w.qualifiedAlternatives) {
        assertKeysAllowed(alt as unknown as Record<string, unknown>, allowedKeysByPath.alt, "report.workload.alt");
      }
      for (const ex of w.excludedModels) {
        assertKeysAllowed(ex as unknown as Record<string, unknown>, allowedKeysByPath.excluded, "report.workload.excluded");
      }
    }
    for (const ex of serialized.report.excludedModels) {
      assertKeysAllowed(ex as unknown as Record<string, unknown>, allowedKeysByPath.excluded, "report.excludedModels");
    }
    for (const exp of serialized.report.expiredPricingModels) {
      assertKeysAllowed(exp as unknown as Record<string, unknown>, allowedKeysByPath.expired, "report.expiredPricingModels");
    }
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

  it("emits dynamic OpenGraph & Twitter/X metadata and PNG OG image containing exact savings figures without PII", async () => {
    const catalog = await loadVerifiedCatalog();
    const workload: ManualWorkloadFormValues = {
      offeringId: "anthropic::claude-opus-5-5",
      taskType: "rag_qa",
      qualityRequirement: "cheapest_that_works",
      requestsPerMonth: 200_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 500,
      repeatedPrefixPct: 40,
      batchEligiblePct: 20,
      requiresToolCalling: false,
      requiresStrictJson: false,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    };

    const report = computeReport(
      catalog.models,
      toEngineWorkloads([workload]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-20"
    );

    const row: ReportSnapshotRecord = {
      ...buildSnapshotInsertRow({
        catalog: catalog.models,
        sanitizedWorkloads: buildSanitizedWorkloadSnapshots([workload]),
        report,
        runDate: "2026-12-20",
      }),
      id: "44444444-4444-4444-8444-444444444444",
      created_at: "2026-12-20T10:00:00.000Z",
    };

    setReportsStoreForTests({
      async insertReport() {
        return row;
      },
      async getReportById(id) {
        return id === row.id ? row : null;
      },
    });

    const meta = await generatePublicReportMetadata({
      params: Promise.resolve({ id: row.id }),
    });
    const monthlySavings = report.totals.display.monthlySavingsUsd;
    const annualSavings = report.totals.display.annualSavingsUsd;

    expect(String(meta.title)).toContain(monthlySavings);
    expect(String(meta.description)).toContain(annualSavings);
    expect(meta.openGraph?.title).toContain(monthlySavings);
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: expect.stringContaining(monthlySavings),
      description: expect.stringContaining(annualSavings),
    });

    const ogResponse = await ReportOpenGraphImage({
      params: Promise.resolve({ id: row.id }),
    });
    expect(ogResponse.status).toBe(200);
    expect(ogResponse.headers.get("content-type")).toContain("image/png");
    const pngBytes = await ogResponse.arrayBuffer();
    expect(pngBytes.byteLength).toBeGreaterThan(100);

    const missingMeta = await generatePublicReportMetadata({
      params: Promise.resolve({ id: "55555555-5555-4555-8555-555555555555" }),
    });
    expect(String(missingMeta.title)).toContain("Saved LLM Cost Optimization Report");

    const missingOg = await ReportOpenGraphImage({
      params: Promise.resolve({ id: "55555555-5555-4555-8555-555555555555" }),
    });
    expect(missingOg.status).toBe(200);
    expect(missingOg.headers.get("content-type")).toContain("image/png");
  });
});
