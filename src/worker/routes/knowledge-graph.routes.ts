import { Hono, type Context } from 'hono';
import {
  requireAdminAuth,
  resolveAuthenticatedAdmin,
} from '../../core/auth.middleware';
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
} from '../../core/config';
import { createEdgeCachedResponse, matchEdgeCache, purgeEdgeCachePaths } from '../../core/edge-cache';
import { ValidationError } from '../../core/errors';
import type {
  AtomStatus,
  AwarenessStage,
  EntityType,
  IntentCluster,
  SvgTemplateId,
} from '../../core/geoTypes';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import {
  KnowledgeExportRegistry,
  type KnowledgeExportFormat,
} from '../../modules/export/exportStrategy';
import { KvBulkKnowledgeStrategy } from '../../modules/export/kvBulkStrategy';
import { SatelliteBriefMdStrategy } from '../../modules/export/satelliteBriefMdStrategy';
import { SqlD1KnowledgeStrategy } from '../../modules/export/sqlD1Strategy';
import { VideoScriptJsonStrategy } from '../../modules/export/videoScriptStrategy';
import {
  buildGeoSchemaGraph,
  buildKnowledgeGraphLlmsSection,
} from '../../modules/knowledge/application/geoSchemaBuilder';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { GeminiAtomExtractor } from '../../modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeRepository } from '../../modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import {
  isValidSvgTemplateId,
  listSvgTemplates,
  renderSvgTemplate,
} from '../../modules/svg-renderer/templates';
import { serveKgWithKvL2 } from './kg-cache.helper';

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

export function createKnowledgeExportRegistry(): KnowledgeExportRegistry {
  return new KnowledgeExportRegistry([
    new SqlD1KnowledgeStrategy(),
    new KvBulkKnowledgeStrategy(),
    new SatelliteBriefMdStrategy(),
    new VideoScriptJsonStrategy(),
  ]);
}

/**
 * Registers Master Knowledge Hub routes:
 * - Public Edge-cached Entities, Knowledge Atoms, Satellite Briefs, GEO Schema `@graph`,
 *   and Deterministic Zero-LLM SVG Renderer (`/api/v1/svg/:templateId`).
 * - Admin-only Knowledge CRUD, AI/Deterministic Atom Extraction, and Satellite Export Engine.
 */
