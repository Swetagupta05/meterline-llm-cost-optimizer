import { NextResponse } from "next/server";
import {
  findExistingLead,
  updateLeadEmailStatus,
  upsertLeadRecord,
} from "@/lib/server/leads-store";
import { enforcePerIpRateLimit } from "@/lib/server/rate-limit";
import { getPublicReportById } from "@/lib/server/reports-store";
import { sendReportLinkEmail } from "@/lib/server/resend";
import { LeadCaptureSchema } from "@/lib/workloads/leads-schema";

const MAX_BODY_BYTES = 8 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 600;
const RATE_LIMIT_MAX_REQUESTS = 5;

export async function POST(request: Request) {
  try {
    let rateResult;
    try {
      rateResult = await enforcePerIpRateLimit(request, {
        routeKey: "leads",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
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

    if (!rateResult.allowed) {
      return NextResponse.json(
        {
          error: "Too many email requests. Please wait before retrying.",
          resetAt: rateResult.resetAt,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateResult.retryAfterSeconds),
          },
        }
      );
    }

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

    let existing;
    try {
      existing = await findExistingLead(reportId, email);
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
          message: `Report link was already sent to ${email}.`,
        },
        { status: 200 }
      );
    }

    let leadRow;
    try {
      leadRow = await upsertLeadRecord({
        report_id: reportId,
        email,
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

    const emailResult = await sendReportLinkEmail({
      to: email,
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
        message: `Report link emailed to ${email}.`,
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
