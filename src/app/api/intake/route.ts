import { NextResponse } from "next/server";
import {
  IntakeExtractionResponseSchema,
  IntakeRequestSchema,
  reconcileIntakeCatalogIds,
} from "@/lib/intake/schema";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  MAX_SINGLE_SETTLEMENT_MICRO_USD,
  reserveDailyLlmBudget,
  settleOrReleaseDailyBudget,
} from "@/lib/server/budget-ledger";
import { parseBoundedJsonRequest } from "@/lib/server/http";
import {
  attachRequestId,
  createRequestId,
  logServerEvent,
} from "@/lib/server/logger";
import {
  callOpenRouterIntake,
  getPinnedIntakeModel,
  IntakeModelConfigError,
  IntakeProviderError,
  isIntakeConfigured,
  resolveVerifiedIntakeModelPolicy,
} from "@/lib/server/openrouter-intake";
import { enforcePerIpRateLimit } from "@/lib/server/rate-limit";

const MAX_BODY_BYTES = 8 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 5;

function fallbackJson(params: {
  requestId: string;
  status: number;
  reasonCode: string;
  error: string;
  headers?: Record<string, string>;
}) {
  return attachRequestId(
    NextResponse.json(
      {
        ok: false,
        fallbackToManual: true,
        reasonCode: params.reasonCode,
        error: `${params.error} Enter or edit workloads manually below—your description stays preserved.`,
      },
      { status: params.status, headers: params.headers }
    ),
    params.requestId
  );
}

/**
 * Plain-English AI extraction endpoint (`POST /api/intake`).
 * - Strict 8 KB payload cap & Zod body checks (10..2000 chars).
 * - Fail-closed Postgres per-IP rate limiting + verified model pricing guard + atomic $5/day budget reservation.
 * - Treats raw description as untrusted XML-delimited data; never logs or stores raw description.
 */