export function registerKnowledgeGraphRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const satelliteExports = createKnowledgeExportRegistry();

  const adminGuard = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  const canIncludeDrafts = async (c: Context<WorkerBindings>): Promise<boolean> => {
    if (c.req.query('includeDraft') !== '1') {
      return false;
    }
    try {
      await resolveAuthenticatedAdmin(c.req.raw, c.env, {
        customTokenVerifier: options?.customTokenVerifier,
      });
      return true;
    } catch {
      return false;
    }
  };

  app.get('/api/v1/entities', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const entityType = (c.req.query('type')?.trim() || undefined) as EntityType | undefined;
    const limit = Number.parseInt(c.req.query('limit') ?? '50', 10) || 50;
    const repo = new KnowledgeRepository(c.env.DB);
    const items = await repo.listEntities({ entityType, limit });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({ ok: true, data: items, meta: { total: items.length } }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/v1/atoms', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const videoId = c.req.query('videoId')?.trim() || undefined;
    const intentCluster = (c.req.query('intent')?.trim() || undefined) as IntentCluster | undefined;
    const rawStatus = c.req.query('status')?.trim();
    const status: AtomStatus | 'all' | undefined =
      rawStatus === 'draft' || rawStatus === 'approved' || rawStatus === 'archived'
        ? rawStatus
        : undefined;
    const limit = Number.parseInt(c.req.query('limit') ?? '50', 10) || 50;
    const repo = new KnowledgeRepository(c.env.DB);
    const items = await repo.listAtoms({ videoId, intentCluster, status, limit });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({ ok: true, data: items, meta: { total: items.length } }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/v1/briefs', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const limit = Number.parseInt(c.req.query('limit') ?? '30', 10) || 30;
    const repo = new KnowledgeRepository(c.env.DB);
    const items = await repo.listSatelliteBriefs(limit);

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({ ok: true, data: items, meta: { total: items.length } }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/v1/knowledge/schema', async (c) => {
    const includeDrafts = await canIncludeDrafts(c);
    const computeBody = async (): Promise<string> => {
      const repo = new KnowledgeRepository(c.env.DB);
      const videoRepo = new D1VideoRepository(c.env.DB);
      const [entities, atoms, briefs, videos] = await Promise.all([
        repo.listEntities({ limit: 50 }),
        repo.listAtoms({ status: includeDrafts ? 'all' : 'approved', limit: 50 }),
        repo.listSatelliteBriefs(10),
        videoRepo.listAllForGeo(20),
      ]);
      const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
      const graph = buildGeoSchemaGraph({ siteUrl, videos, entities, atoms, brief: briefs[0] ?? null });
      return JSON.stringify({ ok: true, data: graph });
    };

    if (includeDrafts) {
      return new Response(await computeBody(), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    return serveKgWithKvL2({
      c,
      artifactKey: 'schema',
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 120, edgeTtlSeconds: 600, staleWhileRevalidateSeconds: 1800 },
      computeBody,
    });
  });

  app.get('/api/v1/knowledge/llms', async (c) => {
    const includeDrafts = await canIncludeDrafts(c);
    const detailed = c.req.query('full') === '1';
    const computeBody = async (): Promise<string> => {
      const repo = new KnowledgeRepository(c.env.DB);
      const [entities, atoms, briefs] = await Promise.all([
        repo.listEntities({ limit: 100 }),
        repo.listAtoms({ status: includeDrafts ? 'all' : 'approved', limit: 100 }),
        repo.listSatelliteBriefs(20),
      ]);
      const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
      return buildKnowledgeGraphLlmsSection({ siteUrl, entities, atoms, briefs, detailed });
    };

    if (includeDrafts) {
      return new Response(await computeBody(), {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    return serveKgWithKvL2({
      c,
      artifactKey: detailed ? 'llms_full' : 'llms_compact',
      contentType: 'text/plain; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 180, edgeTtlSeconds: 900, staleWhileRevalidateSeconds: 1800 },
      computeBody,
    });
  });

  app.get('/api/v1/svg/templates', (c) => {
    c.header('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    return c.json({ ok: true, data: listSvgTemplates() });
  });

  app.get('/api/v1/svg/:templateId', async (c) => {
    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const templateId = (c.req.param('templateId') ?? '').trim();
    if (!isValidSvgTemplateId(templateId)) {
      throw new ValidationError(
        'Template SVG không hợp lệ. Hỗ trợ: yin_yang_balance, habit_loop, remedy_protocol, comparison_matrix.',
      );
    }

    const title = c.req.query('title')?.trim();
    const subtitle = c.req.query('subtitle')?.trim();
    const leftLabel = c.req.query('left')?.trim();
    const rightLabel = c.req.query('right')?.trim();
    const footerNote = c.req.query('footer')?.trim();
    const items = c.req.queries('item')?.map((v) => v.trim()).filter(Boolean);

    const svg = renderSvgTemplate(templateId as SvgTemplateId, {
      title,
      subtitle,
      leftLabel,
      rightLabel,
      footerNote,
      items: items && items.length > 0 ? items : undefined,
    });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: svg,
      contentType: 'image/svg+xml; charset=utf-8',
      cacheOptions: {
        browserTtlSeconds: 3600,
        edgeTtlSeconds: 86400,
        staleWhileRevalidateSeconds: 86400,
      },
      extraHeaders: {
        'X-Content-Type-Options': 'nosniff',
      },
      ctx: getSafeCtx(c),
    });
  });

  app.post('/api/v1/entities', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      canonicalName?: string;
      slug?: string;
      entityType?: EntityType;
      aliases?: string[];
      summary?: string;
      attributes?: Record<string, unknown>;
    } | null;

    if (!body?.canonicalName?.trim() || !body?.summary?.trim()) {
      throw new ValidationError('Vui lòng nhập tên thực thể (canonicalName) và mô tả (summary).');
    }

    const repo = new KnowledgeRepository(c.env.DB);
    const created = await repo.upsertEntity({
      canonicalName: body.canonicalName,
      slug: body.slug,
      entityType: body.entityType ?? 'concept',
      aliases: body.aliases ?? [],
      summary: body.summary,
      attributes: body.attributes ?? {},
    });

    const kv = resolveKvBinding(c.env);
    if (kv) {
      await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      ['/api/v1/entities', '/api/v1/knowledge/schema', '/api/v1/knowledge/llms', '/api/v1/knowledge/gap-matrix', '/api/v1/knowledge/coverage'],
      getSafeCtx(c),
    );
    return c.json({ ok: true, data: created }, 201);
  });

  app.post('/api/v1/atoms', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      videoId?: string;
      title?: string;
      slug?: string;
      intentCluster?: IntentCluster;
      awarenessStage?: AwarenessStage;
      blufAnswer?: string;
      actionableSteps?: string[];
      evidenceQuote?: string;
      startSec?: number;
      endSec?: number;
      speaker?: string;
      svgTemplate?: SvgTemplateId | null;
      entityIds?: string[];
    } | null;

    if (!body?.videoId?.trim() || !body?.title?.trim() || !body?.blufAnswer?.trim()) {
      throw new ValidationError('Cần cung cấp videoId, title và blufAnswer cho Knowledge Atom.');
    }

    const repo = new KnowledgeRepository(c.env.DB);
    const created = await repo.upsertKnowledgeAtom({
      videoId: body.videoId.trim(),
      title: body.title,
      slug: body.slug,
      intentCluster: body.intentCluster ?? 'dinh_duong',
      awarenessStage: body.awarenessStage ?? 'education',
      blufAnswer: body.blufAnswer,
      actionableSteps: body.actionableSteps ?? [],
      evidenceQuote: body.evidenceQuote ?? '',
      startSec: body.startSec ?? 0,
      endSec: body.endSec ?? 0,
      speaker: body.speaker ?? 'Chuyên gia',
      svgTemplate: body.svgTemplate ?? 'remedy_protocol',
    });

    const batchLinks = (body.entityIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean)
      .map((entityId) => ({ atomId: created.id, entityId, relationType: 'explains' as const }));
    await repo.linkAtomEntitiesBatch(batchLinks);

    const kv = resolveKvBinding(c.env);
    if (kv) {
      await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      ['/api/v1/atoms', '/api/v1/knowledge/schema', '/api/v1/knowledge/llms', '/api/v1/knowledge/gap-matrix', '/api/v1/knowledge/coverage'],
      getSafeCtx(c),
    );
    return c.json({ ok: true, data: created }, 201);
  });

  app.post('/api/v1/knowledge/extract', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      videoId?: string;
      title?: string;
      description?: string;
      transcriptText?: string;
      speakerHint?: string;
      useAi?: boolean;
    } | null;

    if (!body?.videoId?.trim() || !body?.title?.trim()) {
      throw new ValidationError('Cần cung cấp videoId và title để trích xuất Knowledge Atoms.');
    }

    const kv = resolveKvBinding(c.env);
    const dailyLimit =
      Number(c.env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT;
    const extractor = new GeminiAtomExtractor({
      apiKey: c.env.GEMINI_API_KEY,
      kv: kv ?? undefined,
      dailyLimit,
      model: c.env.GEMINI_MODEL,
    });

    const extraction = await extractor.extract(
      {
        videoId: body.videoId.trim(),
        title: body.title.trim(),
        description: body.description?.trim() ?? '',
        transcriptText: body.transcriptText?.trim(),
        speakerHint: body.speakerHint?.trim(),
      },
      { allowAi: Boolean(body.useAi && c.env.GEMINI_API_KEY) },
    );

    const repo = new KnowledgeRepository(c.env.DB);
    const savedEntities = [];
    const entityIdBySlug = new Map<string, string>();
    for (const draft of extraction.entities) {
      const entity = await repo.upsertEntity(draft);
      savedEntities.push(entity);
      entityIdBySlug.set(entity.slug, entity.id);
    }

    const savedAtoms = [];
    const pendingLinks: Array<{
      atomId: string;
      entityId: string;
      relationType: (typeof extraction.atoms)[number]['relatedEntitySlugs'][number]['relationType'];
    }> = [];
    for (const atomDraft of extraction.atoms) {
      const atom = await repo.upsertKnowledgeAtom({
        videoId: body.videoId.trim(),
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
      });
      savedAtoms.push(atom);
      for (const rel of atomDraft.relatedEntitySlugs) {
        const entityId = entityIdBySlug.get(rel.slug);
        if (entityId) {
          pendingLinks.push({ atomId: atom.id, entityId, relationType: rel.relationType });
        }
      }
    }
    await repo.linkAtomEntitiesBatch(pendingLinks);

    if (kv) {
      await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      ['/api/v1/entities', '/api/v1/atoms', '/api/v1/knowledge/schema', '/api/v1/knowledge/llms'],
      getSafeCtx(c),
    );

    return c.json({
      ok: true,
      data: {
        usedAi: extraction.usedAi,
        entities: savedEntities,
        atoms: savedAtoms,
      },
    });
  });

  app.post('/api/v1/export/satellite', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      format?: KnowledgeExportFormat;
      targetSlug?: string;
    } | null;

    const format = body?.format ?? 'satellite_md';
    const strategy = satelliteExports.get(format);
    if (!strategy) {
      throw new ValidationError(
        `Định dạng export vệ tinh không hỗ trợ: ${String(format)}. Chọn sql_d1, kv_bulk, satellite_md hoặc video_script_json.`,
      );
    }

    const repo = new KnowledgeRepository(c.env.DB);
    const [entities, atoms, links, briefs] = await Promise.all([
      repo.listEntities({ limit: 200 }),
      repo.listAtoms({ limit: 200 }),
      repo.listLinks(500),
      repo.listSatelliteBriefs(50),
    ]);

    const artifact = strategy.export({
      siteUrl: resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      entities,
      atoms,
      links,
      briefs,
      targetSlug: body?.targetSlug,
    });

    return c.json({ ok: true, data: artifact });
  });
}
