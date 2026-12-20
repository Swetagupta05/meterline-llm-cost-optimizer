import { NextResponse } from "next/server";
import {
  parseBoundedJsonRequest,
  resolveSafeAppOrigin,
} from "@/lib/server/http";
import {
  findExistingLead,
  updateLeadEmailStatus,
  upsertLeadRecord,
} from "@/lib/server/leads-store";
import {
  attachRequestId,
  createRequestId,
  logServerEvent,
} from "@/lib/server/logger";
import {
  enforceKeyedRateLimit,
  enforcePerIpRateLimit,
} from "@/lib/server/rate-limit";
import { getPublicReportById } from "@/lib/server/reports-store";
import { sendReportLinkEmail } from "@/lib/server/resend";
import { LeadCaptureSchema } from "@/lib/workloads/leads-schema";

const MAX_BODY_BYTES = 8 * 1024;
const IP_WINDOW_SECONDS = 600;
const IP_MAX_REQUESTS = 5;
const EMAIL_WINDOW_SECONDS = 3600;
const EMAIL_MAX_REQUESTS = 3;
const REPORT_WINDOW_SECONDS = 3600;
const REPORT_MAX_REQUESTS = 10;
const DEFAULT_RESEND_DAILY_SEND_CAP = 80;

function getDailySendCap(): number {
  const raw = process.env.RESEND_DAILY_SEND_CAP?.trim();
  if (!raw) return DEFAULT_RESEND_DAILY_SEND_CAP;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_RESEND_DAILY_SEND_CAP;
  }
  return parsed;
}

