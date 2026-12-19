import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getHealth } from "@/app/api/health/route";
import { setHealthDbPingForTests } from "@/lib/server/health";
import {
  createSupabaseAdminClient,
  getSupabaseAdminConfig,
} from "@/lib/supabase/admin";

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe("Supabase admin client — lazy env validation, client safety & health booleans", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setHealthDbPingForTests(null);
  });

  it("throws a clear error naming SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL when URL is missing (never prints secrets)", () => {
    const canarySecret = "sb_secret_canary_never_print_12345";
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", canarySecret);

    expect(() => getSupabaseAdminConfig()).toThrow(/SUPABASE_URL/);
    expect(() => createSupabaseAdminClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    try {
      createSupabaseAdminClient();
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain(canarySecret);
    }
  });

  it("throws a clear error naming SUPABASE_SERVICE_ROLE_KEY when secret key is missing (never prints URL)", () => {
    const canaryUrl = "https://canaryprojectref.supabase.co";
    vi.stubEnv("SUPABASE_URL", canaryUrl);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    expect(() => getSupabaseAdminConfig()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(() => createSupabaseAdminClient()).toThrow(
      /SUPABASE_SERVICE_ROLE_KEY/
    );
    try {
      createSupabaseAdminClient();
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain("canaryprojectref");
    }
  });

  it("rejects malformed URLs without leaking the raw URL or secret key", () => {
    const malformedUrl = "not-a-valid-supabase-url-canary";
    const canarySecret = "sb_secret_do_not_expose_999";
    vi.stubEnv("SUPABASE_URL", malformedUrl);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", canarySecret);

    expect(() => getSupabaseAdminConfig()).toThrow(/Invalid Supabase URL/);
    try {
      createSupabaseAdminClient();
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain(malformedUrl);
      expect(msg).not.toContain(canarySecret);
    }
  });

  it("creates a server-only Supabase client lazily when both URL and SUPABASE_SERVICE_ROLE_KEY (or sb_secret_ key) are present", () => {
    vi.stubEnv("SUPABASE_URL", "https://example-project.supabase.co/");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_example_test_key");

    const cfg = getSupabaseAdminConfig();
    expect(cfg).toEqual({
      url: "https://example-project.supabase.co",
      serviceRoleKey: "sb_secret_example_test_key",
    });

    const client = createSupabaseAdminClient();
    expect(client).toBeDefined();
    expect(typeof client.from).toBe("function");
    expect(typeof client.rpc).toBe("function");

    // Also verifies fallback to NEXT_PUBLIC_SUPABASE_URL when SUPABASE_URL is unset
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://public-url.supabase.co");
    expect(getSupabaseAdminConfig().url).toBe("https://public-url.supabase.co");
    expect(typeof createSupabaseAdminClient().from).toBe("function");
  });

  it("enforces server-only marker on admin.ts, forbids NEXT_PUBLIC_* containing SECRET or SERVICE, and forbids admin imports in 'use client' files", () => {
    const repoRoot = process.cwd();
    const adminSource = readFileSync(
      path.join(repoRoot, "src", "lib", "supabase", "admin.ts"),
      "utf8"
    );
    expect(adminSource).toMatch(/^import ["']server-only["'];/m);
    expect(adminSource).toContain("SUPABASE_SERVICE_ROLE_KEY");

    const nextPublicVarRegex = /\bNEXT_PUBLIC_[A-Z0-9_]+\b/g;

    const envExample = readFileSync(path.join(repoRoot, ".env.example"), "utf8");
    const envPublicMatches = envExample.match(nextPublicVarRegex) ?? [];
    for (const varName of envPublicMatches) {
      expect(varName).not.toMatch(/SECRET|SERVICE/);
    }

    const srcFiles = collectFilesRecursive(path.join(repoRoot, "src"));
    for (const filePath of srcFiles) {
      const content = readFileSync(filePath, "utf8");
      const srcPublicMatches = content.match(nextPublicVarRegex) ?? [];
      for (const varName of srcPublicMatches) {
        expect(varName, `Unsafe NEXT_PUBLIC_ var in ${filePath}`).not.toMatch(
          /SECRET|SERVICE/
        );
      }

      const trimmed = content.trimStart();
      const isClientComponent =
        trimmed.startsWith('"use client"') || trimmed.startsWith("'use client'");
      if (isClientComponent) {
        expect(
          content,
          `Client component ${filePath} must not import Supabase admin client`
        ).not.toMatch(/supabase\/admin/);
        expect(
          content,
          `Client component ${filePath} must not import server-only`
        ).not.toMatch(/["']server-only["']/);
        expect(
          content,
          `Client component ${filePath} must not reference SUPABASE_SERVICE_ROLE_KEY`
        ).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      }
    }
  });

  it("GET /api/health reports booleans for all four Supabase variables with zero secret values or hostnames", async () => {
    vi.stubEnv("SUPABASE_URL", "https://privatehost123.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_health_canary_key");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_URL",
      "https://publichost456.supabase.co"
    );
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_canary_key");
    vi.stubEnv("IP_HASH_SALT", "salt-health-canary");
    setHealthDbPingForTests(async () => true);

    const res = await getHealth();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      dbReachable: boolean;
      envConfigured: Record<string, boolean>;
    };

    expect(json.ok).toBe(true);
    expect(json.dbReachable).toBe(true);
    expect(json.envConfigured.supabaseUrl).toBe(true);
    expect(json.envConfigured.supabaseServiceRoleKey).toBe(true);
    expect(json.envConfigured.nextPublicSupabaseUrl).toBe(true);
    expect(json.envConfigured.nextPublicSupabaseAnonKey).toBe(true);

    const serialized = JSON.stringify(json);
    expect(serialized).not.toContain("privatehost123");
    expect(serialized).not.toContain("publichost456");
    expect(serialized).not.toContain("sb_secret_health_canary_key");
    expect(serialized).not.toContain("sb_publishable_canary_key");
    expect(serialized).not.toContain("salt-health-canary");

    // Verify false booleans cleanly when public/server vars are empty
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const partialRes = await getHealth();
    const partialJson = (await partialRes.json()) as {
      envConfigured: Record<string, boolean>;
    };
    expect(partialJson.envConfigured.nextPublicSupabaseUrl).toBe(false);
    expect(partialJson.envConfigured.nextPublicSupabaseAnonKey).toBe(false);
  });
});
