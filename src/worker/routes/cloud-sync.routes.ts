import { Hono, type Context } from 'hono';
import { requireAdminAuth } from '../../core/auth.middleware';
import { buildR2Key, DEFAULT_PUBLIC_SITE_URL, resolveR2Binding } from '../../core/config';
import { purgeEdgeCachePaths } from '../../core/edge-cache';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import {
  createCloudflareD1BackupToR2,
  importCloudflareDataset,
  warmCloudflareKvCache,
  type CloudImportPayload,
} from '../../modules/knowledge/application/cloud-sync.service';

export { warmCloudflareKvCache };

const SYNC_EDGE_PURGE_PATHS = [
  '/api/v1/bootstrap',
  '/api/videos',
  '/api/v1/entities',
  '/api/v1/atoms',
  '/api/v1/briefs',
  '/api/v1/knowledge/schema',
  '/api/v1/knowledge/llms',
  '/api/v1/knowledge/gap-matrix',
  '/api/v1/knowledge/coverage',
  '/llms.txt',
  '/llms-full.txt',
  '/sitemap.xml',
];

function resolveSiteUrl(envSiteUrl: string | undefined, requestUrl: string): string {
  if (envSiteUrl && envSiteUrl.trim()) {
    return envSiteUrl.trim().replace(/\/+$/, '');
  }
  const parsed = new URL(requestUrl);
  return parsed.host ? `${parsed.protocol}//${parsed.host}` : DEFAULT_PUBLIC_SITE_URL;
}

function getSafeCtx(c: Context<WorkerBindings>): WorkerExecutionContext | undefined {
  try {
    return c.executionCtx as unknown as WorkerExecutionContext;
  } catch {
    return undefined;
  }
}

/**
 * Registers Admin-only Cloudflare Infrastructure Sync, Migration, Backup & Warmup routes:
 * - `POST /api/v1/cloud/warmup`  -> Pre-warm all KV `v3:` caches directly from D1
 * - `POST /api/v1/cloud/backup`  -> Full D1 snapshot archived into R2 (`backups/*.json`)
 * - `POST /api/v1/cloud/import`  -> Idempotent bulk migration into D1 + R2 + KV
 */
export function registerCloudSyncRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminGuard = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  app.post('/api/v1/cloud/warmup', adminGuard, async (c) => {
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const summary = await warmCloudflareKvCache(c.env, siteUrl);
    purgeEdgeCachePaths(siteUrl, SYNC_EDGE_PURGE_PATHS, getSafeCtx(c));
    return c.json({ ok: true, data: summary });
  });

  app.post('/api/v1/cloud/backup', adminGuard, async (c) => {
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const summary = await createCloudflareD1BackupToR2(c.env, siteUrl);
    return c.json({ ok: true, data: summary }, 201);
  });

  app.get('/api/v1/cloud/backup/:snapshotId', adminGuard, async (c) => {
    const snapshotId = (c.req.param('snapshotId') ?? '').trim();
    if (!/^[a-zA-Z0-9._-]{4,120}$/.test(snapshotId)) {
      throw new ValidationError('Mã bản sao lưu không hợp lệ');
    }
    const object = await resolveR2Binding(c.env)?.get(buildR2Key.backup(snapshotId));
    if (!object) {
      throw new NotFoundError('Không tìm thấy bản sao lưu');
    }
    const body = await object.text();
    return new Response(body, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${snapshotId}.json"`,
        'Content-Length': String(new TextEncoder().encode(body).byteLength),
        'Cache-Control': 'no-store',
      },
    });
  });

  app.post('/api/v1/cloud/import', adminGuard, async (c) => {
    const rawBody = (await c.req.json().catch(() => null)) as
      | (CloudImportPayload & { data?: CloudImportPayload })
      | null;
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const result = await importCloudflareDataset(c.env, siteUrl, rawBody);
    purgeEdgeCachePaths(siteUrl, SYNC_EDGE_PURGE_PATHS, getSafeCtx(c));
    return c.json({ ok: true, data: result }, 201);
  });
}
