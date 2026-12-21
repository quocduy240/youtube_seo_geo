import type { WorkerExecutionContext } from './types';

export interface EdgeCacheOptions {
  /** Browser max-age in seconds. */
  browserTtlSeconds: number;
  /** Cloudflare CDN shared edge max-age in seconds. */
  edgeTtlSeconds: number;
  /** Stale-while-revalidate window in seconds. */
  staleWhileRevalidateSeconds?: number;
  /** Additional Vary headers (e.g., Accept-Encoding). */
  vary?: string;
}

/**
 * Safely returns Cloudflare's `caches.default` when running on Workers,
 * or `null` in Node.js preview/test environments without the Cache API.
 */
function getDefaultEdgeCache(): Cache | null {
  try {
    const globalCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return globalCaches?.default ?? null;
  } catch {
    return null;
  }
}

/**
 * Computes a deterministic Weak ETag (`W/"..."`) using Web Crypto SHA-256.
 */
export async function computeWeakEtag(payload: string | Uint8Array): Promise<string> {
  const bytes =
    typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const hashBytes = new Uint8Array(digest).slice(0, 10);
  const hex = Array.from(hashBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `W/"${hex}"`;
}

/**
 * Normalizes `If-None-Match` comparison supporting weak and strong ETags.
 */
export function isEtagMatch(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) {
    return false;
  }
  const normalizedTarget = etag.replace(/^W\//, '').trim();
  return ifNoneMatch
    .split(',')
    .map((part) => part.replace(/^W\//, '').trim())
    .some((candidate) => candidate === '*' || candidate === normalizedTarget);
}

/**
 * Builds a standardized Cloudflare Edge `Cache-Control` directive string.
 */
export function buildEdgeCacheControl(options: EdgeCacheOptions): string {
  const parts = [
    'public',
    `max-age=${Math.max(0, Math.floor(options.browserTtlSeconds))}`,
    `s-maxage=${Math.max(0, Math.floor(options.edgeTtlSeconds))}`,
  ];
  if (options.staleWhileRevalidateSeconds && options.staleWhileRevalidateSeconds > 0) {
    parts.push(
      `stale-while-revalidate=${Math.floor(options.staleWhileRevalidateSeconds)}`,
    );
  }
  return parts.join(', ');
}

/**
 * Builds a deterministic GET cache key Request for Cloudflare `caches.default`.
 */
function createEdgeCacheKey(requestUrl: string): Request {
  const parsed = new URL(requestUrl);
  parsed.hash = '';
  return new Request(parsed.toString(), { method: 'GET' });
}

/**
 * Attempts to serve a GET response directly from Cloudflare's PoP Edge Cache
 * with automatic `304 Not Modified` handling via `If-None-Match`.
 */
export async function matchEdgeCache(request: Request): Promise<Response | null> {
  if (request.method !== 'GET') {
    return null;
  }
  const cache = getDefaultEdgeCache();
  if (!cache) {
    return null;
  }

  try {
    const cached = await cache.match(createEdgeCacheKey(request.url));
    if (!cached) {
      return null;
    }

    const etag = cached.headers.get('ETag');
    const ifNoneMatch = request.headers.get('If-None-Match');
    if (etag && isEtagMatch(ifNoneMatch, etag)) {
      const headers = new Headers(cached.headers);
      headers.set('X-Edge-Cache', 'REVALIDATED');
      return new Response(null, { status: 304, headers });
    }

    const headers = new Headers(cached.headers);
    headers.set('X-Edge-Cache', 'HIT');
    return new Response(cached.body, {
      status: cached.status,
      statusText: cached.statusText,
      headers,
    });
  } catch {
    return null;
  }
}

/**
 * Stores a response in Cloudflare's PoP Edge Cache without blocking the client response
 * when an `ExecutionContext` (`ctx.waitUntil`) is available.
 */
export function writeEdgeCache(
  request: Request,
  response: Response,
  ctx?: WorkerExecutionContext,
): void {
  if (request.method !== 'GET' || response.status !== 200) {
    return;
  }
  const cache = getDefaultEdgeCache();
  if (!cache) {
    return;
  }

  const cacheKey = createEdgeCacheKey(request.url);
  const putTask = cache.put(cacheKey, response.clone()).catch(() => undefined);
  if (ctx?.waitUntil) {
    ctx.waitUntil(putTask);
  }
}

/**
 * Builds a text or JSON response decorated with Weak ETag, `304 Not Modified` support,
 * Cloudflare Edge `Cache-Control`, and background PoP cache population.
 */
export async function createEdgeCachedResponse(params: {
  request: Request;
  body: string;
  contentType: string;
  cacheOptions: EdgeCacheOptions;
  extraHeaders?: Record<string, string>;
  ctx?: WorkerExecutionContext;
}): Promise<Response> {
  const etag = await computeWeakEtag(params.body);
  const cacheControl = buildEdgeCacheControl(params.cacheOptions);
  const headers = new Headers(params.extraHeaders ?? {});
  headers.set('Content-Type', params.contentType);
  headers.set('Cache-Control', cacheControl);
  headers.set('ETag', etag);
  headers.set('X-Edge-Cache', 'MISS');
  if (params.cacheOptions.vary) {
    headers.set('Vary', params.cacheOptions.vary);
  }

  const ifNoneMatch = params.request.headers.get('If-None-Match');
  if (isEtagMatch(ifNoneMatch, etag)) {
    headers.set('X-Edge-Cache', 'REVALIDATED');
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(params.body, { status: 200, headers });
  writeEdgeCache(params.request, response, params.ctx);
  return response;
}

/**
 * Purges specific public URLs from the current Cloudflare PoP Edge Cache asynchronously.
 */
export function purgeEdgeCachePaths(
  baseUrl: string,
  paths: readonly string[],
  ctx?: WorkerExecutionContext,
): void {
  const cache = getDefaultEdgeCache();
  if (!cache || paths.length === 0) {
    return;
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const tasks = paths.map((path) => {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return cache.delete(createEdgeCacheKey(`${normalizedBase}${normalizedPath}`)).catch(() => false);
  });

  const all = Promise.all(tasks).then(() => undefined);
  if (ctx?.waitUntil) {
    ctx.waitUntil(all);
  }
}
