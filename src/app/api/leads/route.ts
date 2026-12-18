import { NextResponse } from "next/server";
import {
  findExistingLead,
  updateLeadEmailStatus,
  upsertLeadRecord,
} from "@/lib/server/leads-store";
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
    } catch (err) {
      console.error("POST /api/leads rate-limit unavailable:", err);
      return NextResponse.json(
        {
          error:
            "Lead capture database and rate limiter are unavailable. Please try again later.",
        },
        { status: 503 }
      );
    }

    if (!ipRate.allowed) {
      return NextResponse.json(
        {
          error: "Too many email requests from this IP. Please wait before retrying.",
          resetAt: ipRate.resetAt,
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipRate.retryAfterSeconds) },
        }
      );
    }

    // 2. Payload size cap (8 KB)
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload exceeds 8 KB limit." },
        { status: 413 }
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload exceeds 8 KB limit." },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON request body." },
        { status: 400 }
      );
    }

    const parsed = LeadCaptureSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Lead submission validation failed.",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 }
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
    } catch (err) {
      console.error("POST /api/leads email/report limit error:", err);
      return NextResponse.json(
        { error: "Lead rate limiter service is unavailable." },
        { status: 503 }
      );
    }

    if (!emailRate.allowed) {
      return NextResponse.json(
        {
          error:
            "Per-email hourly limit (3/hour) reached. Please wait before requesting another email.",
          resetAt: emailRate.resetAt,
        },
        {
          status: 429,
          headers: { "Retry-After": String(emailRate.retryAfterSeconds) },
        }
      );
    }

    if (!reportRate.allowed) {
      return NextResponse.json(
        {
          error:
            "Too many email requests for this report link. Please copy the link directly.",
          resetAt: reportRate.resetAt,
        },
        {
          status: 429,
          headers: { "Retry-After": String(reportRate.retryAfterSeconds) },
        }
      );
    }

    // 4. Verify referenced report snapshot exists
    let report;
    try {
      report = await getPublicReportById(reportId);
    } catch (err) {
      console.error("POST /api/leads report lookup error:", err);
      return NextResponse.json(
        { error: "Failed to verify report snapshot in database." },
        { status: 503 }
      );
    }

    if (!report) {
      return NextResponse.json(
        { error: "Referenced report snapshot was not found." },
        { status: 404 }
      );
    }

    const appOrigin = (
      process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin
    ).replace(/\/+$/, "");
    const reportPath = `/report/${reportId}`;
    const fullReportUrl = `${appOrigin}${reportPath}`;

    // 5. Deduplicate only if prior email succeeded; if email_status === 'failed', retry send!
    let existing;
    try {
      existing = await findExistingLead(reportId, normalizedEmail);
    } catch (err) {
      console.error("POST /api/leads lookup failed:", err);
      return NextResponse.json(
        { error: "Failed to record lead in database." },
        { status: 503 }
      );
    }

    if (existing && existing.email_status === "sent") {
      return NextResponse.json(
        {
          saved: true,
          emailSent: true,
          deduplicated: true,
          reportUrl: reportPath,
          message: `Report link was already sent to ${normalizedEmail}.`,
        },
        { status: 200 }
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
    } catch (err) {
      console.error("POST /api/leads insert failed:", err);
      return NextResponse.json(
        { error: "Failed to save lead in database." },
        { status: 503 }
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
    } catch (err) {
      console.error("POST /api/leads daily cap check failed:", err);
      await updateLeadEmailStatus(
        leadRow.id,
        "failed",
        "Daily quota service unavailable"
      ).catch(() => {});
      return NextResponse.json(
        {
          saved: true,
          emailSent: false,
          reportUrl: reportPath,
          error:
            "Your request was saved, but the email quota service is unavailable. Please copy your report link directly below.",
        },
        { status: 503 }
      );
    }

    if (!dailyQuota.allowed) {
      const capError = `Daily transactional email cap (${dailyCap}/day) reached.`;
      await updateLeadEmailStatus(leadRow.id, "failed", capError).catch(() => {});
      return NextResponse.json(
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
      );
    }

    // 7. Send minimal report link email via Resend
    const emailResult = await sendReportLinkEmail({
      to: normalizedEmail,
      reportUrl: fullReportUrl,
    });

    try {
      await updateLeadEmailStatus(
        leadRow.id,
        emailResult.sent ? "sent" : "failed",
        emailResult.error ?? null
      );
    } catch (err) {
      console.error("POST /api/leads status update failed:", err);
    }

    if (!emailResult.sent) {
      return NextResponse.json(
        {
          saved: true,
          emailSent: false,
          reportUrl: reportPath,
          error:
            "Your request was saved, but sending the transactional email failed. Please copy your report link directly below.",
          emailError: emailResult.error ?? "Delivery failed",
        },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        saved: true,
        emailSent: true,
        reportUrl: reportPath,
        message: `Report link emailed to ${normalizedEmail}.`,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/leads error:", err);
    return NextResponse.json(
      { error: "Failed to process lead capture request." },
      { status: 500 }
    );
  }
}