export async function POST(request: Request) {
  const startedAt = performance.now();
  const requestId = createRequestId();

  try {
    // 1. Postgres per-IP rate limit (fail closed)
    let rateResult;
    try {
      rateResult = await enforcePerIpRateLimit(request, {
        routeKey: "intake",
        windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
        maxRequests: RATE_LIMIT_MAX_REQUESTS,
        fallbackMaxRequests: 1,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/intake",
        operation: "rate_limit",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limit_unavailable",
        providerCategory: "supabase",
      });
      return fallbackJson({
        requestId,
        status: 503,
        reasonCode: "RATE_LIMIT_UNAVAILABLE",
        error: "AI extraction rate limiter is unavailable.",
      });
    }

    if (!rateResult.allowed) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/intake",
        operation: "rate_limit",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "rate_limited",
      });
      return fallbackJson({
        requestId,
        status: 429,
        reasonCode: "RATE_LIMITED",
        error: "Too many AI extraction requests. Please wait before retrying.",
        headers: { "Retry-After": String(rateResult.retryAfterSeconds) },
      });
    }

    // 2. Content-Type, 8 KB payload cap, and JSON parse
    const bodyResult = await parseBoundedJsonRequest(request, {
      maxBytes: MAX_BODY_BYTES,
      maxBytesLabel: "8 KB",
      requestId,
    });
    if (!bodyResult.ok) {
      const status = bodyResult.response.status;
      const reasonCode =
        status === 415
          ? "UNSUPPORTED_MEDIA_TYPE"
          : status === 413
            ? "PAYLOAD_TOO_LARGE"
            : "MALFORMED_REQUEST_JSON";
      return fallbackJson({
        requestId,
        status,
        reasonCode,
        error:
          status === 415
            ? "Unsupported Content-Type. Expected application/json."
            : status === 413
              ? "Request body exceeds 8 KB limit."
              : "Malformed JSON request body.",
      });
    }

    const bodyCheck = IntakeRequestSchema.safeParse(bodyResult.data);
    if (!bodyCheck.success) {
      return fallbackJson({
        requestId,
        status: 400,
        reasonCode: "INVALID_DESCRIPTION",
        error:
          bodyCheck.error.issues[0]?.message ??
          "Description must be 10 to 2,000 characters.",
      });
    }

    if (!isIntakeConfigured()) {
      return fallbackJson({
        requestId,
        status: 503,
        reasonCode: "AI_INTAKE_DISABLED",
        error: "AI extraction is not enabled on this server.",
      });
    }

    // Verify catalog + intake model pricing BEFORE reserving daily budget
    const catalog = await loadVerifiedCatalog();
    const utcDay = new Date().toISOString().slice(0, 10);

    let modelPolicy;
    try {
      modelPolicy = resolveVerifiedIntakeModelPolicy({
        configuredModel: getPinnedIntakeModel(),
        catalog: catalog.models,
        runDate: utcDay,
      });
    } catch (err) {
      const msg =
        err instanceof IntakeModelConfigError
          ? err.message
          : "AI intake model pricing could not be verified.";
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/intake",
        operation: "model_policy",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "model_misconfigured",
        providerCategory: "openrouter",
      });
      return fallbackJson({
        requestId,
        status: 503,
        reasonCode: "AI_INTAKE_MISCONFIGURED",
        error: msg,
      });
    }

    const perCallReserveMicroUsd = modelPolicy.conservativeReserveMicroUsd;

    // 3. Atomic, idempotent $5/day budget reservation BEFORE invoking OpenRouter
    let budget;
    try {
      budget = await reserveDailyLlmBudget({
        utcDay,
        reserveMicroUsd: perCallReserveMicroUsd,
      });
    } catch {
      logServerEvent({
        level: "error",
        requestId,
        route: "/api/intake",
        operation: "budget_reserve",
        status: 503,
        durationMs: performance.now() - startedAt,
        errorCategory: "budget_unavailable",
        providerCategory: "supabase",
      });
      return fallbackJson({
        requestId,
        status: 503,
        reasonCode: "BUDGET_SERVICE_UNAVAILABLE",
        error: "Daily AI budget ledger is unavailable.",
      });
    }

    if (!budget.reserved) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/intake",
        operation: "budget_reserve",
        status: 429,
        durationMs: performance.now() - startedAt,
        errorCategory: "budget_exhausted",
        reservationId: budget.reservationId,
      });
      return fallbackJson({
        requestId,
        status: 429,
        reasonCode: "BUDGET_EXHAUSTED",
        error: "Daily $5.00 AI extraction safety cap reached for today.",
      });
    }

    const reservationId = budget.reservationId;

    // 4. Call pinned OpenRouter model (never logging raw description!)
    let llmResult;
    try {
      llmResult = await callOpenRouterIntake({
        description: bodyCheck.data.description,
        catalog: catalog.models,
      });
    } catch (err) {
      if (err instanceof IntakeProviderError) {
        const outcome =
          err.code === "DISABLED" ? "released" : "kept_conservative";
        await settleOrReleaseDailyBudget({
          reservationId,
          utcDay,
          reservedMicroUsd: perCallReserveMicroUsd,
          outcome,
        }).catch(() => {
          logServerEvent({
            level: "error",
            requestId,
            route: "/api/intake",
            operation: "budget_release_or_lock",
            errorCategory: "settlement_failed",
            reservationId,
          });
        });

        const status = err.code === "TIMEOUT" ? 504 : err.code === "UPSTREAM_5XX" || err.code === "DISABLED" || err.code === "AUTH_FAILED" || err.code === "RATE_LIMITED" ? 503 : 502;
        logServerEvent({
          level: "warn",
          requestId,
          route: "/api/intake",
          operation: "openrouter_call",
          status,
          durationMs: performance.now() - startedAt,
          errorCategory: err.code.toLowerCase(),
          providerCategory: "openrouter",
          reservationId,
        });

        return fallbackJson({
          requestId,
          status,
          reasonCode: err.code,
          error: err.message,
        });
      }

      await settleOrReleaseDailyBudget({
        reservationId,
        utcDay,
        reservedMicroUsd: perCallReserveMicroUsd,
        outcome: "kept_conservative",
      }).catch(() => {
        logServerEvent({
          level: "error",
          requestId,
          route: "/api/intake",
          operation: "budget_lock",
          errorCategory: "settlement_failed",
          reservationId,
        });
      });

      logServerEvent({
        level: "error",
        requestId,
        route: "/api/intake",
        operation: "openrouter_call",
        status: 502,
        durationMs: performance.now() - startedAt,
        errorCategory: "upstream_unexpected",
        providerCategory: "openrouter",
        reservationId,
      });

      return fallbackJson({
        requestId,
        status: 502,
        reasonCode: "UPSTREAM_ERROR",
        error: "AI workload extraction failed.",
      });
    }

    // 5. Settle actual token usage against daily ledger (conservative reserve if missing or out of bounds)
    const rawUsageMicro = llmResult.usageMicroUsd;
    const validActualMicro =
      rawUsageMicro !== undefined &&
      Number.isInteger(rawUsageMicro) &&
      rawUsageMicro >= 0 &&
      rawUsageMicro <= MAX_SINGLE_SETTLEMENT_MICRO_USD
        ? rawUsageMicro
        : undefined;

    if (
      llmResult.usageCostStatus === "invalid_or_out_of_range" ||
      (rawUsageMicro !== undefined && validActualMicro === undefined)
    ) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/intake",
        operation: "usage_cost_validation",
        errorCategory: "unusable_usage_cost",
        providerCategory: "openrouter",
        reservationId,
      });
    }

    await settleOrReleaseDailyBudget({
      reservationId,
      utcDay,
      reservedMicroUsd: perCallReserveMicroUsd,
      outcome: "settled",
      ...(validActualMicro !== undefined
        ? { actualSpentMicroUsd: validActualMicro }
        : {}),
    })
      .then((settlement) => {
        if (settlement.overrunMicroUsd > 0) {
          logServerEvent({
            level: "warn",
            requestId,
            route: "/api/intake",
            operation: "budget_overrun_settled",
            errorCategory: "overrun_settled",
            providerCategory: "openrouter",
            reservationId,
          });
        }
      })
      .catch(() => {
        logServerEvent({
          level: "error",
          requestId,
          route: "/api/intake",
          operation: "budget_settle",
          errorCategory: "settlement_failed",
          providerCategory: "supabase",
          reservationId,
        });
      });

    // 6. Strict Zod parsing & catalog ID reconciliation
    let rawModelOutput: unknown;
    try {
      rawModelOutput = JSON.parse(llmResult.rawContent);
    } catch {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/intake",
        operation: "response_parse",
        status: 422,
        durationMs: performance.now() - startedAt,
        errorCategory: "malformed_model_json",
        providerCategory: "openrouter",
        reservationId,
      });
      return fallbackJson({
        requestId,
        status: 422,
        reasonCode: "MALFORMED_MODEL_JSON",
        error: "AI returned malformed JSON that could not be parsed.",
      });
    }

    const schemaCheck =
      IntakeExtractionResponseSchema.safeParse(rawModelOutput);
    if (!schemaCheck.success) {
      logServerEvent({
        level: "warn",
        requestId,
        route: "/api/intake",
        operation: "response_validate",
        status: 422,
        durationMs: performance.now() - startedAt,
        errorCategory: "schema_validation_failed",
        providerCategory: "openrouter",
        reservationId,
      });
      return fallbackJson({
        requestId,
        status: 422,
        reasonCode: "SCHEMA_VALIDATION_FAILED",
        error: "AI output failed strict schema bounds or contained extra keys.",
      });
    }

    const reconciled = reconcileIntakeCatalogIds(
      schemaCheck.data,
      catalog.models
    );

    logServerEvent({
      level: "info",
      requestId,
      route: "/api/intake",
      operation: "extract_success",
      status: 200,
      durationMs: performance.now() - startedAt,
      providerCategory: "openrouter",
      reservationId,
    });

    return attachRequestId(
      NextResponse.json(
        {
          ok: true,
          fallbackToManual: false,
          workloads: reconciled.workloads,
          remappedCount: reconciled.remappedCount,
          unknownIdsDropped: reconciled.unknownIdsDropped,
        },
        { status: 200 }
      ),
      requestId
    );
  } catch {
    logServerEvent({
      level: "error",
      requestId,
      route: "/api/intake",
      operation: "unhandled_exception",
      status: 500,
      durationMs: performance.now() - startedAt,
      errorCategory: "internal_error",
    });
    return fallbackJson({
      requestId,
      status: 500,
      reasonCode: "INTERNAL_ERROR",
      error: "Unexpected error during AI extraction.",
    });
  }
}
