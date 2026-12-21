import { Hono, type Context } from 'hono';
import {
  DEFAULT_ADMIN_EMAIL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { WorkerBindings } from '../../core/types';
import { createDefaultExportRegistry } from '../../modules/export/application/run-export.usecase';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from '../../modules/ingest/infrastructure/d1-job.repo';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import {
  generateLlmsTxt,
  generateSitemapXml,
} from '../../modules/seo-geo/application/geo-generator.usecase';

const SAFE_R2_KEY_REGEX = /^[a-zA-Z0-9._/-]{1,200}$/;

function resolveSiteUrl(envSiteUrl: string | undefined, requestUrl: string): string {
  if (envSiteUrl && envSiteUrl.trim()) {
    return envSiteUrl.trim().replace(/\/+$/, '');
  }
  const parsed = new URL(requestUrl);
  return `${parsed.protocol}//${parsed.host}`;
}

/**
 * Registers public read-only API, GEO (/llms.txt, /sitemap.xml), and R2 proxy routes.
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
    return c.json({
      ok: true,
      data: exportRegistry.listMetadata(),
    });
  });

  app.get('/api/videos', async (c) => {
    const repo = new D1VideoRepository(c.env.DB);
    const query = c.req.query('q')?.trim() || undefined;
    const category = c.req.query('category')?.trim() || undefined;
    const speaker = c.req.query('speaker')?.trim() || undefined;
    const channelId = c.req.query('channelId')?.trim() || undefined;
    const page = Number.parseInt(c.req.query('page') ?? '1', 10) || 1;
    const limit = Number.parseInt(c.req.query('limit') ?? '20', 10) || 20;

    const result = await repo.searchSummaries({
      query,
      category,
      speaker,
      channelId,
      page,
      limit,
    });

    return c.json({
      ok: true,
      data: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
    });
  });

  app.get('/api/videos/:slug', async (c) => {
    const slug = c.req.param('slug').trim();
    if (!slug) {
      throw new ValidationError('Missing video slug');
    }

    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    if (cache) {
      const cached = await cache.getVideoBySlug(slug);
      if (cached) {
        c.header('Cache-Control', 'public, max-age=300');
        return c.json({ ok: true, data: cached, meta: { cached: true } });
      }
    }

    const repo = new D1VideoRepository(c.env.DB);
    const video = (await repo.findBySlug(slug)) ?? (await repo.findById(slug));
    if (!video) {
      throw new NotFoundError('Không tìm thấy video trong kho tri thức');
    }

    if (cache) {
      await cache.setVideoBySlug(video);
    }

    c.header('Cache-Control', 'public, max-age=300');
    return c.json({ ok: true, data: video, meta: { cached: false } });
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
    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    if (cache) {
      const cached = await cache.getLlmsTxt(full);
      if (cached) {
        return c.text(cached, 200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=600',
        });
      }
    }

    const repo = new D1VideoRepository(c.env.DB);
    const videos = await repo.listAllForGeo(500);
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const content = generateLlmsTxt(videos, siteUrl, full);
    if (cache) {
      await cache.setLlmsTxt(content, full);
    }

    return c.text(content, 200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    });
  };

  app.get('/llms.txt', (c) => handleLlms(c, false));
  app.get('/llms-full.txt', (c) => handleLlms(c, true));

  app.get('/sitemap.xml', async (c) => {
    const kv = resolveKvBinding(c.env);
    const cache = kv ? new KVVideoCache(kv) : null;
    if (cache) {
      const cached = await cache.getSitemapXml();
      if (cached) {
        return c.text(cached, 200, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=600',
        });
      }
    }

    const repo = new D1VideoRepository(c.env.DB);
    const videos = await repo.listAllForGeo(500);
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const xml = generateSitemapXml(videos, siteUrl);
    if (cache) {
      await cache.setSitemapXml(xml);
    }

    return c.text(xml, 200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    });
  });

  app.get('/api/files/:key{.+}', async (c) => {
    const key = c.req.param('key').trim();
    if (!SAFE_R2_KEY_REGEX.test(key) || key.includes('..')) {
      throw new ValidationError('Invalid file key');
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
    headers.set('Cache-Control', 'public, max-age=86400');
    return new Response(object.body as BodyInit, { status: 200, headers });
  });
}
