import { NextResponse } from "next/server";
import { pingSupabaseHealth } from "@/lib/server/health";
import {
  attachRequestId,
  createRequestId,
  logServerEvent,
} from "@/lib/server/logger";

export const dynamic = "force-dynamic";

/**
 * Health check returning operational booleans & safe readiness states ONLY.
 * Distinguishes basic app process availability (`appReady`) from dependency readiness (`status`).
 * Never returns secret values, env var contents, hostnames, or raw error stacks.
 */
export async function GET() {
  const startedAt = performance.now();
  const requestId = createRequestId();

  const envConfigured = {
    supabaseUrl: Boolean(process.env.SUPABASE_URL?.trim()),
    supabaseServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    nextPublicSupabaseUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()),
    nextPublicSupabaseAnonKey: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    ),
    ipHashSalt: Boolean(process.env.IP_HASH_SALT?.trim()),
    openrouterApiKey: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    openrouterIntakeModel: Boolean(process.env.OPENROUTER_INTAKE_MODEL?.trim()),
    resendApiKey: Boolean(process.env.RESEND_API_KEY?.trim()),
    emailFrom: Boolean(process.env.EMAIL_FROM?.trim()),
  };

  const dbReachable = await pingSupabaseHealth();
  const coreEnvConfigured =
    envConfigured.supabaseUrl &&
    envConfigured.supabaseServiceRoleKey &&
    envConfigured.ipHashSalt;

  const ok = dbReachable && coreEnvConfigured;
  const status = ok
    ? "ready"
    : !coreEnvConfigured
      ? "degraded_config"
      : "degraded_dependencies";

  const optionalIntegrations = {
    openrouterConfigured:
      envConfigured.openrouterApiKey && envConfigured.openrouterIntakeModel,
    resendConfigured: envConfigured.resendApiKey && envConfigured.emailFrom,
  };

  const httpStatus = ok ? 200 : 503;
  if (!ok) {
    logServerEvent({
      level: "warn",
      requestId,
      route: "/api/health",
      operation: "dependency_check",
      status: httpStatus,
      durationMs: performance.now() - startedAt,
      errorCategory: status,
    });
  }

  return attachRequestId(
    NextResponse.json(
      {
        ok,
        appReady: true,
        status,
        dbReachable,
        envConfigured,
        optionalIntegrations,
      },
      { status: httpStatus }
    ),
    requestId
  );
}
