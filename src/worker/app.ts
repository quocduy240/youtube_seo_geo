import { Hono } from 'hono';
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from '../core/config';
import { ensureD1Schema, isMissingTableError } from '../core/d1-schema';
import { purgeEdgeCachePaths } from '../core/edge-cache';
import { applyEdgeSecurityHeaders } from '../core/edge-security';
import { normalizeError } from '../core/errors';
import { createLogger } from '../core/logger';
import type { Env, WorkerBindings, WorkerExecutionContext } from '../core/types';
import { IngestYouTubeUseCase } from '../modules/ingest/application/ingest-video.usecase';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from '../modules/ingest/infrastructure/d1-job.repo';
import { R2RawStorageRepository } from '../modules/ingest/infrastructure/r2-raw.repo';
import { YouTubeFetcher } from '../modules/ingest/infrastructure/youtube.fetcher';
import { D1VideoRepository } from '../modules/knowledge/infrastructure/d1-video.repo';
import { GeminiAtomExtractor } from '../modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeCompilerRepository } from '../modules/knowledge/infrastructure/knowledgeCompilerRepository';
import { KnowledgeRepository } from '../modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../modules/knowledge/infrastructure/kv-video.cache';
import { runNightlyArticleUpgrades } from '../infrastructure/article/composeArticle';
import { registerAdminRoutes } from './routes/admin.routes';
import { registerArticleRoutes } from './routes/article.routes';
import { registerCloudSyncRoutes, warmCloudflareKvCache } from './routes/cloud-sync.routes';
import { registerEvidenceLedgerRoutes } from './routes/evidence-ledger.routes';
import { registerKnowledgeCompilerRoutes } from './routes/knowledge-compiler.routes';
import { registerKnowledgeGraphRoutes } from './routes/knowledge-graph.routes';
import { registerPublicRoutes } from './routes/public.routes';
import { registerResearchRoutes } from './routes/research.routes';
import { registerSvgRoutes } from './routes/svg.routes';

export interface CreateWorkerAppOptions {
  customTokenVerifier?: (token: string) => Promise<boolean>;
  isAuthInitialized?: (env: Env) => boolean;
}

/**
 * Composition Root creating the Modular Monolith Hono application.
 * Pure Web Standard APIs only — zero Node.js built-ins and zero `cloudflare:workers`
 * top-level imports so both Cloudflare Workers and Node.js preview/tests execute seamlessly.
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
      c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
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
      !path.startsWith('/api/v1/svg/') &&
      !path.startsWith('/api/v1/og/') &&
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
  registerSvgRoutes(app);
  registerEvidenceLedgerRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
  registerKnowledgeGraphRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
  registerKnowledgeCompilerRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
  registerResearchRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
  registerCloudSyncRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
  registerArticleRoutes(app, { customTokenVerifier: options?.customTokenVerifier });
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

/**
 * Phase 7 Self-Healing Cron Maintenance:
 * 1) Prioritize videos marked `needs_enrich = 1` (respecting `AI_DAILY_LIMIT`),
 *    extracting Knowledge Atoms & Entities (deterministic or Gemini when configured),
 *    then resetting `needs_enrich = 0`.
 * 2) Sync auto-sync YouTube channels and purge Edge/KV caches.
 */
