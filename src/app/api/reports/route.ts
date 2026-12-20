import { NextResponse } from "next/server";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { parseBoundedJsonRequest } from "@/lib/server/http";
import {
  attachRequestId,
  createRequestId,
  logServerEvent,
} from "@/lib/server/logger";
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
  const startedAt = performance.now();
  const requestId = createRequestId();

  try {
    let rateResult;
    try {
      rateResult = await enforcePerIpRateLimit(request, {
        routeKey: "reports",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/reports",
        operation: "rate_limit",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limit_unavailable",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Snapshot database and rate limiter are unavailable. Unable to save report snapshot.",
          },
          { status: 503 }
        ),
        requestId
      );
    }

    if (!rateResult.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/reports",
        operation: "rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limited",
      });
      return attachRequestId(
        NextResponse.json(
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
        ),
        requestId
      );
    }

    const bodyResult = await parseBoundedJsonRequest(request, {
      maxBytes: MAX_BODY_BYTES,
      maxBytesLabel: "32 KB",
      requestId,
    });
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const catalog = await loadVerifiedCatalog();
    const allowedIds = new Set(catalog.models.map((m) => m.id));
    const schema = createCalculateReportSchema(allowedIds);
    const parsed = schema.safeParse(bodyResult.data);

    if (!parsed.success) {
      return attachRequestId(
        NextResponse.json(
          {
            error: "Workload or assumptions validation failed.",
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
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/reports",
        operation: "save_snapshot",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "db_insert_failed",
        providerCategory: "supabase",
      });
      return attachRequestId(
        NextResponse.json(
          {
            error:
              "Failed to persist report snapshot to database. No public link was created.",
          },
          { status: 503 }
        ),
        requestId
      );
    }

    logServerEvent({
      level: "info",
      requestId,
      route: "/api/reports",
      operation: "save_snapshot",
      status: 201,
      durationMs: performance.now() - startedAt,
      providerCategory: "supabase",
    });

    return attachRequestId(
      NextResponse.json(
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
      ),
      requestId
    );
  } catch {
    logServerEvent({
      level: "error",
      requestId,
      route: "/api/reports",
      operation: "unhandled_exception",
      status: 500,
      durationMs: performance.now() - startedAt,
      errorCategory: "internal_error",
    });
    return attachRequestId(
      NextResponse.json(
        { error: "Failed to save cost optimization report snapshot." },
        { status: 500 }
      ),
      requestId
    );
  }
}
