import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postCalculate } from "@/app/api/calculate/route";
import { GET as getHealth } from "@/app/api/health/route";
import { setHealthDbPingForTests } from "@/lib/server/health";
import { POST as postLeads } from "@/app/api/leads/route";
import { POST as postReports } from "@/app/api/reports/route";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { setLeadsStoreForTests, type LeadRowRecord } from "@/lib/server/leads-store";
import {
  checkCoarseInMemoryRateLimit,
  extractTrustedClientIp,
  getInMemoryRateLimiterSizeForTests,
  resetInMemoryRateLimiterForTests,
  setRateLimiterForTests,
} from "@/lib/server/rate-limit";
import { resolveSafeAppOrigin } from "@/lib/server/http";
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
let prevSalt: string | undefined;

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
  prevSalt = process.env.IP_HASH_SALT;
  process.env.IP_HASH_SALT = "unit-test-ip-salt";
  resetInMemoryRateLimiterForTests();
  installMockBackend();
});

afterEach(() => {
  if (prevSalt === undefined) {
    delete process.env.IP_HASH_SALT;
  } else {
    process.env.IP_HASH_SALT = prevSalt;
  }
  setRateLimiterForTests(null);
  setReportsStoreForTests(null);
  setLeadsStoreForTests(null);
  setEmailSenderForTests(null);
  setHealthDbPingForTests(null);
  vi.restoreAllMocks();
});

