import { Hono } from 'hono';
import { requireAdminAuth } from '../../core/auth.middleware';
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_AI_HOURLY_LIMIT,
  DEFAULT_GEMINI_MODEL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import { enforceKvIpRateLimit } from '../../core/edge-security';
import {
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from '../../core/errors';
import type { WorkerBindings } from '../../core/types';
import { RunExportUseCase } from '../../modules/export/application/run-export.usecase';
import { IngestYouTubeUseCase } from '../../modules/ingest/application/ingest-video.usecase';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from '../../modules/ingest/infrastructure/d1-job.repo';
import { R2RawStorageRepository } from '../../modules/ingest/infrastructure/r2-raw.repo';
import { YouTubeFetcher } from '../../modules/ingest/infrastructure/youtube.fetcher';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { GeminiAtomExtractor } from '../../modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeRepository } from '../../modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import {
  buildVideoJsonLd,
  clampMetaDescription,
  clampSeoTitle,
  toVietnameseSeoSlug,
} from '../../modules/seo-geo/domain/seo-geo.schema';
import { GeminiSeoGeoClient } from '../../modules/seo-geo/infrastructure/gemini-seo.client';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  extractVideoIdFallback,
  purgePublicEdgeCaches,
  resolveAdminSiteUrl as resolveSiteUrl,
} from './admin.helpers';
import {
  exportBodySchema,
  ingestBodySchema,
  manualVideoSchema,
  updateVideoSchema,
} from './admin.schemas';

/**
 * Registers all admin-only routes protected by Bearer ADMIN_TOKEN or CF Access JWT.
 */
