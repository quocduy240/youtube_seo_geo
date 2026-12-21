import { Hono, type Context } from 'hono';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import {
  createEdgeCachedResponse,
  isEtagMatch,
  matchEdgeCache,
  writeEdgeCache,
} from '../../core/edge-cache';
import { enforceKvIpRateLimit } from '../../core/edge-security';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { auditArticle } from '../../domain/article/ArticleAuditor';
import { D1ArticleRepository } from '../../infrastructure/article/D1ArticleRepository';
import { createDefaultExportRegistry } from '../../modules/export/application/run-export.usecase';
import { D1ChannelRepository, D1IngestJobRepository } from '../../modules/ingest/infrastructure/d1-job.repo';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import {
  generateLlmsTxt,
  generateSitemapXml,
} from '../../modules/seo-geo/application/geo-generator.usecase';
import {
  generateRobotsTxt,
  renderVideoSeoHtmlPage,
} from '../../modules/seo-geo/application/video-ssr.renderer';

const PUBLIC_R2_PREFIXES = ['uploads/', 'exports/', 'og/'] as const;
const SAFE_R2_KEY_REGEX = /^[a-zA-Z0-9._/-]{1,200}$/;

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
 * Registers public read-only API, single-request Bootstrap, Edge-SSR `/video/:slug`,
 * GEO (`/llms.txt`, `/sitemap.xml`, `/robots.txt`), and Edge-cached R2 proxy routes.
 */
