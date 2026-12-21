import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { DEFAULT_PUBLIC_SITE_URL, resolveKvBinding } from '../../core/config';
import {
  createEdgeCachedResponse,
  matchEdgeCache,
  purgeEdgeCachePaths,
} from '../../core/edge-cache';
import { ValidationError } from '../../core/errors';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { auditArticle } from '../../domain/article/ArticleAuditor';
import { ArticleNotFoundError } from '../../domain/article/article.errors';
import { composeArticleServices } from '../../infrastructure/article/composeArticle';
import { D1ArticleRepository } from '../../infrastructure/article/D1ArticleRepository';
import {
  articleEditPayloadSchema,
  parseArticlePackage,
} from '../../interfaces/article/articlePackage';
import {
  renderArticleBrief,
  renderArticleHtml,
} from '../../interfaces/article/articleRenderers';
import { requireAdminAuth } from '../../core/auth.middleware';
import { D1VideoRepository } from '../../modules/knowledge/infrastructure/d1-video.repo';
import { KnowledgeRepository } from '../../modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import { ApproveArticle } from '../../use-cases/approveArticle';
import { buildArticle } from '../../use-cases/buildArticle';
import { SaveEditedArticle } from '../../use-cases/editArticle';
import { ImportArticle } from '../../use-cases/importArticle';

const SAFE_SLUG_REGEX = /^[a-z0-9-]{1,120}$/;
const SAFE_VIDEO_ID_REGEX = /^[\w-]{6,20}$/;

const buildFromVideoSchema = z.object({
  primaryKeyword: z.string().trim().max(200).optional(),
  disclaimer: z.string().trim().max(4000).optional(),
});

const approveArticleSchema = z.object({
  seenRevision: z.number().int().min(1),
});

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

async function invalidateArticleCaches(
  c: Context<WorkerBindings>,
  slug: string,
): Promise<void> {
  const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
  const kv = resolveKvBinding(c.env);
  if (kv) {
    await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
  }
  purgeEdgeCachePaths(siteUrl, ['/sitemap.xml', `/bai/${slug}`], getSafeCtx(c));
}

function assertValidSlug(raw: string): string {
  const slug = raw.trim();
  if (!SAFE_SLUG_REGEX.test(slug)) {
    throw new ValidationError('Slug bài viết không hợp lệ');
  }
  return slug;
}

/**
 * Registers Admin Article Studio API (`/api/v1/articles/*`) and public Edge-SSR
 * article pages (`/bai/:slug`, publishable revisions only).
 */
