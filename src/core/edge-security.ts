import type { KVNamespace } from '@cloudflare/workers-types';
import { buildKvKey } from './config';
import { RateLimitError } from './errors';

export interface EdgeRateLimitRule {
  scope: string;
  maxRequests: number;
  windowSeconds: number;
}

/**
 * Extracts the client IP address from Cloudflare's trusted `CF-Connecting-IP` header,
 * falling back to `X-Forwarded-For` in local/dev environments.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) {
    return cfIp;
  }
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  return forwarded || 'local-client';
}

/**
 * Applies hardened security response headers optimized for Cloudflare Edge delivery.
 */
export function applyEdgeSecurityHeaders(headers: Headers, isHttps: boolean): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  );
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

/**
 * Enforces a lightweight fixed-window IP rate limit backed by Cloudflare KV.
 * Fails open only if KV is absent; throws `RateLimitError` (429) when limit is exceeded.
 */
export async function enforceKvIpRateLimit(
  kv: KVNamespace | undefined,
  request: Request,
  rule: EdgeRateLimitRule,
): Promise<{ remaining: number; limit: number; resetSeconds: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(nowSec / rule.windowSeconds);
  const resetSeconds = (bucket + 1) * rule.windowSeconds - nowSec;

  if (!kv) {
    return {
      remaining: rule.maxRequests,
      limit: rule.maxRequests,
      resetSeconds,
    };
  }

  const clientIp = getClientIp(request);
  const key = buildKvKey.rateLimit(`${rule.scope}-${bucket}`, clientIp);
  const currentRaw = await kv.get(key);
  const currentCount = currentRaw ? Number.parseInt(currentRaw, 10) || 0 : 0;

  if (currentCount >= rule.maxRequests) {
    throw new RateLimitError(
      `Quá nhiều yêu cầu từ địa chỉ IP hiện tại. Vui lòng thử lại sau ${resetSeconds} giây.`,
      { scope: rule.scope, retryAfterSeconds: resetSeconds },
    );
  }

  await kv.put(key, String(currentCount + 1), {
    expirationTtl: Math.max(60, rule.windowSeconds + 10),
  });

  return {
    remaining: Math.max(0, rule.maxRequests - (currentCount + 1)),
    limit: rule.maxRequests,
    resetSeconds,
  };
}
