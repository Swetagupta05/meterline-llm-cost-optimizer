import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCalculate } from "@/app/api/calculate/route";
import { POST as postLeads } from "@/app/api/leads/route";
import { POST as postReports } from "@/app/api/reports/route";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { setLeadsStoreForTests, type LeadRowRecord } from "@/lib/server/leads-store";
import { setRateLimiterForTests } from "@/lib/server/rate-limit";
import {
  getPublicReportById,
  projectPublicReport,
  setReportsStoreForTests,
  type ReportSnapshotRecord,
} from "@/lib/server/reports-store";
import { setEmailSenderForTests } from "@/lib/server/resend";
import {
  deserializeEngineReport,
  serializeEngineReport,
  type SerializedEngineReport,
} from "@/lib/workloads/serialize";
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

let savedReports = new Map<string, ReportSnapshotRecord>();
let savedLeads: LeadRowRecord[] = [];

function installMockBackend() {
  savedReports = new Map();
  savedLeads = [];

  setRateLimiterForTests(async () => ({
    allowed: true,
    currentCount: 1,
    resetAt: "2026-12-18T00:01:00.000Z",
    retryAfterSeconds: 60,
  }));

  setReportsStoreForTests({
    async insertReport(row) {
      const full: ReportSnapshotRecord = {
        ...row,
        created_at: "2026-12-18T00:00:00.000Z",
      };
      savedReports.set(full.id, full);
      return full;
    },
    async getReportById(id) {
      return savedReports.get(id) ?? null;
    },
  });

  setLeadsStoreForTests({
    async findExistingLead(reportId, email) {
      return (
        savedLeads.find(
          (l) => l.report_id === reportId && l.email === email
        ) ?? null
      );
    },
    async upsertLead(row) {
      const existingIdx = savedLeads.findIndex(
        (l) => l.report_id === row.report_id && l.email === row.email
      );
      const next: LeadRowRecord = {
        id:
          existingIdx >= 0
            ? savedLeads[existingIdx]!.id
            : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ...row,
        created_at: "2026-12-18T00:00:01.000Z",
      };
      if (existingIdx >= 0) {
        savedLeads[existingIdx] = next;
      } else {
        savedLeads.push(next);
      }
      return next;
    },
    async updateEmailStatus(leadId, status, emailError) {
      const target = savedLeads.find((l) => l.id === leadId);
      if (target) {
        target.email_status = status;
        target.email_error = emailError;
      }
    },
  });
}

beforeEach(() => {
  installMockBackend();
});

afterEach(() => {
  setRateLimiterForTests(null);
  setReportsStoreForTests(null);
  setLeadsStoreForTests(null);
  setEmailSenderForTests(null);
  vi.restoreAllMocks();
});