export function registerArticleRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminAuth = requireAdminAuth({
    customTokenVerifier: options?.customTokenVerifier,
  });

  app.use('/api/v1/articles', adminAuth);
  app.use('/api/v1/articles/*', adminAuth);

  app.get('/api/v1/articles', async (c) => {
    const repo = new D1ArticleRepository(c.env.DB);
    const items = await repo.list(200);
    const summaries = items.map(({ article, revision, videoId }) => {
      const audit = auditArticle(article);
      return {
        slug: article.slug,
        videoId,
        revision,
        title: article.title,
        primaryKeyword: article.primaryKeyword,
        author: article.author,
        updatedAt: article.updatedAt,
        score: audit.score,
        publishable: audit.publishable,
        blockingCount: audit.issues.filter((i) => i.blocking).length,
        advisoryCount: audit.issues.filter((i) => !i.blocking).length,
        sectionCount: article.sections.length,
        publicUrl: audit.publishable ? `/bai/${article.slug}` : null,
      };
    });

    return c.json({ ok: true, data: summaries });
  });

  app.get('/api/v1/articles/:slug', async (c) => {
    const slug = assertValidSlug(c.req.param('slug'));
    const repo = new D1ArticleRepository(c.env.DB);
    const stored = await repo.latest(slug);
    if (!stored) {
      throw new ArticleNotFoundError(slug);
    }
    const audit = auditArticle(stored.article);
    return c.json({
      ok: true,
      data: {
        article: stored.article,
        revision: stored.revision,
        videoId: stored.videoId,
        audit,
        publicUrl: audit.publishable ? `/bai/${slug}` : null,
      },
    });
  });

  app.post('/api/v1/articles/from-video/:videoId', async (c) => {
    const videoId = c.req.param('videoId').trim();
    if (!SAFE_VIDEO_ID_REGEX.test(videoId)) {
      throw new ValidationError('Mã videoId không hợp lệ');
    }

    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = buildFromVideoSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError('Tham số tạo bài viết không hợp lệ', parsed.error.flatten());
    }

    const videoRepo = new D1VideoRepository(c.env.DB);
    const video = await videoRepo.findById(videoId);
    if (!video) {
      throw new ArticleNotFoundError(videoId);
    }

    const knowledgeRepo = new KnowledgeRepository(c.env.DB);
    const atoms = await knowledgeRepo.listAtoms({
      videoId,
      status: 'approved',
      limit: 30,
    });

    const { repo, transcripts } = composeArticleServices(c.env);
    const segments = await transcripts.segmentsOf(videoId);
    const article = buildArticle({
      video: { id: video.id, slug: video.slug, title: video.title },
      atoms,
      segments,
      primaryKeyword: parsed.data.primaryKeyword ?? '',
      disclaimer: parsed.data.disclaimer ?? '',
      now: new Date().toISOString(),
    });

    const revision = await repo.append(article, videoId, 'build');
    const audit = auditArticle(article);
    await invalidateArticleCaches(c, article.slug);

    return c.json(
      {
        ok: true,
        data: {
          article,
          revision,
          videoId,
          audit,
          publicUrl: audit.publishable ? `/bai/${article.slug}` : null,
        },
      },
      201,
    );
  });

  app.put('/api/v1/articles/:slug', async (c) => {
    const slug = assertValidSlug(c.req.param('slug'));
    const rawBody = await c.req.json().catch(() => null);
    const parsed = articleEditPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError('Dữ liệu chỉnh sửa bài viết không hợp lệ', parsed.error.flatten());
    }

    const { repo, transcripts } = composeArticleServices(c.env);
    const saver = new SaveEditedArticle(repo, transcripts, () => new Date().toISOString());
    const saved = await saver.execute(slug, parsed.data);
    await invalidateArticleCaches(c, slug);

    return c.json({
      ok: true,
      data: {
        ...saved,
        publicUrl: saved.audit.publishable ? `/bai/${slug}` : null,
      },
    });
  });

  app.post('/api/v1/articles/import', async (c) => {
    const raw = await c.req.text();
    const article = parseArticlePackage(raw);
    const { repo, transcripts } = composeArticleServices(c.env);
    const importer = new ImportArticle(repo, transcripts);
    const imported = await importer.execute(article);
    await invalidateArticleCaches(c, imported.slug);

    return c.json(
      {
        ok: true,
        data: {
          ...imported,
          publicUrl: imported.audit.publishable ? `/bai/${imported.slug}` : null,
        },
      },
      201,
    );
  });

  app.get('/api/v1/articles/:slug/export', async (c) => {
    const slug = assertValidSlug(c.req.param('slug'));
    const format = (c.req.query('format') ?? 'html').trim().toLowerCase();
    if (format !== 'html' && format !== 'md') {
      throw new ValidationError('Định dạng xuất bài chỉ hỗ trợ html hoặc md');
    }

    const repo = new D1ArticleRepository(c.env.DB);
    const stored = await repo.latest(slug);
    if (!stored) {
      throw new ArticleNotFoundError(slug);
    }

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    if (format === 'md') {
      return new Response(renderArticleBrief(stored.article), {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${slug}-aistudio.md"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return new Response(
      renderArticleHtml(stored.article, { siteUrl, includePackageScript: true }),
      {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': `attachment; filename="${slug}.html"`,
          'Cache-Control': 'no-store',
        },
      },
    );
  });

  app.post('/api/v1/articles/:slug/approve', async (c) => {
    const slug = assertValidSlug(c.req.param('slug'));
    const rawBody = await c.req.json().catch(() => null);
    const parsed = approveArticleSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError('Thiếu seenRevision hợp lệ để duyệt bài', parsed.error.flatten());
    }

    const repo = new D1ArticleRepository(c.env.DB);
    const approver = new ApproveArticle(repo);
    const approved = await approver.execute(slug, parsed.data.seenRevision);
    await invalidateArticleCaches(c, slug);

    return c.json({
      ok: true,
      data: {
        ...approved,
        publicUrl: approved.audit.publishable ? `/bai/${slug}` : null,
      },
    });
  });

  app.post('/api/v1/articles/:slug/upgrade', async (c) => {
    const slug = assertValidSlug(c.req.param('slug'));
    const dryRun = c.req.query('dryRun') === '1';
    const { upgrade } = composeArticleServices(c.env);
    const result = await upgrade.execute(slug, { dryRun });

    if (!dryRun && result.planned.length > result.rejected.length) {
      await invalidateArticleCaches(c, slug);
    }

    return c.json({ ok: true, data: result });
  });

  app.get('/bai/:slug', async (c) => {
    const slug = c.req.param('slug').trim();
    if (!SAFE_SLUG_REGEX.test(slug)) {
      return c.text('Không tìm thấy bài viết', 404, { 'Cache-Control': 'no-store' });
    }

    const edgeHit = await matchEdgeCache(c.req.raw);
    if (edgeHit) return edgeHit;

    const repo = new D1ArticleRepository(c.env.DB);
    const stored = await repo.latest(slug);
    if (!stored) {
      return c.text('Không tìm thấy bài viết', 404, { 'Cache-Control': 'no-store' });
    }

    const audit = auditArticle(stored.article);
    if (!audit.publishable) {
      return c.text('Bài viết chưa đủ điều kiện xuất bản công khai', 404, {
        'Cache-Control': 'no-store',
      });
    }

    const siteUrl = resolveSiteUrl(c.env.PUBLIC_SITE_URL, c.req.url);
    const html = renderArticleHtml(stored.article, {
      siteUrl,
      includePackageScript: false,
    });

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
}
