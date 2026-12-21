import { Hono } from 'hono';
import {
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from './core/config';
import { ensureD1Schema, isMissingTableError } from './core/d1-schema';
import { purgeEdgeCachePaths } from './core/edge-cache';
import { applyEdgeSecurityHeaders } from './core/edge-security';
import { normalizeError } from './core/errors';
import { createLogger } from './core/logger';
import type {
  Env,
  WorkerBindings,
  WorkerExecutionContext,
  WorkerQueueBatch,
  WorkerScheduledController,
} from './core/types';
import { IngestYouTubeUseCase } from './modules/ingest/application/ingest-video.usecase';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from './modules/ingest/infrastructure/d1-job.repo';
import { R2RawStorageRepository } from './modules/ingest/infrastructure/r2-raw.repo';
import { YouTubeFetcher } from './modules/ingest/infrastructure/youtube.fetcher';
import { D1VideoRepository } from './modules/knowledge/infrastructure/d1-video.repo';
import { KVVideoCache } from './modules/knowledge/infrastructure/kv-video.cache';
import { registerAdminRoutes } from './worker/routes/admin.routes';
import { registerPublicRoutes } from './worker/routes/public.routes';

export interface CreateWorkerAppOptions {
  customTokenVerifier?: (token: string) => Promise<boolean>;
  isAuthInitialized?: (env: Env) => boolean;
}

/**
 * Composition Root creating the Modular Monolith Hono application.
 * Pure Web Standard APIs only — zero Node.js built-ins for native Cloudflare Workers execution.
 */
export function createWorkerApp(
  options?: CreateWorkerAppOptions,
): Hono<WorkerBindings> {
  const app = new Hono<WorkerBindings>();
  const logger = createLogger('worker.http');

  let schemaReady = false;
  let schemaInitPromise: Promise<void> | null = null;

  const ensureAppSchema = async (db: Env['DB'] | undefined): Promise<void> => {
    if (!db || schemaReady) {
      return;
    }
    if (!schemaInitPromise) {
      schemaInitPromise = ensureD1Schema(db)
        .then(() => {
          schemaReady = true;
        })
        .finally(() => {
          schemaInitPromise = null;
        });
    }
    await schemaInitPromise;
  };

  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    c.header('X-Request-Id', requestId);

    const origin = c.req.header('Origin');
    const configuredOrigin = (c.env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL)
      .trim()
      .replace(/\/+$/, '');
    const requestOrigin = new URL(c.req.url).origin;
    if (origin && (origin === requestOrigin || (configuredOrigin && origin === configuredOrigin))) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }

    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }

    const path = c.req.path;
    const requiresDatabase =
      path !== '/api/health' &&
      !path.startsWith('/api/auth/') &&
      path !== '/api/export/formats' &&
      path !== '/robots.txt' &&
      !path.startsWith('/api/files/');
    if (requiresDatabase && c.env.DB) {
      await ensureAppSchema(c.env.DB);
    }

    await next();

    const isHttps = new URL(c.req.url).protocol === 'https:';
    applyEdgeSecurityHeaders(c.res.headers, isHttps);
  });

  app.onError((err, c) => {
    if (isMissingTableError(err)) {
      schemaReady = false;
    }
    const normalized = normalizeError(err);
    const requestId = c.get('requestId');
    if (normalized.statusCode >= 500) {
      logger.error('Unhandled worker exception', {
        requestId,
        code: normalized.code,
        message: normalized.message,
      });
    }
    return c.json(normalized.toResponse(requestId), normalized.statusCode as 400);
  });

  registerPublicRoutes(app, { isAuthInitialized: options?.isAuthInitialized });
  registerAdminRoutes(app, { customTokenVerifier: options?.customTokenVerifier });

  app.all('/api/*', (c) => {
    return c.json(
      {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'API route not found' },
        requestId: c.get('requestId'),
      },
      404,
    );
  });

  return app;
}

