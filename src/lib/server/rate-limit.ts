import { createHash } from "node:crypto";

export interface RateLimitResult {
  allowed: boolean;
  currentCount: number;
  resetAt: string;
  retryAfterSeconds: number;
  usedFallbackBucket?: boolean;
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

/**
 * Derives client IP ONLY from Vercel's trusted edge-injected header (`x-vercel-forwarded-for`).
 * Never trusts client-spoofable headers such as `x-forwarded-for` or `x-real-ip`.
 */
export function extractTrustedClientIp(headers: Headers): {
  ip: string | null;
  isFallbackBucket: boolean;
} {
  const vercelForwarded = headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    if (first && first.length <= 64) {
      return { ip: first, isFallbackBucket: false };
    }
  }
  return { ip: null, isFallbackBucket: true };
}

export function hashRateLimitKey(rawKey: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${rawKey}`).digest("hex");
}

function requireIpHashSalt(): string {
  const salt = process.env.IP_HASH_SALT?.trim();
  if (!salt) {
    throw new Error(
      "Missing server environment variable: IP_HASH_SALT is required for rate limiting."
    );
  }
  return salt;
}

function getSupabaseServerConfig(): {
  url: string;
  serviceKey: string;
} {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Server rate limiter unavailable: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing."
    );
  }
  return { url: url.replace(/\/+$/, ""), serviceKey };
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
 * Enforces the serverless-safe Postgres-backed rate limit keyed by an arbitrary
 * hashed identifier (email hash, report ID hash, daily cap key). Fails closed.
 */
export async function enforceKeyedRateLimit(params: {
  key: string;
  routeKey: string;
  windowSeconds: number;
  maxRequests: number;
}): Promise<RateLimitResult> {
  const salt = requireIpHashSalt();
  const hashedKey = hashRateLimitKey(params.key, salt);

  if (customRateLimiterForTests) {
    return customRateLimiterForTests({
      ipHash: hashedKey,
      routeKey: params.routeKey,
      windowSeconds: params.windowSeconds,
      maxRequests: params.maxRequests,
    });
  }

  return postgresRpcRateLimit({
    ipHash: hashedKey,
    routeKey: params.routeKey,
    windowSeconds: params.windowSeconds,
    maxRequests: params.maxRequests,
  });
}

/**
 * Enforces Postgres-backed per-IP rate limit using strictly `x-vercel-forwarded-for`.
 * When no trusted IP header is present, routes traffic into a shared fallback bucket
 * with a stricter ceiling. Fails closed if `IP_HASH_SALT` or Postgres RPC is missing.
 */
export async function enforcePerIpRateLimit(
  request: Request,
  options: {
    routeKey: string;
    windowSeconds: number;
    maxRequests: number;
    fallbackMaxRequests?: number;
  }
): Promise<RateLimitResult> {
  const salt = requireIpHashSalt();
  const { ip, isFallbackBucket } = extractTrustedClientIp(request.headers);
  const effectiveMax = isFallbackBucket
    ? (options.fallbackMaxRequests ??
      Math.max(1, Math.floor(options.maxRequests / 4)))
    : options.maxRequests;

  const rawKey = isFallbackBucket
    ? "shared_fallback_bucket"
    : `ip:${ip}`;
  const ipHash = hashRateLimitKey(rawKey, salt);

  const res = customRateLimiterForTests
    ? await customRateLimiterForTests({
        ipHash,
        routeKey: options.routeKey,
        windowSeconds: options.windowSeconds,
        maxRequests: effectiveMax,
      })
    : await postgresRpcRateLimit({
        ipHash,
        routeKey: options.routeKey,
        windowSeconds: options.windowSeconds,
        maxRequests: effectiveMax,
      });

  return {
    ...res,
    usedFallbackBucket: isFallbackBucket,
  };
}

// Coarse in-memory fallback limiter used ONLY by the optional stateless /api/calculate route.
const inMemoryBuckets = new Map<string, { count: number; expiresAt: number }>();

export function resetInMemoryRateLimiterForTests(): void {
  inMemoryBuckets.clear();
}

export function checkCoarseInMemoryRateLimit(
  request: Request,
  options: {
    routeKey: string;
    windowSeconds: number;
    maxRequests: number;
  }
): RateLimitResult {
  const { ip, isFallbackBucket } = extractTrustedClientIp(request.headers);
  const bucketKey = `${options.routeKey}:${isFallbackBucket ? "shared" : ip}`;
  const now = Date.now();
  const windowMs = options.windowSeconds * 1000;
  const existing = inMemoryBuckets.get(bucketKey);

  if (!existing || existing.expiresAt <= now) {
    const expiresAt = now + windowMs;
    inMemoryBuckets.set(bucketKey, { count: 1, expiresAt });
    return {
      allowed: true,
      currentCount: 1,
      resetAt: new Date(expiresAt).toISOString(),
      retryAfterSeconds: options.windowSeconds,
      usedFallbackBucket: isFallbackBucket,
    };
  }

  existing.count += 1;
  const limit = isFallbackBucket
    ? Math.max(2, Math.floor(options.maxRequests / 2))
    : options.maxRequests;
  return {
    allowed: existing.count <= limit,
    currentCount: existing.count,
    resetAt: new Date(existing.expiresAt).toISOString(),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
    usedFallbackBucket: isFallbackBucket,
  };
}