export async function POST(request: Request) {
  const startedAt = performance.now();
  const requestId = createRequestId();

  try {
    // 1. Per-IP rate limit (strict trusted x-vercel-forwarded-for or shared fallback bucket; fail closed)
    let ipRate;
    try {
      ipRate = await enforcePerIpRateLimit(request, {
        routeKey: "leads",
        windowSeconds: IP_WINDOW_SECONDS,
        maxRequests: IP_MAX_REQUESTS,
        fallbackMaxRequests: 2,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "ip_rate_limit",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limit_unavailable",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Lead capture database and rate limiter are unavailable. Please try again later.",
          },
          { status: 503 }
        ),
        requestId
      );
    }

    if (!ipRate.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/leads",
        operation: "ip_rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "ip_rate_limited",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Too many email requests from this IP. Please wait before retrying.",
            resetAt: ipRate.resetAt,
          },
          {
            status: 429,
            headers: { "Retry-After": String(ipRate.retryAfterSeconds) },
          }
        ),
        requestId
      );
    }

    // 2. Content-Type, 8 KB payload cap, and JSON parse
    const bodyResult = await parseBoundedJsonRequest(request, {
      maxBytes: MAX_BODY_BYTES,
      maxBytesLabel: "8 KB",
      requestId,
    });
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = LeadCaptureSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return attachRequestId(
        NextResponse.json(
          {
            error: "Lead submission validation failed.",
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          },
          { status: 400 }
        ),
        requestId
      );
    }

    const {
      reportId,
      email,
      consentTransactional,
      companyName,
      role,
      monthlySpendBand,
      purpose,
    } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    // 3. Per-email rate limit (3/hour) and per-report limit (10/hour)
    let emailRate;
    let reportRate;
    try {
      emailRate = await enforceKeyedRateLimit({
        key: `email:${normalizedEmail}`,
        routeKey: "leads_email",
        windowSeconds: EMAIL_WINDOW_SECONDS,
        maxRequests: EMAIL_MAX_REQUESTS,
      });
      reportRate = await enforceKeyedRateLimit({
        key: `report:${reportId}`,
        routeKey: "leads_report",
        windowSeconds: REPORT_WINDOW_SECONDS,
        maxRequests: REPORT_MAX_REQUESTS,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "keyed_rate_limit",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limit_unavailable",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          { error: "Lead rate limiter service is unavailable." },
          { status: 503 }
        ),
        requestId
      );
    }

    if (!emailRate.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/leads",
        operation: "email_rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "email_rate_limited",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Per-email hourly limit (3/hour) reached. Please wait before requesting another email.",
            resetAt: emailRate.resetAt,
          },
          {
            status: 429,
            headers: { "Retry-After": String(emailRate.retryAfterSeconds) },
          }
        ),
        requestId
      );
    }

    if (!reportRate.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/leads",
        operation: "report_rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "report_rate_limited",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Too many email requests for this report link. Please copy the link directly.",
            resetAt: reportRate.resetAt,
          },
          {
            status: 429,
            headers: { "Retry-After": String(reportRate.retryAfterSeconds) },
          }
        ),
        requestId
      );
    }

    // 4. Verify referenced report snapshot exists
    let report;
    try {
      report = await getPublicReportById(reportId);
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "report_lookup",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "db_lookup_failed",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          { error: "Failed to verify report snapshot in database." },
          { status: 503 }
        ),
        requestId
      );
    }

    if (!report) {
      return attachRequestId(
        NextResponse.json(
          { error: "Referenced report snapshot was not found." },
          { status: 404 }
        ),
        requestId
      );
    }

    const appOrigin = resolveSafeAppOrigin(request.url);
    const reportPath = `/report/${reportId}`;
    const fullReportUrl = `${appOrigin}${reportPath}`;

    // 5. Deduplicate only if prior email succeeded; if email_status === 'failed', retry send!
    let existing;
    try {
      existing = await findExistingLead(reportId, normalizedEmail);
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "lead_lookup",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "db_lookup_failed",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          { error: "Failed to record lead in database." },
          { status: 503 }
        ),
        requestId
      );
    }

    if (existing && existing.email_status === "sent") {
      return attachRequestId(
        NextResponse.json(
          {
            saved: true,
            emailSent: true,
            deduplicated: true,
            reportUrl: reportPath,
            message: `Report link was already sent to ${normalizedEmail}.`,
          },
          { status: 200 }
        ),
        requestId
      );
    }

    let leadRow;
    try {
      leadRow = await upsertLeadRecord({
        report_id: reportId,
        email: normalizedEmail,
        company_name: companyName ?? null,
        role: role ?? null,
        monthly_spend_band: monthlySpendBand ?? null,
        purpose,
        consent_transactional: consentTransactional,
        email_status: "pending",
        email_error: null,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "lead_upsert",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "db_upsert_failed",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          { error: "Failed to save lead in database." },
          { status: 503 }
        ),
        requestId
      );
    }

    // 6. Global daily Resend send cap check (below Resend free quota)
    const todayUtc = new Date().toISOString().slice(0, 10);
    const dailyCap = getDailySendCap();
    let dailyQuota;
    try {
      dailyQuota = await enforceKeyedRateLimit({
        key: `daily_send:${todayUtc}`,
        routeKey: "leads_daily_cap",
        windowSeconds: 86_400,
        maxRequests: dailyCap,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "daily_send_cap",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "quota_unavailable",
        providerCategory: "supabase",
      });
      await updateLeadEmailStatus(
        leadRow.id,
        "failed",
        "Daily quota service unavailable"
      ).catch(() => {});
      return attachRequestId(
        NextResponse.json(
          {
            saved: true,
            emailSent: false,
            reportUrl: reportPath,
            error:
              "Your request was saved, but the email quota service is unavailable. Please copy your report link directly below.",
          },
          { status: 503 }
        ),
        requestId
      );
    }

    if (!dailyQuota.allowed) {
      const capError = `Daily transactional email cap (${dailyCap}/day) reached.`;
      await updateLeadEmailStatus(leadRow.id, "failed", capError).catch(() => {});
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/leads",
        operation: "daily_send_cap",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "daily_send_cap_reached",
        providerCategory: "resend",
      });
      return attachRequestId(
        NextResponse.json(
          {
            saved: true,
            emailSent: false,
            reportUrl: reportPath,
            error: `${capError} Your request was saved—please copy your report link directly below.`,
          },
          {
            status: 429,
            headers: { "Retry-After": String(dailyQuota.retryAfterSeconds) },
          }
        ),
        requestId
      );
    }

    // 7. Send minimal report link email via Resend
    const emailResult = await sendReportLinkEmail({
      to: normalizedEmail,
      reportUrl: fullReportUrl,
    });

    await updateLeadEmailStatus(
      leadRow.id,
      emailResult.sent ? "sent" : "failed",
      emailResult.error ?? null
    ).catch(() => {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/leads",
        operation: "lead_status_update",
        errorCategory: "db_update_failed",
        providerCategory: "supabase",
      });
    });

    if (!emailResult.sent) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/leads",
        operation: "resend_send",
        status: 502,
        durationMs: performance.now() - startedAt,
        errorCategory: "email_delivery_failed",
        providerCategory: "resend",
      });
      return attachRequestId(
        NextResponse.json(
          {
            saved: true,
            emailSent: false,
            reportUrl: reportPath,
            error:
              "Your request was saved, but sending the transactional email failed. Please copy your report link directly below.",
            emailError: emailResult.error ?? "Delivery failed",
          },
          { status: 502 }
        ),
        requestId
      );
    }

    logServerEvent({
      level: "info",
      requestId,
      route: "/api/leads",
      operation: "lead_email_sent",
      status: 200,
      durationMs: performance.now() - startedAt,
      providerCategory: "resend",
    });

    return attachRequestId(
      NextResponse.json(
        {
          saved: true,
          emailSent: true,
          reportUrl: reportPath,
          message: `Report link emailed to ${normalizedEmail}.`,
        },
        { status: 200 }
      ),
      requestId
    );
  } catch {
    logServerEvent({
      level: "error",
      requestId,
      route: "/api/leads",
      operation: "unhandled_exception",
      status: 500,
      durationMs: performance.now() - startedAt,
      errorCategory: "internal_error",
    });
    return attachRequestId(
      NextResponse.json(
        { error: "Failed to process lead capture request." },
        { status: 500 }
      ),
      requestId
    );
  }
}
