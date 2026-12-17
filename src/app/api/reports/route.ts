import { NextResponse } from "next/server";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { enforcePerIpRateLimit } from "@/lib/server/rate-limit";
import {
  buildSanitizedWorkloadSnapshots,
  buildSnapshotInsertRow,
  saveReportSnapshot,
} from "@/lib/server/reports-store";
import { serializeEngineReport } from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  createCalculateReportSchema,
  toEngineWorkloads,
} from "@/lib/workloads/validation";

const MAX_BODY_BYTES = 32 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 20;

export async function POST(request: Request) {
  try {
    let rateResult;
    try {
      rateResult = await enforcePerIpRateLimit(request, {
        routeKey: "reports",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
      });
    } catch (err) {
      console.error("POST /api/reports rate-limit unavailable:", err);
      return NextResponse.json(
        {
          error:
            "Snapshot database and rate limiter are unavailable. Unable to save report snapshot.",
        },
        { status: 503 }
      );
    }

    if (!rateResult.allowed) {
      return NextResponse.json(
        {
          error: "Too many report save requests. Please wait before retrying.",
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
    const sanitizedWorkloads = buildSanitizedWorkloadSnapshots(
      parsed.data.workloads
    );

    const report = computeReport(
      catalog.models,
      engineWorkloads,
      engineAssumptions,
      runDate
    );

    const snapshotRow = buildSnapshotInsertRow({
      catalog: catalog.models,
      sanitizedWorkloads,
      report,
      runDate,
    });

    let saved;
    try {
      saved = await saveReportSnapshot(snapshotRow);
    } catch (err) {
      console.error("POST /api/reports snapshot insert failed:", err);
      return NextResponse.json(
        {
          error:
            "Failed to persist report snapshot to database. No public link was created.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        reportId: saved.id,
        reportUrl: `/report/${saved.id}`,
        createdAt: saved.created_at,
        catalogVersion: saved.catalog_version,
        engineVersion: saved.engine_result.engineVersion,
        catalogHash: saved.engine_result.catalogHash,
        runDate,
        report: serializeEngineReport(report),
        sanitizedWorkloads,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/reports error:", err);
    return NextResponse.json(
      { error: "Failed to save cost optimization report snapshot." },
      { status: 500 }
    );
  }
}
