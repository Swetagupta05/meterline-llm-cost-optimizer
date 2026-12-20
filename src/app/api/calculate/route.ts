import { NextResponse } from "next/server";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { parseBoundedJsonRequest } from "@/lib/server/http";
import {
  attachRequestId,
  createRequestId,
  logServerEvent,
} from "@/lib/server/logger";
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
 * Tries Postgres-backed per-IP limiter first and fails open to a bounded coarse in-memory
 * limiter when the database is unavailable, since calculation performs zero writes.
 */
export async function POST(request: Request) {
  const startedAt = performance.now();
  const requestId = createRequestId();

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
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/calculate",
        operation: "rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limited",
      });
      return attachRequestId(
        NextResponse.json(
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
    const report = computeReport(
      catalog.models,
      engineWorkloads,
      engineAssumptions,
      runDate
    );

    return attachRequestId(
      NextResponse.json(
        {
          runDate,
          report: serializeEngineReport(report),
          sanitizedWorkloads: buildSanitizedWorkloadSnapshots(
            parsed.data.workloads
          ),
        },
        { status: 200 }
      ),
      requestId
    );
  } catch {
    logServerEvent({
      level: "error",
      requestId,
      route: "/api/calculate",
      operation: "calculate",
      status: 500,
      durationMs: performance.now() - startedAt,
      errorCategory: "internal_error",
    });
    return attachRequestId(
      NextResponse.json(
        { error: "Failed to calculate cost optimization report." },
        { status: 500 }
      ),
      requestId
    );
  }
}
