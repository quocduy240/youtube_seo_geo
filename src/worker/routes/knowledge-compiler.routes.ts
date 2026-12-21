import { Hono, type Context } from 'hono';
import { requireAdminAuth } from '../../core/auth.middleware';
import {
  buildR2Key,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import { purgeEdgeCachePaths } from '../../core/edge-cache';
import { BlockedYmylClaimError, NotFoundError, ValidationError } from '../../core/errors';
import type { AtomStatus, SvgTemplateId } from '../../core/geoTypes';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { classifyYmylRisk } from '../../domain/services/RiskClassifier';
import { D1TranscriptLedgerRepository } from '../../infrastructure/transcript/D1TranscriptLedgerRepository';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { KnowledgeRepository } from '../../modules/knowledge/infrastructure/knowledgeRepository';
import { KnowledgeCompilerRepository } from '../../modules/knowledge/infrastructure/knowledgeCompilerRepository';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import { SatelliteTargetRepository } from '../../modules/knowledge/infrastructure/satelliteTargetRepository';
import {
  pushSignedSatelliteWebhook,
  validatePublicWebhookUrl,
} from '../../modules/knowledge/infrastructure/webhookPush';
import { renderDeterministicOgPng } from '../../modules/svg-renderer/ogPngEncoder';
import { isValidSvgTemplateId } from '../../modules/svg-renderer/templates';
import { serveKgWithKvL2 } from './kg-cache.helper';

const MAX_TRANSCRIPT_BYTES = 5 * 1024 * 1024;
const ALLOWED_TRANSCRIPT_EXT = /\.(srt|vtt|txt)$/i;
const VALID_ATOM_STATUSES: ReadonlySet<AtomStatus> = new Set(['draft', 'approved', 'archived']);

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

async function computeSha256ShortHex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeUploadedTranscript(rawText: string): string {
  const nfc = rawText.normalize('NFC').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return nfc
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Registers Phase 3–7 Master Knowledge Compiler endpoints:
 * - Manual transcript upload (`POST /api/v1/videos/:id/transcript`)
 * - Atom YMYL review workflow (`PATCH /api/v1/atoms/:id/status`)
 * - Entity deduplication / merge (`POST /api/v1/entities/merge`)
 * - Content Gap Heatmap (`GET /api/v1/knowledge/gap-matrix`)
 * - Zero-LLM GEO Coverage Score (`GET /api/v1/knowledge/coverage`)
 * - Satellite Targets CRUD (`GET/POST /api/v1/targets`, `DELETE /api/v1/targets/:id`)
 * - HMAC-SHA256 Signed Webhook Push (`POST /api/v1/briefs/:id/push`)
 * - Deterministic OpenGraph PNG (`GET /api/v1/og/:templateId.png`) cached in R2 + Edge Cache
 */
export function registerKnowledgeCompilerRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminGuard = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  app.post('/api/v1/videos/:id/transcript', adminGuard, async (c) => {
    const videoId = (c.req.param('id') ?? '').trim();
    if (!videoId) {
      throw new ValidationError('Thiếu mã video (:id).');
    }

    const r2 = resolveR2Binding(c.env);
    if (!r2) {
      throw new ValidationError('Chưa cấu hình R2 bucket để lưu trữ transcript.');
    }

    const videoRepo = new D1VideoRepository(c.env.DB);
    const existing = await videoRepo.findById(videoId);
    if (!existing) {
      throw new NotFoundError(`Không tìm thấy video (${videoId}).`);
    }

    const contentType = c.req.header('content-type') ?? '';
    let filename = 'transcript.txt';
    let rawContent = '';
    let byteLength = 0;

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const fileEntry = form.get('file');
      if (fileEntry && typeof fileEntry !== 'string') {
        const file = fileEntry as File;
        filename = file.name || 'transcript.txt';
        byteLength = file.size;
        if (byteLength > MAX_TRANSCRIPT_BYTES) {
          throw new ValidationError('Tệp transcript vượt quá giới hạn tối đa 5 MB.');
        }
        rawContent = await file.text();
      } else {
        const textField = form.get('content');
        filename = String(form.get('filename') ?? 'transcript.txt');
        rawContent = typeof textField === 'string' ? textField : '';
        byteLength = new TextEncoder().encode(rawContent).byteLength;
      }
    } else {
      const body = (await c.req.json().catch(() => null)) as {
        filename?: string;
        content?: string;
      } | null;
      filename = body?.filename?.trim() || 'transcript.txt';
      rawContent = body?.content ?? '';
      byteLength = new TextEncoder().encode(rawContent).byteLength;
    }

    if (!ALLOWED_TRANSCRIPT_EXT.test(filename)) {
      throw new ValidationError('Chỉ hỗ trợ tệp phụ đề .srt, .vtt hoặc .txt.');
    }
    if (byteLength <= 0 || !rawContent.trim()) {
      throw new ValidationError('Nội dung transcript không được để trống.');
    }
    if (byteLength > MAX_TRANSCRIPT_BYTES) {
      throw new ValidationError('Tệp transcript vượt quá giới hạn tối đa 5 MB.');
    }

    const normalizedText = normalizeUploadedTranscript(rawContent);
    const r2Key = buildR2Key.transcript(videoId);
    await r2.put(r2Key, normalizedText, {
      httpMetadata: { contentType: 'text/plain; charset=utf-8' },
      customMetadata: {
        videoId,
        filename: filename.normalize('NFC'),
        source: 'manual',
      },
    });

    const compilerRepo = new KnowledgeCompilerRepository(c.env.DB);
    await compilerRepo.updateVideoTranscript(videoId, r2Key, 'manual');

    const ledgerRepo = new D1TranscriptLedgerRepository(c.env.DB);
    const ledgerSaved = await ledgerRepo.saveTranscriptVersion({
      videoId,
      source: 'manual',
      rawContent,
      filenameHint: filename,
    });

    const kv = resolveKvBinding(c.env);
    if (kv) {
      await new KVVideoCache(kv).invalidateVideoSlug(existing.slug).catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      [
        '/api/v1/knowledge/coverage',
        '/api/videos',
        `/api/videos/${existing.slug}`,
        `/api/v1/videos/${videoId}/segments`,
      ],
      getSafeCtx(c),
    );

    return c.json(
      {
        ok: true,
        data: {
          videoId,
          r2TranscriptKey: r2Key,
          transcriptSource: 'manual',
          needsEnrich: true,
          characterCount: normalizedText.length,
          transcriptVersionId: ledgerSaved.version.id,
          transcriptFormat: ledgerSaved.format,
          segmentCount: ledgerSaved.segmentCount,
          reusedExistingVersion: ledgerSaved.reusedExisting,
        },
      },
      201,
    );
  });

  app.patch('/api/v1/atoms/:id/status', adminGuard, async (c) => {
    const atomId = (c.req.param('id') ?? '').trim();
    const body = (await c.req.json().catch(() => null)) as { status?: string } | null;
    const nextStatus = (body?.status ?? '').trim() as AtomStatus;

    if (!atomId || !VALID_ATOM_STATUSES.has(nextStatus)) {
      throw new ValidationError('Trạng thái hợp lệ gồm: draft, approved, archived.');
    }

    const admin = c.get('admin');
    const compilerRepo = new KnowledgeCompilerRepository(c.env.DB);
    if (nextStatus === 'approved') {
      const candidate = await compilerRepo.findAtomById(atomId);
      if (candidate) {
        const risk = classifyYmylRisk([
          candidate.title,
          candidate.blufAnswer,
          candidate.evidenceQuote,
          ...candidate.actionableSteps,
        ]);
        if (risk.level === 'blocked') {
          throw new BlockedYmylClaimError(
            'Không thể duyệt xuất bản Knowledge Atom chứa khẳng định y khoa cấm (YMYL blocked).',
            { reasons: risk.reasons },
          );
        }
      }
    }
    const updated = await compilerRepo.updateAtomStatus(
      atomId,
      nextStatus,
      admin?.email ?? 'quocduy240@gmail.com',
    );
    if (updated?.sourceType === 'research') {
      await new KnowledgeRepository(c.env.DB).setSatelliteBriefStatus(
        updated.slug,
        nextStatus === 'approved' ? 'ready' : 'draft',
      );
    }

    const kv = resolveKvBinding(c.env);
    if (kv) {
      await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      ['/api/v1/atoms', '/api/v1/briefs', '/api/v1/knowledge/schema', '/api/v1/knowledge/llms', '/api/v1/knowledge/coverage', '/api/v1/knowledge/gap-matrix'],
      getSafeCtx(c),
    );

    return c.json({ ok: true, data: updated });
  });

  app.post('/api/v1/entities/merge', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      sourceEntityId?: string;
      targetEntityId?: string;
    } | null;

    if (!body?.sourceEntityId?.trim() || !body?.targetEntityId?.trim()) {
      throw new ValidationError('Vui lòng cung cấp sourceEntityId và targetEntityId.');
    }

    const compilerRepo = new KnowledgeCompilerRepository(c.env.DB);
    const result = await compilerRepo.mergeEntities(body.sourceEntityId, body.targetEntityId);

    const kv = resolveKvBinding(c.env);
    if (kv) {
      await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    }
    purgeEdgeCachePaths(
      resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
      [
        '/api/v1/entities',
        '/api/v1/briefs',
        '/api/v1/knowledge/schema',
        '/api/v1/knowledge/llms',
        '/api/v1/knowledge/gap-matrix',
      ],
      getSafeCtx(c),
    );

    return c.json({ ok: true, data: result });
  });

  app.get('/api/v1/knowledge/gap-matrix', async (c) => {
    return serveKgWithKvL2({
      c,
      artifactKey: 'gap_matrix',
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      computeBody: async () => {
        const compilerRepo = new KnowledgeCompilerRepository(c.env.DB);
        const rows = await compilerRepo.getContentGapMatrix();
        return JSON.stringify({
          ok: true,
          data: rows,
          meta: {
            totalEntities: rows.length,
            totalGapCells: rows.reduce((sum, row) => sum + row.missingStages.length, 0),
          },
        });
      },
    });
  });

  app.get('/api/v1/knowledge/coverage', async (c) => {
    return serveKgWithKvL2({
      c,
      artifactKey: 'coverage',
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 180, staleWhileRevalidateSeconds: 600 },
      computeBody: async () => {
        const compilerRepo = new KnowledgeCompilerRepository(c.env.DB);
        const report = await compilerRepo.getGeoCoverageReport();
        return JSON.stringify({ ok: true, data: report });
      },
    });
  });

  app.get('/api/v1/targets', adminGuard, async (c) => {
    const targetRepo = new SatelliteTargetRepository(c.env.DB);
    const items = await targetRepo.listTargets(c.req.query('active') === '1');
    return c.json({ ok: true, data: items, meta: { total: items.length } });
  });

  app.post('/api/v1/targets', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      id?: string;
      siteName?: string;
      domain?: string;
      toneProfile?: string;
      defaultCta?: string | null;
      webhookUrl?: string | null;
      active?: boolean;
    } | null;

    if (!body?.siteName?.trim() || !body?.domain?.trim()) {
      throw new ValidationError('Vui lòng nhập tên site (siteName) và tên miền (domain).');
    }
    if (body.webhookUrl && body.webhookUrl.trim()) {
      validatePublicWebhookUrl(body.webhookUrl);
    }

    const targetRepo = new SatelliteTargetRepository(c.env.DB);
    const saved = await targetRepo.upsertTarget({
      id: body.id,
      siteName: body.siteName,
      domain: body.domain,
      toneProfile: body.toneProfile,
      defaultCta: body.defaultCta,
      webhookUrl: body.webhookUrl,
      active: body.active,
    });

    return c.json({ ok: true, data: saved }, 201);
  });

  app.delete('/api/v1/targets/:id', adminGuard, async (c) => {
    const id = (c.req.param('id') ?? '').trim();
    if (!id) {
      throw new ValidationError('Thiếu mã site vệ tinh (:id).');
    }
    const targetRepo = new SatelliteTargetRepository(c.env.DB);
    const deleted = await targetRepo.deleteTarget(id);
    if (!deleted) {
      throw new NotFoundError(`Không tìm thấy site vệ tinh (${id}).`);
    }
    return c.json({ ok: true, data: { deletedId: id } });
  });

  app.post('/api/v1/briefs/:id/push', adminGuard, async (c) => {
    const briefIdOrSlug = (c.req.param('id') ?? '').trim();
    const body = (await c.req.json().catch(() => null)) as {
      targetId?: string;
      domain?: string;
      webhookUrl?: string;
    } | null;

    const targetRepo = new SatelliteTargetRepository(c.env.DB);
    const brief = await targetRepo.findBriefByIdOrSlug(briefIdOrSlug);
    if (!brief) {
      throw new NotFoundError(`Không tìm thấy Satellite Brief (${briefIdOrSlug}).`);
    }

    const target = body?.targetId?.trim()
      ? await targetRepo.findTargetById(body.targetId)
      : body?.domain?.trim()
        ? await targetRepo.findTargetByDomain(body.domain)
        : null;

    const webhookUrl = body?.webhookUrl?.trim() || target?.webhookUrl?.trim() || '';
    if (!webhookUrl) {
      throw new ValidationError(
        'Vui lòng cung cấp webhookUrl hợp lệ hoặc gán webhook_url cho site vệ tinh trước khi đẩy bài.',
      );
    }

    const signingSecret =
      c.env.WEBHOOK_SIGNING_SECRET?.trim() || c.env.ADMIN_TOKEN?.trim() || '';
    if (!signingSecret) {
      throw new ValidationError(
        'Chưa cấu hình WEBHOOK_SIGNING_SECRET hoặc ADMIN_TOKEN để ký HMAC-SHA256.',
      );
    }

    const pushResult = await pushSignedSatelliteWebhook({
      webhookUrl,
      signingSecret,
      payload: {
        event: 'satellite_brief.published',
        source: resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url),
        target: target
          ? {
              id: target.id,
              siteName: target.siteName,
              domain: target.domain,
              toneProfile: target.toneProfile,
              defaultCta: target.defaultCta,
            }
          : null,
        brief,
        pushedAt: new Date().toISOString(),
      },
    });

    return c.json({ ok: true, data: pushResult });
  });

  app.get('/api/v1/og/:templateFile', async (c) => {
    const rawParam = (c.req.param('templateFile') ?? '').trim();
    const templateId = rawParam.replace(/\.png$/i, '');
    if (!isValidSvgTemplateId(templateId)) {
      throw new ValidationError(
        'Template OpenGraph không hợp lệ. Hỗ trợ: yin_yang_balance.png, habit_loop.png, remedy_protocol.png, comparison_matrix.png.',
      );
    }

    const title = (c.req.query('title') ?? '').trim().normalize('NFC');
    const hash = await computeSha256ShortHex(`${templateId}:${title}`);
    const etag = `W/"og-${templateId}-${hash}"`;

    if (c.req.header('if-none-match') === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        },
      });
    }

    const r2 = resolveR2Binding(c.env);
    const r2Key = buildR2Key.ogPng(templateId, hash);
    let pngBytes: Uint8Array | null = null;

    if (r2) {
      const cachedObj = await r2.get(r2Key);
      if (cachedObj) {
        pngBytes = new Uint8Array(await cachedObj.arrayBuffer());
      }
    }

    if (!pngBytes) {
      pngBytes = await renderDeterministicOgPng(templateId as SvgTemplateId, title);
      if (r2) {
        const writeTask = r2
          .put(r2Key, pngBytes, {
            httpMetadata: { contentType: 'image/png' },
            customMetadata: { templateId, hash },
          })
          .catch(() => undefined);
        const ctx = getSafeCtx(c);
        if (ctx) {
          ctx.waitUntil(writeTask);
        } else {
          await writeTask;
        }
      }
    }

    return new Response(pngBytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
        'X-OG-Template': templateId,
      },
    });
  });
}
