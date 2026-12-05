import type { AppEnv } from "../env";

export const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export function applySecurityHeaders(headers: Headers, requestUrl: URL, isDynamic: boolean): Headers {
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", CSP_HEADER);
  if (requestUrl.protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  if (isDynamic) {
    headers.set("Cache-Control", "no-store");
  }
  return headers;
}

export function jsonResponse(
  body: unknown,
  requestUrl: URL,
  init: ResponseInit = {},
): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  applySecurityHeaders(headers, requestUrl, true);
  return new Response(JSON.stringify(body), { ...init, headers });
}

export function verifyBrowserCsrf(request: Request, webOrigin: string): boolean {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== webOrigin) return false;
  const secFetchSite = request.headers.get("Sec-Fetch-Site");
  if (secFetchSite && secFetchSite !== "same-origin") return false;
  if (request.headers.get("X-Coffee-Chat-CSRF") !== "1") return false;
  return true;
}

export function clientIpKey(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp) return cfIp.trim().slice(0, 64);
  const forwarded = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : "local";
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

/**
 * Bounded fixed-window rate limiter persisted in D1 so limits are enforced
 * consistently across Cloudflare edge isolates and deterministic Miniflare tests.
 */
export async function checkRateLimit(
  env: AppEnv,
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  nowMs = Date.now(),
): Promise<RateLimitResult> {
  if (env.RATE_LIMIT_DISABLED === "true") {
    return { allowed: true, retryAfterSeconds: 0, remaining: limit };
  }
  const windowStart = Math.floor(nowMs / (windowSeconds * 1000)) * windowSeconds;
  const resetAt = windowStart + windowSeconds;
  const retryAfterSeconds = Math.max(1, resetAt - Math.floor(nowMs / 1000));

  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT (bucket) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`,
  )
    .bind(bucketKey, windowStart)
    .first<{ count: number }>();

  const count = row?.count ?? 1;
  return {
    allowed: count <= limit,
    retryAfterSeconds,
    remaining: Math.max(0, limit - count),
  };
}

export interface SafeLogRecord {
  request_id: string;
  route: string;
  method: string;
  status: number;
  auth_kind: "none" | "session" | "oauth" | "pat" | "legacy_writer" | "legacy_viewer";
  latency_ms: number;
  error_code?: string;
}

/**
 * Emits structured JSON logs strictly restricted to whitelisted metadata fields.
 * Bean text, raw tokens, OAuth codes, and secrets cannot be passed to this logger.
 */
export function logSafeEvent(record: SafeLogRecord): void {
  console.log(JSON.stringify({ service: "coffee-chat", ...record }));
}
