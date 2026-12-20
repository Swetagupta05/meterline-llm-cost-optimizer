import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SupabaseAdminConfig {
  url: string;
  serviceRoleKey: string;
}

export type SupabaseAdminClientFactory = () => SupabaseClient;

let customAdminClientFactoryForTests: SupabaseAdminClientFactory | null = null;

/**
 * Test-only injection hook for substituting a mocked SupabaseClient without
 * altering lazy production env validation or hitting live Supabase.
 */
export function setSupabaseAdminClientForTests(
  factory: SupabaseAdminClientFactory | null
): void {
  customAdminClientFactoryForTests = factory;
}

/**
 * Resolves and validates Supabase admin configuration lazily at first use
 * (never at module import so `next build` succeeds without runtime env vars).
 *
 * Keep `SUPABASE_SERVICE_ROLE_KEY` as the canonical server-only variable name;
 * Supabase's newer secret keys (`sb_secret_...`) go in this same variable.
 * Never print or include env values in thrown error messages.
 */
export function getSupabaseAdminConfig(): SupabaseAdminConfig {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    "";

  if (!url) {
    throw new Error(
      "Missing Supabase environment variable: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is required to create the Supabase admin client."
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(
      "Invalid Supabase URL in SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL: expected a valid http(s) URL."
    );
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error(
      "Invalid Supabase URL protocol in SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL: expected http or https."
    );
  }

  // Supabase's newer secret keys (`sb_secret_...`) and legacy service_role JWTs
  // both use SUPABASE_SERVICE_ROLE_KEY.
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!serviceRoleKey) {
    throw new Error(
      "Missing server environment variable: SUPABASE_SERVICE_ROLE_KEY is required to create the Supabase admin client."
    );
  }

  return {
    url: url.replace(/\/+$/, ""),
    serviceRoleKey,
  };
}

/**
 * Creates a server-only Supabase admin client using `SUPABASE_SERVICE_ROLE_KEY`.
 * Only call inside server-side routes, scripts, or Server Components.
 * Never import this module from any Client Component (`"use client"`).
 */
export function createSupabaseAdminClient(): SupabaseClient {
  if (customAdminClientFactoryForTests) {
    return customAdminClientFactoryForTests();
  }
  const { url, serviceRoleKey } = getSupabaseAdminConfig();
  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