export function registerPublicRoutes(
  app: Hono<WorkerBindings>,
  options?: { isAuthInitialized?: (env: WorkerBindings['Bindings']) => boolean },
): void {
  const exportRegistry = createDefaultExportRegistry();

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      data: {
        service: 'ytseogep',
        siteUrl: resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
        environment: c.env.ENVIRONMENT ?? 'production',
        adminEmail: c.env.ALLOWED_ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL,
        bindings: {
          db: Boolean(c.env.DB),
          kv: Boolean(resolveKvBinding(c.env)),
          r2: Boolean(resolveR2Binding(c.env)),
          geminiConfigured: Boolean(c.env.GEMINI_API_KEY),
        },
      },
    });
  });

  app.get('/api/auth/status', (c) => {
    const initialized = options?.isAuthInitialized
      ? options.isAuthInitialized(c.env)
      : Boolean(c.env.ADMIN_TOKEN?.trim() || c.env.CF_ACCESS_AUD?.trim());
    return c.json({
      ok: true,
      data: {
        initialized,
        adminEmail: c.env.ALLOWED_ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL,
        environment: c.env.ENVIRONMENT ?? 'production',
      },
    });
  });

  app.get('/api/export/formats', (c) => {
    c.header('Cache-Control', 'public, max-age=600, s-maxage=3600');
    return c.json({
      ok: true,
      data: exportRegistry.listMetadata(),
    });
  });

  app.get('/api/v1/bootstrap', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const initialized = options?.isAuthInitialized
      ? options.isAuthInitialized(c.env)
      : Boolean(c.env.ADMIN_TOKEN?.trim() || c.env.CF_ACCESS_AUD?.trim());
    const authStatus = {
      initialized,
      adminEmail: c.env.ALLOWED_ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL,
      environment: c.env.ENVIRONMENT ?? 'production',
    };
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;

    let cachedData = cache
      ? await cache.getBootstrap<{
          videos: unknown[];
          totalVideos: number;
          channels: unknown[];
          jobs: unknown[];
        }>()
      : null;

    if (!cachedData) {
      const videoRepo = new D1VideoRepository(c.env.DB);
      const channelRepo = new D1ChannelRepository(c.env.DB);
      const jobRepo = new D1IngestJobRepository(c.env.DB);
      const [videoPage, channels, jobs] = await Promise.all([
        videoRepo.searchSummaries({ page: 1, limit: 24 }),
        channelRepo.listAll(),
        jobRepo.listRecent(10),
      ]);
      cachedData = {
        videos: videoPage.items,
        totalVideos: videoPage.total,
        channels,
        jobs,
      };
      if (cache) {
        const writeTask = cache.setBootstrap(cachedData).catch(() => undefined);
        const ctx = getSafeCtx(c);
        if (ctx?.waitUntil) ctx.waitUntil(writeTask);
        else await writeTask;
      }
    }

    const body = JSON.stringify({
      ok: true,
      data: {
        siteUrl,
        authStatus,
        videos: cachedData.videos,
        totalVideos: cachedData.totalVideos,
        channels: cachedData.channels,
        jobs: cachedData.jobs,
        exportFormats: exportRegistry.listMetadata(),
      },
      meta: { cached: Boolean(cache) },
    });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body,
      contentType: 'application/json; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 30,
        edgeTtlSeconds: 180,
        staleWhileRevalidateSeconds: 600,
      },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/videos', async (c) => {
    const query = c.req.query('q')?.trim() || undefined;
    const category = c.req.query('category')?.trim() || undefined;
    const speaker = c.req.query('speaker')?.trim() || undefined;
    const channelId = c.req.query('channelId')?.trim() || undefined;
    const page = Number.parseInt(c.req.query('page') ?? '1', 10) || 1;
    const limit = Number.parseInt(c.req.query('limit') ?? '20', 10) || 20;

    if (query) {
      await enforceKvIpRateLimit(resolveKvBinding(c.env), c.req.raw, {
        scope: 'public-search',
        maxRequests: 120,
        windowSeconds: 60,
      });
    } else {
      const edgeHit = await matchEdgeCache(c.req.raw);
      if (edgeHit) return edgeHit;
    }

    const repo = new D1VideoRepository(c.env.DB);
    const result = await repo.searchSummaries({
      query,
      category,
      speaker,
      channelId,
      page,
      limit,
    });

    const body = JSON.stringify({
      ok: true,
      data: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
    });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body,
      contentType: 'application/json; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: query ? 15 : 30,
        edgeTtlSeconds: query ? 60 : 180,
        staleWhileRevalidateSeconds: 300,
      },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/videos/:slug', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const slug = c.req.param('slug').trim();
    if (!slug) {
      throw new ValidationError('Missing video slug');
    }

    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    if (cache) {
      const cached = await cache.getVideoBySlug(slug);
      if (cached) {
        return createEdgeCachedResponse({
          request: c.req.raw,
          body: JSON.stringify({ ok: true, data: cached, meta: { cached: true } }),
          contentType: 'application/json; charset=utf-8',
          cacheOptions: {
            browserTtlSeconds: 120,
            edgeTtlSeconds: 600,
            staleWhileRevalidateSeconds: 1800,
          },
          ctx: getSafeCtx(c),
        });
      }
    }

    const repo = new D1VideoRepository(c.env.DB);
    const video = (await repo.findBySlug(slug)) ?? (await repo.findById(slug));
    if (!video) {
      throw new NotFoundError('Không tìm thấy video trong kho tri thức');
    }

    if (cache) {
      const writeTask = cache.setVideoBySlug(video).catch(() => undefined);
      const ctx = getSafeCtx(c);
      if (ctx?.waitUntil) ctx.waitUntil(writeTask);
      else await writeTask;
    }

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({ ok: true, data: video, meta: { cached: false } }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 120,
        edgeTtlSeconds: 600,
        staleWhileRevalidateSeconds: 1800,
      },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/video/:slug', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const slug = c.req.param('slug').trim();
    if (!slug) {
      throw new ValidationError('Missing video slug');
    }

    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    let video = cache ? await cache.getVideoBySlug(slug) : null;
    if (!video) {
      const repo = new D1VideoRepository(c.env.DB);
      video = (await repo.findBySlug(slug)) ?? (await repo.findById(slug));
      if (!video) {
        return c.text('Không tìm thấy video trong kho tri thức', 404);
      }
      if (cache) {
        const writeTask = cache.setVideoBySlug(video).catch(() => undefined);
        const ctx = getSafeCtx(c);
        if (ctx?.waitUntil) ctx.waitUntil(writeTask);
        else await writeTask;
      }
    }

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const html = renderVideoSeoHtmlPage(video, siteUrl);
    return createEdgeCachedResponse({
      request: c.req.raw,
      body: html,
      contentType: 'text/html; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 300,
        edgeTtlSeconds: 1800,
        staleWhileRevalidateSeconds: 3600,
      },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/channels', async (c) => {
    const channelRepo = new D1ChannelRepository(c.env.DB);
    const channels = await channelRepo.listAll();
    return c.json({ ok: true, data: channels });
  });

  app.get('/api/jobs', async (c) => {
    const jobRepo = new D1IngestJobRepository(c.env.DB);
    const limit = Number.parseInt(c.req.query('limit') ?? '20', 10) || 20;
    const jobs = await jobRepo.listRecent(limit);
    return c.json({ ok: true, data: jobs });
  });

  app.get('/api/jobs/:id', async (c) => {
    const id = c.req.param('id').trim();
    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    if (cache) {
      const cached = await cache.getJobStatus(id);
      if (cached) {
        return c.json({ ok: true, data: cached, meta: { cached: true } });
      }
    }

    const jobRepo = new D1IngestJobRepository(c.env.DB);
    const job = await jobRepo.findById(id);
    if (!job) {
      throw new NotFoundError('Không tìm thấy tiến trình thu thập');
    }
    return c.json({ ok: true, data: job, meta: { cached: false } });
  });

  const handleLlms = async (c: Context<WorkerBindings>, full: boolean) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    let content = cache ? await cache.getLlmsTxt(full) : null;

    if (!content) {
      const repo = new D1VideoRepository(c.env.DB);
      const videos = await repo.listAllForGeo(500);
      const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
      content = generateLlmsTxt(videos, siteUrl, full);
      if (cache) {
        const writeTask = cache.setLlmsTxt(content, full).catch(() => undefined);
        const ctx = getSafeCtx(c);
        if (ctx?.waitUntil) ctx.waitUntil(writeTask);
        else await writeTask;
      }
    }

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: content,
      contentType: 'text/plain; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 300,
        edgeTtlSeconds: 1800,
        staleWhileRevalidateSeconds: 3600,
      },
      ctx: getSafeCtx(c),
    });
  };

  app.get('/llms.txt', (c) => handleLlms(c, false));
  app.get('/llms-full.txt', (c) => handleLlms(c, true));

  app.get('/robots.txt', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    return createEdgeCachedResponse({
      request: c.req.raw,
      body: generateRobotsTxt(siteUrl),
      contentType: 'text/plain; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 3600,
        edgeTtlSeconds: 86400,
        staleWhileRevalidateSeconds: 86400,
      },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/sitemap.xml', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    let xml = cache ? await cache.getSitemapXml() : null;

    if (!xml) {
      const repo = new D1VideoRepository(c.env.DB);
      const articleRepo = new D1ArticleRepository(c.env.DB);
      const [videos, latestArticles] = await Promise.all([
        repo.listAllForGeo(500),
        articleRepo.list(200).catch(() => []),
      ]);
      const publishedArticles = latestArticles
        .filter((item) => auditArticle(item.article).publishable)
        .map((item) => ({ slug: item.article.slug, updatedAt: item.article.updatedAt }));
      const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
      xml = generateSitemapXml(videos, siteUrl, publishedArticles);
      if (cache) {
        const writeTask = cache.setSitemapXml(xml).catch(() => undefined);
        const ctx = getSafeCtx(c);
        if (ctx?.waitUntil) ctx.waitUntil(writeTask);
        else await writeTask;
      }
    }
    return createEdgeCachedResponse({
      request: c.req.raw,
      body: xml,
      contentType: 'application/xml; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 300, edgeTtlSeconds: 1800, staleWhileRevalidateSeconds: 3600 },
      ctx: getSafeCtx(c),
    });
  });

  const handleR2File = async (c: Context<WorkerBindings>, headOnly: boolean) => {
    const key = (c.req.param('key') ?? '').trim();
    if (!SAFE_R2_KEY_REGEX.test(key) || key.includes('..')) {
      throw new ValidationError('Invalid file key');
    }
    if (!PUBLIC_R2_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      throw new NotFoundError('Không tìm thấy tệp trên R2');
    }

    if (!headOnly) {
      const edgeHit = await matchEdgeCache(c.req.raw);
      if (edgeHit) return edgeHit;
    }

    const r2 = resolveR2Binding(c.env);
    if (!r2) {
      throw new NotFoundError('R2 storage binding is not configured');
    }

    const object = await r2.get(key);
    if (!object) {
      throw new NotFoundError('Không tìm thấy tệp trên R2');
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers as never);
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/octet-stream');
    }
    headers.set('ETag', object.httpEtag);
    headers.set('Accept-Ranges', 'bytes');
    if (typeof object.size === 'number') headers.set('Content-Length', String(object.size));
    const isImmutableUpload = key.startsWith('uploads/');
    headers.set(
      'Cache-Control',
      isImmutableUpload
        ? 'public, max-age=31536000, s-maxage=31536000, immutable'
        : 'public, max-age=86400, s-maxage=604800',
    );
    headers.set('X-Edge-Cache', 'MISS');
    if (isEtagMatch(c.req.header('If-None-Match') ?? null, object.httpEtag)) {
      headers.set('X-Edge-Cache', 'REVALIDATED');
      return new Response(null, { status: 304, headers });
    }
    if (headOnly) return new Response(null, { status: 200, headers });
    const response = new Response(object.body as BodyInit, { status: 200, headers });
    writeEdgeCache(c.req.raw, response, getSafeCtx(c));
    return response;
  };

  app.get('/api/files/:key{.+}', (c) => handleR2File(c, false));
  app.on('HEAD', '/api/files/:key{.+}', (c) => handleR2File(c, true));
}
