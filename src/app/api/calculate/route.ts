import { NextResponse } from "next/server";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  checkCoarseInMemoryRateLimit,
  enforcePerIpRateLimit,
} from "@/lib/server/rate-limit";
import { buildSanitizedWorkloadSnapshots } from "@/lib/server/reports-store";
import { serializeEngineReport } from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  createCalculateReportSchema,
  toEngineWorkloads,
} from "@/lib/workloads/validation";

const MAX_BODY_BYTES = 32 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 30;

/**
 * Optional stateless compute endpoint.
 * Tries Postgres-backed per-IP limiter first and fails open to a coarse in-memory
 * limiter when the database is unavailable, since calculation performs zero writes.
 */
export async function POST(request: Request) {
  try {
    let rateResult;
    try {
      rateResult = await enforcePerIpRateLimit(request, {
        routeKey: "calculate",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
      });
    } catch {
      rateResult = checkCoarseInMemoryRateLimit(request, {
        routeKey: "calculate_memory",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
      });
    }

    if (!rateResult.allowed) {
      return NextResponse.json(
        {
          error: "Too many calculation requests. Please wait before retrying.",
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
        { error: "Request payload exceeds 32 KB limit." },
        { status: 413 }
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload exceeds 32 KB limit." },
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

    const catalog = await loadVerifiedCatalog();
    const allowedIds = new Set(catalog.models.map((m) => m.id));
    const schema = createCalculateReportSchema(allowedIds);
    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Workload or assumptions validation failed.",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 }
      );
    }

    const runDate = new Date().toISOString().slice(0, 10);
    const engineAssumptions = buildEngineAssumptions(parsed.data.assumptions);
    const engineWorkloads = toEngineWorkloads(parsed.data.workloads);
    const report = computeReport(
      catalog.models,
      engineWorkloads,
      engineAssumptions,
      runDate
    );

    return NextResponse.json(
      {
        runDate,
        report: serializeEngineReport(report),
        sanitizedWorkloads: buildSanitizedWorkloadSnapshots(
          parsed.data.workloads
        ),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/calculate error:", err);
    return NextResponse.json(
      { error: "Failed to calculate cost optimization report." },
      { status: 500 }
    );
  }
}
