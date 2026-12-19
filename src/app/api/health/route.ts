import { NextResponse } from "next/server";
import { pingSupabaseHealth } from "@/lib/server/health";

export const dynamic = "force-dynamic";

/**
 * Health check returning booleans ONLY.
 * Never returns secret values, env var contents, hostnames, or raw error stacks.
 */
export async function GET() {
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

  const ok =
    dbReachable &&
    envConfigured.supabaseUrl &&
    envConfigured.supabaseServiceRoleKey &&
    envConfigured.ipHashSalt;

  return NextResponse.json(
    {
      ok,
      dbReachable,
      envConfigured,
    },
    { status: ok ? 200 : 503 }
  );
}
