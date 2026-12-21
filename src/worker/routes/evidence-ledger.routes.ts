import { Hono, type Context } from 'hono';
import { requireAdminAuth } from '../../core/auth.middleware';
import { createEdgeCachedResponse, matchEdgeCache } from '../../core/edge-cache';
import { ValidationError } from '../../core/errors';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { verifyEvidenceQuote } from '../../domain/services/EvidenceVerifier';
import { classifyYmylRisk } from '../../domain/services/RiskClassifier';
import { D1TranscriptLedgerRepository } from '../../infrastructure/transcript/D1TranscriptLedgerRepository';

function getSafeCtx(c: Context<WorkerBindings>): WorkerExecutionContext | undefined {
  try {
    return c.executionCtx as unknown as WorkerExecutionContext;
  } catch {
    return undefined;
  }
}

/**
 * Registers GĐ 1 & GĐ 2 Transcript Ledger & Evidence Verification routes:
 * - `GET /api/v1/segments/search?q=&videoId=&limit=` (public Edge-cached Vietnamese `đ->d` FTS5 search with `&t=Xs` links)
 * - `GET /api/v1/videos/:id/segments` (public Edge-cached active transcript segments)
 * - `POST /api/v1/evidence/verify` (admin deterministic EvidenceVerifier + YMYL RiskClassifier check)
 */
export function registerEvidenceLedgerRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminGuard = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  app.get('/api/v1/segments/search', async (c) => {
    const query = (c.req.query('q') ?? '').trim();
    if (!query) {
      throw new ValidationError('Vui lòng nhập từ khóa tìm kiếm (?q=...).');
    }

    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const videoId = c.req.query('videoId')?.trim() || undefined;
    const limit = Number.parseInt(c.req.query('limit') ?? '20', 10) || 20;
    const ledger = new D1TranscriptLedgerRepository(c.env.DB);
    const hits = await ledger.searchSegments({ query, videoId, limit });

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({
        ok: true,
        data: hits,
        meta: { query, total: hits.length },
      }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      ctx: getSafeCtx(c),
    });
  });

  app.get('/api/v1/videos/:id/segments', async (c) => {
    const videoId = (c.req.param('id') ?? '').trim();
    if (!videoId) {
      throw new ValidationError('Thiếu mã video (:id).');
    }

    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const limit = Number.parseInt(c.req.query('limit') ?? '500', 10) || 500;
    const ledger = new D1TranscriptLedgerRepository(c.env.DB);
    const [version, segments] = await Promise.all([
      ledger.getActiveVersion(videoId),
      ledger.listActiveSegmentsByVideo(videoId, limit),
    ]);

    return createEdgeCachedResponse({
      request: c.req.raw,
      body: JSON.stringify({
        ok: true,
        data: { version, segments },
        meta: { videoId, total: segments.length },
      }),
      contentType: 'application/json; charset=utf-8',
      cacheOptions: { browserTtlSeconds: 60, edgeTtlSeconds: 300, staleWhileRevalidateSeconds: 900 },
      ctx: getSafeCtx(c),
    });
  });

  app.post('/api/v1/evidence/verify', adminGuard, async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      videoId?: string;
      quote?: string;
      claimText?: string;
      segmentIds?: string[];
    } | null;

    if (!body?.videoId?.trim() || !body?.quote?.trim()) {
      throw new ValidationError('Cần cung cấp videoId và quote để kiểm chứng bằng chứng.');
    }

    const ledger = new D1TranscriptLedgerRepository(c.env.DB);
    const activeSegments = await ledger.listActiveSegmentsByVideo(body.videoId.trim(), 1000);
    const selectedSegments =
      body.segmentIds && body.segmentIds.length > 0
        ? activeSegments.filter((seg) => body.segmentIds!.includes(seg.id))
        : activeSegments;

    const verification = verifyEvidenceQuote({
      quote: body.quote,
      citedSegments: selectedSegments,
    });
    const risk = classifyYmylRisk([body.claimText ?? '', body.quote]);
    const effectiveRisk =
      risk.level === 'blocked'
        ? 'blocked'
        : risk.level === 'high' || verification.riskFlag === 'high'
          ? 'high'
          : 'normal';

    return c.json({
      ok: true,
      data: {
        verification,
        risk: {
          level: effectiveRisk,
          reasons: [
            ...risk.reasons,
            ...(verification.precedingNegationWord
              ? [`negation_boundary:${verification.precedingNegationWord}`]
              : []),
          ],
        },
        youtubeTimestampUrl: verification.verified
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(body.videoId.trim())}&t=${Math.floor(verification.startMs / 1000)}s`
          : null,
      },
    });
  });
}
