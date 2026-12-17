import { createHash } from "node:crypto";

export interface RateLimitResult {
  allowed: boolean;
  currentCount: number;
  resetAt: string;
  retryAfterSeconds: number;
}

export type RateLimitCheckFn = (params: {
  ipHash: string;
  routeKey: string;
  windowSeconds: number;
  maxRequests: number;
}) => Promise<RateLimitResult>;

let customRateLimiterForTests: RateLimitCheckFn | null = null;

export function setRateLimiterForTests(fn: RateLimitCheckFn | null): void {
  customRateLimiterForTests = fn;
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

export function hashClientIp(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

function getSupabaseServerConfig(): {
  url: string;
  serviceKey: string;
  ipSalt: string;
} {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const ipSalt = process.env.IP_HASH_SALT?.trim();
  if (!url || !serviceKey || !ipSalt) {
    throw new Error(
      "Server rate limiter unavailable: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or IP_HASH_SALT is missing."
    );
  }
  return { url: url.replace(/\/+$/, ""), serviceKey, ipSalt };
}

async function postgresRpcRateLimit(params: {
  ipHash: string;
  routeKey: string;
  windowSeconds: number;
  maxRequests: number;
}): Promise<RateLimitResult> {
  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(
    `${url}/rest/v1/rpc/check_and_increment_rate_limit`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        p_ip_hash: params.ipHash,
        p_route_key: params.routeKey,
        p_window_seconds: params.windowSeconds,
        p_max_requests: params.maxRequests,
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(
      `Postgres rate-limit RPC failed with HTTP ${response.status}`
    );
  }

  const rows = (await response.json()) as Array<{
    allowed: boolean;
    current_count: number;
    reset_at: string;
  }>;
  const row = rows[0];
  if (!row) {
    throw new Error("Postgres rate-limit RPC returned empty result.");
  }

  const resetMs = Date.parse(row.reset_at);
  const retryAfterSeconds = Number.isFinite(resetMs)
    ? Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))
    : params.windowSeconds;

  return {
    allowed: row.allowed,
    currentCount: row.current_count,
    resetAt: row.reset_at,
    retryAfterSeconds,
  };
}

/**
 * Enforces the serverless-safe Postgres-backed per-IP rate limit.
 * Fails closed (throws RateLimitUnavailableError) whenever the limiter/DB is unavailable.
 */
export async function enforcePerIpRateLimit(
  request: Request,
  options: {
    routeKey: string;
    windowSeconds: number;
    maxRequests: number;
  }
): Promise<RateLimitResult> {
  const ip = extractClientIp(request.headers);
  const ipSalt = process.env.IP_HASH_SALT?.trim() || "test-ip-salt";

  if (customRateLimiterForTests) {
    return customRateLimiterForTests({
      ipHash: hashClientIp(ip, ipSalt),
      routeKey: options.routeKey,
      windowSeconds: options.windowSeconds,
      maxRequests: options.maxRequests,
    });
  }

  const cfg = getSupabaseServerConfig();
  return postgresRpcRateLimit({
    ipHash: hashClientIp(ip, cfg.ipSalt),
    routeKey: options.routeKey,
    windowSeconds: options.windowSeconds,
    maxRequests: options.maxRequests,
  });
}
