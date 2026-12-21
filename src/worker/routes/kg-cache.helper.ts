import type { Context } from 'hono';
import { resolveKvBinding } from '../../core/config';
import {
  createEdgeCachedResponse,
  matchEdgeCache,
  type EdgeCacheOptions,
} from '../../core/edge-cache';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';

export type KgArtifactKey =
  | 'schema'
  | 'llms_compact'
  | 'llms_full'
  | 'gap_matrix'
  | 'coverage';

function getSafeCtx(c: Context<WorkerBindings>): WorkerExecutionContext | undefined {
  try {
    return c.executionCtx as unknown as WorkerExecutionContext;
  } catch {
    return undefined;
  }
}

/**
 * Multi-tier Cloudflare read-through helper for Knowledge Graph & Compiler routes:
 * L1 Edge Cache (`caches.default`) -> L2 Global KV (`v3:kg:*`) -> L3 D1 compute + async write-back.
 */
export async function serveKgWithKvL2(params: {
  c: Context<WorkerBindings>;
  artifactKey: KgArtifactKey;
  contentType: string;
  cacheOptions: EdgeCacheOptions;
  computeBody: () => Promise<string>;
}): Promise<Response> {
  const edgeHit = await matchEdgeCache(params.c.req.raw);
  if (edgeHit) {
    return edgeHit;
  }

  const kv = resolveKvBinding(params.c.env);
  const kvCache = kv ? new KVVideoCache(kv) : null;
  let body = kvCache ? await kvCache.getKgArtifact(params.artifactKey) : null;
  const kvStatus = body ? 'HIT' : 'MISS';

  if (!body) {
    body = await params.computeBody();
    if (kvCache) {
      const writeTask = kvCache.setKgArtifact(params.artifactKey, body).catch(() => undefined);
      const ctx = getSafeCtx(params.c);
      if (ctx?.waitUntil) {
        ctx.waitUntil(writeTask);
      } else {
        await writeTask;
      }
    }
  }

  return createEdgeCachedResponse({
    request: params.c.req.raw,
    body,
    contentType: params.contentType,
    cacheOptions: params.cacheOptions,
    extraHeaders: { 'X-KV-Cache': kvStatus },
    ctx: getSafeCtx(params.c),
  });
}
