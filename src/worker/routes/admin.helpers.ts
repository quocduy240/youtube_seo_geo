import type { Context } from 'hono';
import { DEFAULT_PUBLIC_SITE_URL } from '../../core/config';
import { purgeEdgeCachePaths } from '../../core/edge-cache';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';

export const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'svg',
  'pdf',
  'txt',
]);

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function resolveAdminSiteUrl(
  envSiteUrl: string | undefined,
  requestUrl: string,
): string {
  if (envSiteUrl && envSiteUrl.trim()) {
    return envSiteUrl.trim().replace(/\/+$/, '');
  }
  const parsed = new URL(requestUrl);
  return parsed.host ? `${parsed.protocol}//${parsed.host}` : DEFAULT_PUBLIC_SITE_URL;
}

export function extractVideoIdFallback(youtubeUrl: string, explicitId?: string): string {
  if (explicitId) return explicitId;
  try {
    const parsed = new URL(youtubeUrl);
    const v = parsed.searchParams.get('v');
    if (v) return v;
    const seg = parsed.pathname.split('/').filter(Boolean).pop();
    if (seg && seg.length === 11) return seg;
  } catch {
    // fallback below
  }
  return `vid_${crypto.randomUUID().slice(0, 8)}`;
}

export function purgePublicEdgeCaches(
  c: Context<WorkerBindings>,
  siteUrl: string,
  slugs: string[] = [],
): void {
  let ctx: WorkerExecutionContext | undefined;
  try {
    ctx = c.executionCtx as unknown as WorkerExecutionContext;
  } catch {
    ctx = undefined;
  }
  const paths = [
    '/api/v1/bootstrap',
    '/api/videos',
    '/llms.txt',
    '/llms-full.txt',
    '/sitemap.xml',
    ...slugs.flatMap((slug) => [
      `/api/videos/${encodeURIComponent(slug)}`,
      `/video/${encodeURIComponent(slug)}`,
    ]),
  ];
  purgeEdgeCachePaths(siteUrl, paths, ctx);
}