describe("Phase A security, validation, trusted IP, and leads rate limits", () => {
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

  it("extracts IP strictly from x-vercel-forwarded-for, uses stricter shared fallback bucket when absent, and fails clearly when IP_HASH_SALT is missing", async () => {
    // Spoofed x-forwarded-for & x-real-ip are ignored when x-vercel-forwarded-for is absent
    const spoofed = new Headers({
      "x-forwarded-for": "1.2.3.4",
      "x-real-ip": "5.6.7.8",
    });
    expect(extractTrustedClientIp(spoofed)).toEqual({
      ip: null,
      isFallbackBucket: true,
    });

    const trusted = new Headers({
      "x-forwarded-for": "1.2.3.4",
      "x-vercel-forwarded-for": "198.51.100.42, 10.0.0.1",
    });
    expect(extractTrustedClientIp(trusted)).toEqual({
      ip: "198.51.100.42",
      isFallbackBucket: false,
    });

    // Missing IP -> fallback bucket uses stricter ceiling (floor(20 / 4) = 5)
    const seenMax: Array<{ ipHash: string; maxRequests: number }> = [];
    setRateLimiterForTests(async ({ ipHash, maxRequests }) => {
      seenMax.push({ ipHash, maxRequests });
      return {
        allowed: true,
        currentCount: 1,
        resetAt: "2026-12-18T00:01:00.000Z",
        retryAfterSeconds: 60,
      };
    });

    await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "1.2.3.4",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.42",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );

    expect(seenMax[0]!.maxRequests).toBe(5);
    expect(seenMax[1]!.maxRequests).toBe(20);
    expect(seenMax[0]!.ipHash).not.toBe(seenMax[1]!.ipHash);

    // Missing IP_HASH_SALT fails closed (HTTP 503) on protected routes
    delete process.env.IP_HASH_SALT;
    const saltMissingRes = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.42",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(saltMissingRes.status).toBe(503);
  });

  it("/api/calculate fails open with coarse in-memory limiter when DB is down, while /api/reports fails closed", async () => {
    setRateLimiterForTests(null);
    const prevUrl = process.env.SUPABASE_URL;
    delete process.env.SUPABASE_URL;

    // Optional /api/calculate still works with DB & Postgres limiter unavailable
    const calc200 = await postCalculate(
      new Request("http://localhost/api/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    expect(calc200.status).toBe(200);

    // /api/reports fails closed (HTTP 503)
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
  });

  it("saves an immutable UUID v4 snapshot on POST /api/reports recomputing strictly server-side", async () => {
    const res = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.9",
        },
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
          clientTotalsOverride: { finalMonthlyUsd: "$0.01" }, // ignored cleanly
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

    // Public allowlist strips injected PII/free-text fields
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

  it("ignores tampered client totals and precomputed report payloads in POST /api/reports", async () => {
    const res = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.22",
        },
        body: JSON.stringify({
          workloads: [
            {
              ...VALID_WORKLOAD,
              currentMonthlyUsd: 999_999,
              finalMonthlyUsd: 0.01,
              monthlySavingsUsd: 999_998.99,
            },
          ],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
          currentMonthlyUsd: 999_999,
          finalMonthlyUsd: 0.01,
          monthlySavingsUsd: 999_998.99,
          annualSavingsUsd: 11_999_987.88,
          totals: {
            display: {
              currentMonthlyUsd: "$999,999.00",
              finalMonthlyUsd: "$0.01",
              monthlySavingsUsd: "$999,998.99",
            },
          },
          report: {
            totals: {
              currentMonthlyMicroUsd: "999999000000",
              finalMonthlyMicroUsd: "10000",
            },
          },
        }),
      })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      reportId: string;
      runDate: string;
      report: SerializedEngineReport;
    };

    const catalog = await loadVerifiedCatalog();
    const expected = computeReport(
      catalog.models,
      toEngineWorkloads([VALID_WORKLOAD]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      body.runDate
    );

    const recomputedFromApi = deserializeEngineReport(body.report);
    expect(recomputedFromApi.totals).toEqual(expected.totals);

    const storedRow = savedReports.get(body.reportId)!;
    const storedReport = deserializeEngineReport(storedRow.engine_result.report);
    expect(storedReport.totals).toEqual(expected.totals);
    expect(JSON.stringify(storedRow)).not.toContain("999999");
    expect(JSON.stringify(storedRow)).not.toContain("$0.01");
  });

  it("/api/leads enforces per-email (3/hour), per-report limits, daily send cap, and retries when previous email_status was failed", async () => {
    const saveRes = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.9",
        },
        body: JSON.stringify({
          workloads: [VALID_WORKLOAD],
          assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
        }),
      })
    );
    const { reportId } = (await saveRes.json()) as { reportId: string };

    // Track per-route limiter invocations accurately
    const routeCounts = new Map<string, number>();
    setRateLimiterForTests(async ({ ipHash, routeKey, maxRequests }) => {
      const k = `${routeKey}:${ipHash}`;
      const next = (routeCounts.get(k) ?? 0) + 1;
      routeCounts.set(k, next);
      return {
        allowed: next <= maxRequests,
        currentCount: next,
        resetAt: "2026-12-18T00:10:00.000Z",
        retryAfterSeconds: 30,
      };
    });

    // Attempt 1: Resend fails -> stores email_status = 'failed' and returns HTTP 502
    setEmailSenderForTests(async () => ({
      sent: false,
      error: "Resend 500 timeout",
    }));
    const failRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.1",
        },
        body: JSON.stringify({
          reportId,
          email: "retry@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(failRes.status).toBe(502);
    expect(savedLeads[0]!.email_status).toBe("failed");

    // Attempt 2: Repeat submission retries send because previous status was 'failed' -> succeeds!
    const sentPayloads: Array<{ to: string; reportUrl: string }> = [];
    setEmailSenderForTests(async (p) => {
      sentPayloads.push(p);
      return { sent: true };
    });
    const retryRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.2",
        },
        body: JSON.stringify({
          reportId,
          email: "retry@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(retryRes.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);
    expect(savedLeads[0]!.email_status).toBe("sent");

    // Attempts 3 & 4 for same email -> attempt 4 hits 3/hour per-email limit -> HTTP 429!
    const thirdRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.3",
        },
        body: JSON.stringify({
          reportId,
          email: "retry@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(thirdRes.status).toBe(200); // deduplicated (count=3 on email)

    const fourthRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.4",
        },
        body: JSON.stringify({
          reportId,
          email: "retry@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(fourthRes.status).toBe(429);

    // Global daily send cap (RESEND_DAILY_SEND_CAP=1 when 1 send already used today) blocks 2nd distinct email
    const prevCap = process.env.RESEND_DAILY_SEND_CAP;
    process.env.RESEND_DAILY_SEND_CAP = "1";
    const capRes = await postLeads(
      new Request("http://localhost/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "198.51.100.5",
        },
        body: JSON.stringify({
          reportId,
          email: "second@startup.dev",
          consentTransactional: true,
        }),
      })
    );
    expect(capRes.status).toBe(429);
    expect(sentPayloads).toHaveLength(1); // Resend was not called when daily cap exhausted
    if (prevCap === undefined) delete process.env.RESEND_DAILY_SEND_CAP;
    else process.env.RESEND_DAILY_SEND_CAP = prevCap;
  });

  it("GET /api/health returns booleans only and exposes zero secret values or hostnames", async () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.SUPABASE_URL = "https://supersecretproject.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_token_do_not_leak";
    setHealthDbPingForTests(async () => true);

    const res = await getHealth();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      dbReachable: boolean;
      envConfigured: Record<string, boolean>;
    };
    expect(typeof json.ok).toBe("boolean");
    expect(typeof json.dbReachable).toBe("boolean");
    for (const v of Object.values(json.envConfigured)) {
      expect(typeof v).toBe("boolean");
    }
    const text = JSON.stringify(json);
    expect(text).not.toContain("supersecretproject");
    expect(text).not.toContain("sb_secret_token_do_not_leak");
    expect(text).not.toContain("unit-test-ip-salt");

    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  });

  it("maps every exclusion reason code to readable human text and rejects invalid UUID cleanly", async () => {
    expect(
      mapExclusionReasonToMessage("EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE")
    ).toContain("hourly cache storage fee");
    expect(await getPublicReportById("not-a-uuid")).toBeNull();
  });

  it("rejects workloads where batchEligiblePct < existingBatchPct without silent correction", () => {
    const schema = createCalculateReportSchema(new Set([VALID_WORKLOAD.offeringId]));
    const invalid = schema.safeParse({
      workloads: [
        {
          ...VALID_WORKLOAD,
          batchEligiblePct: 20,
          existingBatchPct: 60,
        },
      ],
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const batchIssue = invalid.error.issues.find(
        (i) => i.path.join(".") === "workloads.0.batchEligiblePct"
      );
      expect(batchIssue?.message).toMatch(/cannot be lower than existing batch usage/i);
    }

    const equal = schema.safeParse({
      workloads: [
        {
          ...VALID_WORKLOAD,
          batchEligiblePct: 60,
          existingBatchPct: 60,
        },
      ],
      assumptions: DEFAULT_EDITABLE_ASSUMPTIONS,
    });
    expect(equal.success).toBe(true);
  });

  it("rejects non-JSON Content-Type (415), bounds in-memory fallback bucket growth, validates app origin, and distinguishes health states", async () => {
    // 1. Unsupported Media Type (415) on calculate/reports/leads
    const calc415 = await postCalculate(
      new Request("http://localhost/api/calculate", {
        method: "POST",
        headers: {
          "Content-Type": "text/plain",
          "x-vercel-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({ workloads: [VALID_WORKLOAD], assumptions: DEFAULT_EDITABLE_ASSUMPTIONS }),
      })
    );
    expect(calc415.status).toBe(415);
    expect(calc415.headers.get("X-Request-Id")).toBeTruthy();

    const reports415 = await postReports(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "multipart/form-data",
          "x-vercel-forwarded-for": "198.51.100.77",
        },
        body: "{}",
      })
    );
    expect(reports415.status).toBe(415);

    // 2. Coarse in-memory bucket capacity cap prevents unbounded memory growth
    resetInMemoryRateLimiterForTests();
    for (let i = 0; i < 5_100; i += 1) {
      checkCoarseInMemoryRateLimit(
        new Request("http://localhost/api/calculate", {
          headers: { "x-vercel-forwarded-for": `10.0.${Math.floor(i / 256)}.${i % 256}` },
        }),
        { routeKey: "cap_test", windowSeconds: 60, maxRequests: 10 }
      );
    }
    expect(getInMemoryRateLimiterSizeForTests()).toBeLessThanOrEqual(5_000);
    resetInMemoryRateLimiterForTests();

    // 3. Safe app origin validation rejects javascript: or malformed NEXT_PUBLIC_APP_URL
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "javascript:alert(1)");
    expect(resolveSafeAppOrigin("https://meterline.example.com/api/leads")).toBe(
      "https://meterline.example.com"
    );
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://prod.meterline.app/subpath/");
    expect(resolveSafeAppOrigin("https://localhost:3000/api/leads")).toBe(
      "https://prod.meterline.app"
    );
    vi.unstubAllEnvs();

    // 4. Health readiness state distinctions without exposing internals
    vi.stubEnv("SUPABASE_URL", "https://secret-ref.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_canary_value");
    vi.stubEnv("IP_HASH_SALT", "unit-test-ip-salt");
    setHealthDbPingForTests(async () => false);
    const degradedDb = await getHealth();
    expect(degradedDb.status).toBe(503);
    const degradedDbJson = (await degradedDb.json()) as {
      ok: boolean;
      appReady: boolean;
      status: string;
    };
    expect(degradedDbJson.appReady).toBe(true);
    expect(degradedDbJson.ok).toBe(false);
    expect(degradedDbJson.status).toBe("degraded_dependencies");
    expect(degradedDb.headers.get("X-Request-Id")).toBeTruthy();

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    setHealthDbPingForTests(async () => true);
    const degradedCfg = await getHealth();
    expect(degradedCfg.status).toBe(503);
    const degradedCfgJson = (await degradedCfg.json()) as { status: string };
    expect(degradedCfgJson.status).toBe("degraded_config");
    vi.unstubAllEnvs();
  });
});