const workerApp = createWorkerApp();

/**
 * Cloudflare Worker entrypoint exporting HTTP fetch (+ Static Assets fallback),
 * daily Cron Trigger sync (`0 2 * * *`), and optional Queue consumer.
 */
export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: WorkerExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const isBackendRoute =
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/video/') ||
      url.pathname === '/llms.txt' ||
      url.pathname === '/llms-full.txt' ||
      url.pathname === '/sitemap.xml' ||
      url.pathname === '/robots.txt';

    if (isBackendRoute) {
      return workerApp.fetch(request, env, ctx);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request as never) as unknown as Promise<Response>;
    }

    return new Response('Static assets binding (ASSETS) not configured', { status: 404 });
  },

  async scheduled(
    _controller: WorkerScheduledController,
    env: Env,
    ctx: WorkerExecutionContext,
  ): Promise<void> {
    const logger = createLogger('worker.cron');
    const kv = resolveKvBinding(env);
    const r2 = resolveR2Binding(env);
    if (!env.DB || !kv || !r2) {
      logger.warn('Skipping scheduled channel sync due to missing bindings');
      return;
    }

    await ensureD1Schema(env.DB);

    const channelRepo = new D1ChannelRepository(env.DB);
    const channels = await channelRepo.listAutoSyncEnabled();
    if (channels.length === 0) {
      return;
    }

    const useCase = new IngestYouTubeUseCase({
      fetcher: new YouTubeFetcher({ youtubeApiKey: env.YOUTUBE_API_KEY }),
      rawStorage: new R2RawStorageRepository(r2),
      jobRepo: new D1IngestJobRepository(env.DB),
      channelRepo,
      videoRepo: new D1VideoRepository(env.DB),
      cache: new KVVideoCache(kv),
      siteUrl: env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL,
    });

    ctx.waitUntil(
      Promise.allSettled(
        channels.map((ch) =>
          useCase.execute({ url: ch.url, maxVideos: 5, enrichWithAi: false }),
        ),
      ).then((results) => {
        const siteUrl = env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL;
        purgeEdgeCachePaths(
          siteUrl,
          ['/api/v1/bootstrap', '/api/videos', '/llms.txt', '/llms-full.txt', '/sitemap.xml'],
          ctx,
        );
        logger.info('Completed scheduled YouTube channel sync', {
          totalChannels: channels.length,
          succeeded: results.filter((r) => r.status === 'fulfilled').length,
        });
      }),
    );
  },

  async queue(batch: WorkerQueueBatch, env: Env): Promise<void> {
    const logger = createLogger('worker.queue');
    const kv = resolveKvBinding(env);
    const r2 = resolveR2Binding(env);
    if (!env.DB || !kv || !r2) {
      return;
    }

    await ensureD1Schema(env.DB);

    const jobRepo = new D1IngestJobRepository(env.DB);
    const cache = new KVVideoCache(kv);
    const useCase = new IngestYouTubeUseCase({
      fetcher: new YouTubeFetcher({ youtubeApiKey: env.YOUTUBE_API_KEY }),
      rawStorage: new R2RawStorageRepository(r2),
      jobRepo,
      channelRepo: new D1ChannelRepository(env.DB),
      videoRepo: new D1VideoRepository(env.DB),
      cache,
      siteUrl: env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL,
    });

    for (const msg of batch.messages) {
      try {
        await useCase.processSingleVideo(
          msg.body.videoId,
          msg.body.channelId,
          false,
        );
        const updated = await jobRepo.incrementProgress(msg.body.jobId, { processed: 1 });
        if (updated) await cache.setJobStatus(updated);
        msg.ack();
      } catch (err) {
        logger.error('Queue message processing failed', {
          videoId: msg.body.videoId,
          reason: err instanceof Error ? err.message : 'unknown',
        });
        msg.retry();
      }
    }
  },
};
