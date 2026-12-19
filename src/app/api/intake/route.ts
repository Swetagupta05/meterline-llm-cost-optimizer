import { NextResponse } from "next/server";
import {
  IntakeExtractionResponseSchema,
  IntakeRequestSchema,
  reconcileIntakeCatalogIds,
} from "@/lib/intake/schema";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  DEFAULT_INTAKE_RESERVE_MICRO_USD,
  reserveDailyLlmBudget,
  settleOrReleaseDailyBudget,
} from "@/lib/server/budget-ledger";
import {
  callOpenRouterIntake,
  IntakeProviderError,
  isIntakeConfigured,
} from "@/lib/server/openrouter-intake";
import { enforcePerIpRateLimit } from "@/lib/server/rate-limit";

const MAX_BODY_BYTES = 8 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_REQUESTS = 5;

function fallbackJson(params: {
  status: number;
  reasonCode: string;
  error: string;
  headers?: Record<string, string>;
}) {
  return NextResponse.json(
    {
      ok: false,
      fallbackToManual: true,
      reasonCode: params.reasonCode,
      error: `${params.error} Enter or edit workloads manually below—your description stays preserved.`,
    },
    { status: params.status, headers: params.headers }
  );
}

/**
 * Plain-English AI extraction endpoint (`POST /api/intake`).
 * - Strict 8 KB payload cap & Zod body checks (10..2000 chars).
 * - Fail-closed Postgres per-IP rate limiting + atomic $5/day budget reservation BEFORE model call.
 * - Treats raw description as untrusted XML-delimited data; never logs or stores raw description.
 */
export async function POST(request: Request) {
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
      console.error("POST /api/intake rate-limit unavailable");
      return fallbackJson({
        status: 503,
        reasonCode: "RATE_LIMIT_UNAVAILABLE",
        error: "AI extraction rate limiter is unavailable.",
      });
    }

    if (!rateResult.allowed) {
      return fallbackJson({
        status: 429,
        reasonCode: "RATE_LIMITED",
        error: "Too many AI extraction requests. Please wait before retrying.",
        headers: { "Retry-After": String(rateResult.retryAfterSeconds) },
      });
    }

    // 2. Payload size cap (8 KB)
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return fallbackJson({
        status: 413,
        reasonCode: "PAYLOAD_TOO_LARGE",
        error: "Request body exceeds 8 KB limit.",
      });
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return fallbackJson({
        status: 413,
        reasonCode: "PAYLOAD_TOO_LARGE",
        error: "Request body exceeds 8 KB limit.",
      });
    }

    let parsedJsonBody: unknown;
    try {
      parsedJsonBody = JSON.parse(rawBody);
    } catch {
      return fallbackJson({
        status: 400,
        reasonCode: "MALFORMED_REQUEST_JSON",
        error: "Malformed JSON request body.",
      });
    }

    const bodyCheck = IntakeRequestSchema.safeParse(parsedJsonBody);
    if (!bodyCheck.success) {
      return fallbackJson({
        status: 400,
        reasonCode: "INVALID_DESCRIPTION",
        error:
          bodyCheck.error.issues[0]?.message ??
          "Description must be 10 to 2,000 characters.",
      });
    }

    if (!isIntakeConfigured()) {
      return fallbackJson({
        status: 503,
        reasonCode: "AI_INTAKE_DISABLED",
        error: "AI extraction is not enabled on this server.",
      });
    }

    // Load catalog before reserving daily budget so catalog errors never leak a reservation
    const catalog = await loadVerifiedCatalog();

    // 3. Atomic $5/day budget reservation BEFORE invoking OpenRouter
    const utcDay = new Date().toISOString().slice(0, 10);
    let budget;
    try {
      budget = await reserveDailyLlmBudget({
        utcDay,
        reserveMicroUsd: DEFAULT_INTAKE_RESERVE_MICRO_USD,
      });
    } catch {
      console.error("POST /api/intake budget reservation failed");
      return fallbackJson({
        status: 503,
        reasonCode: "BUDGET_SERVICE_UNAVAILABLE",
        error: "Daily AI budget ledger is unavailable.",
      });
    }

    if (!budget.reserved) {
      return fallbackJson({
        status: 429,
        reasonCode: "BUDGET_EXHAUSTED",
        error: "Daily $5.00 AI extraction safety cap reached for today.",
      });
    }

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
          utcDay,
          reservedMicroUsd: DEFAULT_INTAKE_RESERVE_MICRO_USD,
          outcome,
        }).catch(() => {});

        return fallbackJson({
          status: err.code === "TIMEOUT" ? 504 : 503,
          reasonCode: err.code,
          error: err.message,
        });
      }

      await settleOrReleaseDailyBudget({
        utcDay,
        reservedMicroUsd: DEFAULT_INTAKE_RESERVE_MICRO_USD,
        outcome: "kept_conservative",
      }).catch(() => {});
      return fallbackJson({
        status: 502,
        reasonCode: "UPSTREAM_ERROR",
        error: "AI workload extraction failed.",
      });
    }

    // 5. Settle actual token usage against daily ledger
    await settleOrReleaseDailyBudget({
      utcDay,
      reservedMicroUsd: DEFAULT_INTAKE_RESERVE_MICRO_USD,
      outcome: "settled",
      actualSpentMicroUsd:
        llmResult.usageMicroUsd ?? DEFAULT_INTAKE_RESERVE_MICRO_USD,
    }).catch(() => {});

    // 6. Strict Zod parsing & catalog ID reconciliation
    let rawModelOutput: unknown;
    try {
      rawModelOutput = JSON.parse(llmResult.rawContent);
    } catch {
      return fallbackJson({
        status: 422,
        reasonCode: "MALFORMED_MODEL_JSON",
        error: "AI returned malformed JSON that could not be parsed.",
      });
    }

    const schemaCheck =
      IntakeExtractionResponseSchema.safeParse(rawModelOutput);
    if (!schemaCheck.success) {
      return fallbackJson({
        status: 422,
        reasonCode: "SCHEMA_VALIDATION_FAILED",
        error: "AI output failed strict schema bounds or contained extra keys.",
      });
    }

    const reconciled = reconcileIntakeCatalogIds(
      schemaCheck.data,
      catalog.models
    );

    return NextResponse.json(
      {
        ok: true,
        fallbackToManual: false,
        workloads: reconciled.workloads,
        remappedCount: reconciled.remappedCount,
        unknownIdsDropped: reconciled.unknownIdsDropped,
      },
      { status: 200 }
    );
  } catch {
    console.error("POST /api/intake unexpected error");
    return fallbackJson({
      status: 500,
      reasonCode: "INTERNAL_ERROR",
      error: "Unexpected error during AI extraction.",
    });
  }
}