export function registerAdminRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminGuard = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  app.post(
    '/api/auth/verify',
    async (c, next) => {
      await enforceKvIpRateLimit(resolveKvBinding(c.env), c.req.raw, {
        scope: 'admin-auth-verify',
        maxRequests: 20,
        windowSeconds: 300,
      });
      await next();
    },
    adminGuard,
    (c) => {
      return c.json({
        ok: true,
        data: {
          authenticated: true,
          admin: c.get('admin'),
        },
      });
    },
  );

  app.post('/api/ingest', adminGuard, async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = ingestBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError('Dữ liệu thu thập YouTube không hợp lệ', parsed.error.flatten());
    }

    const kv = resolveKvBinding(c.env);
    const r2 = resolveR2Binding(c.env);
    if (!kv || !r2) {
      throw new ExternalServiceError('cloudflare', 'Thiếu binding KV hoặc R2');
    }

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const aiEnricher =
      parsed.data.enrichWithAi && c.env.GEMINI_API_KEY
        ? new GeminiSeoGeoClient({
            apiKey: c.env.GEMINI_API_KEY,
            model: c.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
            siteUrl,
            kv,
            dailyLimit: Number(c.env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT),
            hourlyLimit: Number(c.env.AI_HOURLY_LIMIT ?? DEFAULT_AI_HOURLY_LIMIT),
          })
        : undefined;

    if (parsed.data.enrichWithAi && !aiEnricher) {
      throw new ValidationError(
        'GEMINI_API_KEY chưa được cấu hình trên server để chạy AI enrichment',
      );
    }

    const useCase = new IngestYouTubeUseCase({
      fetcher: new YouTubeFetcher({ youtubeApiKey: c.env.YOUTUBE_API_KEY }),
      rawStorage: new R2RawStorageRepository(r2),
      jobRepo: new D1IngestJobRepository(c.env.DB),
      channelRepo: new D1ChannelRepository(c.env.DB),
      videoRepo: new D1VideoRepository(c.env.DB),
      cache: new KVVideoCache(kv),
      aiEnricher,
      knowledgeRepo: new KnowledgeRepository(c.env.DB),
      atomExtractor: new GeminiAtomExtractor({
        apiKey: c.env.GEMINI_API_KEY,
        kv,
        dailyLimit: Number(c.env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT),
        model: c.env.GEMINI_MODEL,
      }),
      siteUrl,
    });

    const result = await useCase.execute(parsed.data);
    purgePublicEdgeCaches(
      c,
      siteUrl,
      result.videos.map((v) => v.slug),
    );
    return c.json({ ok: true, data: result }, 201);
  });

  app.post('/api/videos', adminGuard, async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = manualVideoSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError('Thông tin video không hợp lệ', parsed.error.flatten());
    }

    const data = parsed.data;
    const videoId = extractVideoIdFallback(data.youtubeUrl, data.id);
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const slug = toVietnameseSeoSlug(data.seoTitle || data.title, videoId);
    const seoTitle = clampSeoTitle(data.seoTitle || data.title);
    const metaDescription = clampMetaDescription(
      data.metaDescription || data.tldrSummary || data.title,
    );
    const embedUrl = `https://www.youtube.com/embed/${videoId}`;
    const thumbnailUrl =
      data.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const schemaJsonLd = buildVideoJsonLd(
      {
        videoId,
        slug,
        title: data.title,
        seoTitle,
        metaDescription,
        thumbnailUrl,
        publishedAt: data.publishedAt ?? new Date().toISOString(),
        durationIso: data.durationIso ?? null,
        youtubeUrl: data.youtubeUrl,
        embedUrl,
        speaker: data.speaker ?? null,
        timeline: data.timeline,
        faq: data.faq,
      },
      siteUrl,
    );

    const r2 = resolveR2Binding(c.env);
    const publishedAt = data.publishedAt ?? new Date().toISOString();
    const r2RawKey = r2
      ? await new R2RawStorageRepository(r2)
          .saveRawVideo('manual', videoId, {
            videoId, channelId: null, channelName: data.speaker ?? null, title: data.title,
            description: metaDescription, publishedAt, durationIso: data.durationIso ?? null,
            youtubeUrl: data.youtubeUrl, embedUrl, thumbnailUrl, tags: data.keywords,
            transcriptText: null, source: 'youtube_oembed', fetchedAt: new Date().toISOString(),
          })
          .catch(() => null)
      : null;

    const repo = new D1VideoRepository(c.env.DB);
    const saved = await repo.upsert({
      id: videoId,
      channelId: null,
      slug,
      title: data.title,
      seoTitle,
      metaDescription,
      speaker: data.speaker ?? null,
      category: data.category ?? null,
      publishedAt: data.publishedAt ?? new Date().toISOString(),
      durationIso: data.durationIso ?? null,
      youtubeUrl: data.youtubeUrl,
      embedUrl,
      thumbnailUrl,
      tldrSummary: data.tldrSummary ?? metaDescription,
      entities: data.entities,
      timeline: data.timeline,
      keyTakeaways: data.keyTakeaways,
      faq: data.faq,
      keywords: data.keywords,
      schemaJsonLd,
      r2RawKey,
      r2TranscriptKey: null,
    });

    const kv = resolveKvBinding(c.env);
    if (kv) {
      const cache = new KVVideoCache(kv);
      await cache.setVideoBySlug(saved);
      await cache.invalidateGeoCaches();
    }
    purgePublicEdgeCaches(c, siteUrl, [saved.slug]);

    return c.json({ ok: true, data: saved }, 201);
  });

  app.put('/api/videos/:id', adminGuard, async (c) => {
    const id = c.req.param('id').trim();
    const repo = new D1VideoRepository(c.env.DB);
    const existing = await repo.findById(id);
    if (!existing) {
      throw new NotFoundError('Không tìm thấy video cần cập nhật');
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateVideoSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError('Dữ liệu cập nhật không hợp lệ', parsed.error.flatten());
    }

    const patch = parsed.data;
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const nextTitle = patch.title ?? existing.title;
    const nextSeoTitle = clampSeoTitle(patch.seoTitle ?? existing.seoTitle);
    const nextMetaDescription = clampMetaDescription(
      patch.metaDescription ?? existing.metaDescription ?? nextTitle,
    );
    const nextTimeline = patch.timeline ?? existing.timeline;
    const nextFaq = patch.faq ?? existing.faq;
    const nextSpeaker = patch.speaker !== undefined ? patch.speaker : existing.speaker;
    const nextThumbnail =
      patch.thumbnailUrl !== undefined ? patch.thumbnailUrl : existing.thumbnailUrl;

    const schemaJsonLd = buildVideoJsonLd(
      {
        videoId: existing.id,
        slug: existing.slug,
        title: nextTitle,
        seoTitle: nextSeoTitle,
        metaDescription: nextMetaDescription,
        thumbnailUrl: nextThumbnail,
        publishedAt: patch.publishedAt ?? existing.publishedAt,
        durationIso: patch.durationIso ?? existing.durationIso,
        youtubeUrl: patch.youtubeUrl ?? existing.youtubeUrl,
        embedUrl: existing.embedUrl,
        speaker: nextSpeaker,
        timeline: nextTimeline,
        faq: nextFaq,
      },
      siteUrl,
    );

    const saved = await repo.upsert({
      ...existing,
      title: nextTitle,
      seoTitle: nextSeoTitle,
      metaDescription: nextMetaDescription,
      speaker: nextSpeaker,
      category: patch.category !== undefined ? patch.category : existing.category,
      publishedAt: patch.publishedAt !== undefined ? patch.publishedAt : existing.publishedAt,
      durationIso: patch.durationIso !== undefined ? patch.durationIso : existing.durationIso,
      youtubeUrl: patch.youtubeUrl ?? existing.youtubeUrl,
      thumbnailUrl: nextThumbnail,
      tldrSummary: patch.tldrSummary !== undefined ? patch.tldrSummary : existing.tldrSummary,
      entities: patch.entities ?? existing.entities,
      timeline: nextTimeline,
      keyTakeaways: patch.keyTakeaways ?? existing.keyTakeaways,
      faq: nextFaq,
      keywords: patch.keywords ?? existing.keywords,
      schemaJsonLd,
    });

    const kv = resolveKvBinding(c.env);
    if (kv) {
      const cache = new KVVideoCache(kv);
      await cache.setVideoBySlug(saved);
      await cache.invalidateGeoCaches();
    }
    purgePublicEdgeCaches(c, siteUrl, [saved.slug]);

    return c.json({ ok: true, data: saved });
  });

  app.delete('/api/videos/:id', adminGuard, async (c) => {
    const id = c.req.param('id').trim();
    const repo = new D1VideoRepository(c.env.DB);
    const existing = await repo.findById(id);
    if (!existing) {
      throw new NotFoundError('Không tìm thấy video cần xóa');
    }

    await repo.deleteById(id);
    const kv = resolveKvBinding(c.env);
    if (kv) {
      const cache = new KVVideoCache(kv);
      await cache.invalidateVideoSlug(existing.slug);
      await cache.invalidateGeoCaches();
    }
    purgePublicEdgeCaches(
      c,
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      [existing.slug],
    );

    return c.json({ ok: true, data: { deleted: true, id } });
  });

  app.post('/api/videos/:id/enrich', adminGuard, async (c) => {
    const id = c.req.param('id').trim();
    if (!c.env.GEMINI_API_KEY?.trim()) {
      throw new ValidationError('GEMINI_API_KEY chưa được cấu hình trên server');
    }

    const repo = new D1VideoRepository(c.env.DB);
    const existing = await repo.findById(id);
    if (!existing) {
      throw new NotFoundError('Không tìm thấy video để tối ưu SEO/GEO');
    }

    const kv = resolveKvBinding(c.env);
    const r2 = resolveR2Binding(c.env);
    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const rawRepo = r2 ? new R2RawStorageRepository(r2) : null;
    const storedRaw =
      existing.r2RawKey && rawRepo ? await rawRepo.getRawVideo(existing.r2RawKey) : null;
    const storedTranscript =
      existing.r2TranscriptKey && rawRepo
        ? await rawRepo.getTranscript(existing.r2TranscriptKey)
        : null;

    const client = new GeminiSeoGeoClient({
      apiKey: c.env.GEMINI_API_KEY,
      model: c.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
      siteUrl,
      kv,
      dailyLimit: Number(c.env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT),
      hourlyLimit: Number(c.env.AI_HOURLY_LIMIT ?? DEFAULT_AI_HOURLY_LIMIT),
    });

    const enriched = await client.enrichVideo(
      storedRaw ?? {
        videoId: existing.id,
        channelId: existing.channelId,
        channelName: existing.speaker,
        title: existing.title,
        description: existing.metaDescription || existing.tldrSummary || existing.title,
        publishedAt: existing.publishedAt,
        durationIso: existing.durationIso,
        youtubeUrl: existing.youtubeUrl,
        embedUrl: existing.embedUrl,
        thumbnailUrl: existing.thumbnailUrl,
        tags: existing.keywords,
        transcriptText: storedTranscript,
        source: 'youtube_oembed',
        fetchedAt: new Date().toISOString(),
      },
      { siteUrl },
    );

    const saved = await repo.upsert({
      ...existing,
      seoTitle: enriched.seoTitle,
      metaDescription: enriched.metaDescription,
      speaker: enriched.speaker,
      category: enriched.category,
      tldrSummary: enriched.tldrSummary,
      entities: enriched.entities,
      timeline: enriched.timeline,
      keyTakeaways: enriched.keyTakeaways,
      faq: enriched.faq,
      keywords: enriched.keywords,
      schemaJsonLd: enriched.schemaJsonLd,
    });

    if (kv) {
      const cache = new KVVideoCache(kv);
      await cache.setVideoBySlug(saved);
      await cache.invalidateGeoCaches();
    }
    purgePublicEdgeCaches(c, siteUrl, [saved.slug]);

    return c.json({ ok: true, data: saved });
  });

  app.post('/api/export', adminGuard, async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = exportBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError('Yêu cầu xuất dữ liệu không hợp lệ', parsed.error.flatten());
    }

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const useCase = new RunExportUseCase({
      videoRepo: new D1VideoRepository(c.env.DB),
      siteUrl,
    });

    const artifact = await useCase.execute({
      format: parsed.data.format,
      videoIds: parsed.data.videoIds,
      channelId: parsed.data.channelId,
      category: parsed.data.category,
      fields: parsed.data.fields as Array<keyof import('../../core/types').VideoRecord> | undefined,
      includeFullContent: parsed.data.includeFullContent,
    });

    let r2Key: string | null = null;
    const r2 = resolveR2Binding(c.env);
    if (parsed.data.archiveToR2 && r2) {
      const rawRepo = new R2RawStorageRepository(r2);
      const ext = artifact.filename.split('.').pop() || 'txt';
      r2Key = await rawRepo.saveExportArtifact(
        `exp-${Date.now()}`,
        ext,
        artifact.content,
        artifact.contentType,
      );
    }

    return c.json({
      ok: true,
      data: {
        ...artifact,
        ...(r2Key ? { r2Key, downloadUrl: `/api/files/${r2Key}` } : {}),
      },
    });
  });

  app.post('/api/upload', adminGuard, async (c) => {
    const r2 = resolveR2Binding(c.env);
    if (!r2) {
      throw new ExternalServiceError('cloudflare', 'Thiếu binding R2');
    }

    const formData = await c.req.formData();
    const fileEntry = formData.get('file');
    if (!fileEntry || typeof fileEntry === 'string') {
      throw new ValidationError('Vui lòng chọn tệp để tải lên R2');
    }

    const file = fileEntry as File;
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      throw new ValidationError('Kích thước tệp phải nằm trong khoảng 1 byte đến 5 MB');
    }

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      throw new ValidationError(`Định dạng .${ext || 'unknown'} không được hỗ trợ`);
    }

    const fileKey = `uploads/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    await r2.put(fileKey, await file.arrayBuffer(), {
      httpMetadata: {
        contentType: file.type || 'application/octet-stream',
      },
    });

    return c.json(
      {
        ok: true,
        data: {
          key: fileKey,
          url: `/api/files/${fileKey}`,
          size: file.size,
          contentType: file.type || 'application/octet-stream',
        },
      },
      201,
    );
  });
}