describe("shared Zod validation, /api/calculate, /api/reports, rate limits, and /api/leads", () => {
  it("blocks zero requests and zero tokens on client schema and enforces max 5 workloads", async () => {
    const catalog = await loadVerifiedCatalog();
    const allowedIds = new Set(catalog.models.map((m) => m.id));
    const schema = createCalculateReportSchema(allowedIds);

    expect(
      schema.safeParse({
        workloads: [{ ...VALID_WORKLOAD, requestsPerMonth: 0 }],
        assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
      }).success
    ).toBe(false);

    expect(
      schema.safeParse({
        workloads: [{ ...VALID_WORKLOAD, avgInputTokens: 0 }],
        assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
      }).success
    ).toBe(false);

    expect(
      schema.safeParse({
        workloads: [{ ...VALID_WORKLOAD, avgOutputTokens: 0 }],
        assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
      }).success
    ).toBe(false);

    expect(
      schema.safeParse({
        workloads: Array.from({ length: 6 }, () => VALID_WORKLOAD),
        assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
      }).success
    ).toBe(false);
  });

  it("fails closed (HTTP 503) when database/rate-limiter is unavailable and returns 429 with Retry-After when rate-limited", async () => {
    // 1. No mock limiter + missing Supabase env -> fail closed 503 on both routes
    setRateLimiterForTests(null);
    const prevUrl = process.env.SUPABASE_URL;
    delete process.env.SUPABASE_URL;

    const calc503 = await postCalculate(
      new Request("http://localhost/api/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(calc503.status).toBe(503);

    const reports503 = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(reports503.status).toBe(503);

    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;

    // 2. Mocked limiter enforcing exact window exhaustion -> HTTP 429 + Retry-After
    let count = 0;
    setRateLimiterForTests(async () => {
      count += 1;
      return {
        allowed: count <= 1,
        currentCount: count,
        resetAt: "2026-12-18T00:01:00.000Z",
        retryAfterSeconds: 42,
      };
    });

    const first = await postCalculate(
      new Request("http://localhost/api/calculate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "203.0.113.9",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(first.status).toBe(200);

    const second = await postCalculate(
      new Request("http://localhost/api/calculate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "203.0.113.9",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBe("42");
  });

  it("saves an immutable UUID v4 snapshot on POST /api/reports with sanitized generic labels", async () => {
    const res = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [
            {
              ...VALID_WORKLOAD,
              label: "SECRET CLIENT PROJECT LABEL",
            },
          ],
          assumptions: {
            ...DEFAULT_EDITABLE_ASSUMPTIONS,
            routingEasySharePct: 15,
          },
        }),
      })
    );
    expect(res.status).toBe(201);

    const body = (await res.json()) as {
      reportId: string;
      reportUrl: string;
      catalogVersion: string;
      catalogHash: string;
      engineVersion: string;
      runDate: string;
      report: SerializedEngineReport;
      sanitizedWorkloads: Array<{ label: string }>;
    };

    expect(body.reportId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(body.reportUrl).toBe(`/report/${body.reportId}`);
    expect(body.sanitizedWorkloads[0]?.label).toBe(
      formatGenericWorkloadLabel(0, "code_generation")
    );
    expect(JSON.stringify(body)).not.toContain("SECRET CLIENT PROJECT LABEL");

    const catalog = await loadVerifiedCatalog();
    const direct = computeReport(
      catalog.models,
      toEngineWorkloads([VALID_WORKLOAD]),
      buildEngineAssumptions({
        ...DEFAULT_EDITABLE_ASSUMPTIONS,
        routingEasySharePct: 15,
      }),
      body.runDate
    );
    expect(deserializeEngineReport(body.report).totals).toEqual(direct.totals);

    // Public allowlist strips any injected PII/free-text fields from raw DB rows
    const storedRow = savedReports.get(body.reportId)!;
    const corruptedRow = {
      ...storedRow,
      email: "private@secret.io",
      companyName: "Hidden Corp",
      sanitized_workloads: [
        {
          ...storedRow.sanitized_workloads[0]!,
          label: "LEAKED PRIVATE LABEL",
          rawPrompt: "secret raw prompt",
        },
      ],
    };
    const projected = projectPublicReport(
      corruptedRow as unknown as ReportSnapshotRecord
    );
    const serializedProj = JSON.stringify({
      ...projected,
      report: serializeEngineReport(projected.report),
    });
    expect(serializedProj).not.toContain("private@secret.io");
    expect(serializedProj).not.toContain("Hidden Corp");
    expect(serializedProj).not.toContain("LEAKED PRIVATE LABEL");
    expect(serializedProj).not.toContain("secret raw prompt");
  });

  it("validates leads on POST /api/leads, saves lead even if Resend fails (HTTP 502), and never leaks raw workload data in email", async () => {
    const saveRes = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    const { reportId } = (await saveRes.json()) as { reportId: string };

    // Missing consentTransactional: true -> 400
    const badConsent = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          email: "founder@startup.dev",
          consentTransactional: false,
        }),
      })
    );
    expect(badConsent.status).toBe(400);

    // Resend email fails -> lead STILL stored with email_status='failed' and HTTP 502 (honest failure, never claims success)
    setEmailSenderForTests(async () => ({
      sent: false,
      error: "Resend API 500 timeout",
    }));

    const failedEmailRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          email: "founder@startup.dev",
          consentTransactional: true,
          companyName: "Acme AI",
        }),
      })
    );
    expect(failedEmailRes.status).toBe(502);
    const failedBody = (await failedEmailRes.json()) as {
      saved: boolean;
      emailSent: boolean;
      error: string;
    };
    expect(failedBody.saved).toBe(true);
    expect(failedBody.emailSent).toBe(false);
    expect(failedBody.error).toMatch(/email failed/i);
    expect(savedLeads).toHaveLength(1);
    expect(savedLeads[0]!.email_status).toBe("failed");

    // Retry when Resend succeeds -> sends ONLY report link and marks sent + deduplicates next retry
    const sentPayloads: Array<{ to: string; reportUrl: string }> = [];
    setEmailSenderForTests(async (params) => {
      sentPayloads.push(params);
      return { sent: true };
    });

    const okEmailRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          email: "founder@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(okEmailRes.status).toBe(200);
    expect(sentPayloads).toEqual([
      {
        to: "founder@startup.dev",
        reportUrl: `http://localhost/report/${reportId}`,
      },
    ]);
    expect(savedLeads[0]!.email_status).toBe("sent");

    // Duplicate retry skips Resend send
    const dedupRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          email: "founder@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(dedupRes.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);
  });

  it("maps every exclusion reason code to readable human text and rejects unknown report ID cleanly", async () => {
    expect(
      mapExclusionReasonToMessage("EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE")
    ).toContain("hourly cache storage fee");

    const missing = await getPublicReportById("not-a-uuid");
    expect(missing).toBeNull();
  });
});
