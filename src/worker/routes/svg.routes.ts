import { Hono, type Context } from 'hono';
import { createEdgeCachedResponse, matchEdgeCache } from '../../core/edge-cache';
import { ValidationError } from '../../core/errors';
import type { SvgTemplateId } from '../../core/geoTypes';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import {
  isValidSvgTemplateId,
  listSvgTemplates,
  renderSvgTemplate,
} from '../../modules/svg-renderer/templates';

function getSafeCtx(c: Context<WorkerBindings>): WorkerExecutionContext | undefined {
  try {
    return c.executionCtx as unknown as WorkerExecutionContext;
  } catch {
    return undefined;
  }
}

/**
 * Registers deterministic Zero-LLM SVG infographic routes (`/api/v1/svg/templates`
 * and `/api/v1/svg/:templateId`) with Cloudflare Edge Cache + ETag/304 support.
 */
export function registerSvgRoutes(app: Hono<WorkerBindings>): void {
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
}