export async function runScheduledMaintenance(
  env: Env,
  ctx?: WorkerExecutionContext,
): Promise<{ enrichedCount: number; syncedChannels: number }> {
  const logger = createLogger('worker.cron');
  const kv = resolveKvBinding(env);
  const r2 = resolveR2Binding(env);
  if (!env.DB || !kv || !r2) {
    logger.warn('Skipping scheduled maintenance due to missing bindings');
    return { enrichedCount: 0, syncedChannels: 0 };
  }

  await ensureD1Schema(env.DB);

  const compilerRepo = new KnowledgeCompilerRepository(env.DB);
  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const pendingVideos = await compilerRepo.listVideosNeedingEnrich(5);

  const dailyLimit =
    Number(env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT;
  const extractor = new GeminiAtomExtractor({
    apiKey: env.GEMINI_API_KEY,
    kv,
    dailyLimit,
    model: env.GEMINI_MODEL,
  });

  let enrichedCount = 0;
  for (const video of pendingVideos) {
    let transcriptText = '';
    if (video.r2TranscriptKey) {
      const obj = await r2.get(video.r2TranscriptKey).catch(() => null);
      if (obj) {
        transcriptText = await obj.text();
      }
    }

    const extraction = await extractor.extract(
      {
        videoId: video.id,
        title: video.title,
        description: '',
        transcriptText: transcriptText || undefined,
        speakerHint: video.speaker ?? undefined,
      },
      { allowAi: Boolean(env.GEMINI_API_KEY) },
    );

    const entityIdBySlug = new Map<string, string>();
    for (const draft of extraction.entities) {
      const savedEntity = await knowledgeRepo.upsertEntity(draft);
      entityIdBySlug.set(savedEntity.slug, savedEntity.id);
    }

    const pendingLinks: Array<{
      atomId: string;
      entityId: string;
      relationType: (typeof extraction.atoms)[number]['relatedEntitySlugs'][number]['relationType'];
    }> = [];
    for (const atomDraft of extraction.atoms) {
      const savedAtom = await knowledgeRepo.upsertKnowledgeAtom({
        videoId: video.id,
        slug: atomDraft.slug,
        title: atomDraft.title,
        intentCluster: atomDraft.intentCluster,
        awarenessStage: atomDraft.awarenessStage,
        blufAnswer: atomDraft.blufAnswer,
        actionableSteps: atomDraft.actionableSteps,
        evidenceQuote: atomDraft.evidenceQuote,
        startSec: atomDraft.startSec,
        endSec: atomDraft.endSec,
        speaker: atomDraft.speaker,
        svgTemplate: atomDraft.svgTemplate,
        status: 'draft',
      });
      for (const rel of atomDraft.relatedEntitySlugs) {
        const entityId = entityIdBySlug.get(rel.slug);
        if (entityId) {
          pendingLinks.push({ atomId: savedAtom.id, entityId, relationType: rel.relationType });
        }
      }
    }
    await knowledgeRepo.linkAtomEntitiesBatch(pendingLinks);

    await compilerRepo.markVideoEnriched(video.id);
    enrichedCount += 1;
  }

  const channelRepo = new D1ChannelRepository(env.DB);
  const channels = await channelRepo.listAutoSyncEnabled();
  let syncedChannels = 0;

  if (channels.length > 0) {
    const useCase = new IngestYouTubeUseCase({
      fetcher: new YouTubeFetcher({ youtubeApiKey: env.YOUTUBE_API_KEY }),
      rawStorage: new R2RawStorageRepository(r2),
      jobRepo: new D1IngestJobRepository(env.DB),
      channelRepo,
      videoRepo: new D1VideoRepository(env.DB),
      cache: new KVVideoCache(kv),
      knowledgeRepo,
      atomExtractor: extractor,
      siteUrl: env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL,
    });

    const results = await Promise.allSettled(
      channels.map((ch) =>
        useCase.execute({ url: ch.url, maxVideos: 5, enrichWithAi: false }),
      ),
    );
    syncedChannels = results.filter((r) => r.status === 'fulfilled').length;
  }

  if (enrichedCount > 0 || syncedChannels > 0) {
    const siteUrl = env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL;
    await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    await warmCloudflareKvCache(env, siteUrl).catch(() => undefined);
    purgeEdgeCachePaths(
      siteUrl,
      [
        '/api/v1/bootstrap',
        '/api/videos',
        '/api/v1/atoms',
        '/api/v1/entities',
        '/api/v1/knowledge/coverage',
        '/api/v1/knowledge/gap-matrix',
        '/llms.txt',
        '/llms-full.txt',
        '/sitemap.xml',
      ],
      ctx,
    );
  }

  const upgradedArticles = await runNightlyArticleUpgrades(env).catch((err) => {
    logger.warn('Optional nightly article upgrade failed', {
      message: err instanceof Error ? err.message : String(err),
    });
    return 0;
  });

  logger.info('Completed scheduled maintenance pass', {
    enrichedCount,
    syncedChannels,
    upgradedArticles,
  });

  return { enrichedCount, syncedChannels };
}
