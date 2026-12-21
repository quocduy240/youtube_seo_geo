import type { Hono } from 'hono';
import { requireAdminAuth } from '../../core/auth.middleware';
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import { purgeEdgeCachePaths } from '../../core/edge-cache';
import { ExternalServiceError, ValidationError } from '../../core/errors';
import type { WorkerBindings, WorkerExecutionContext } from '../../core/types';
import { sanitizeYmylText } from '../../modules/knowledge/domain/ymylGuard';
import { GeminiAtomExtractor } from '../../modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeRepository } from '../../modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../../modules/knowledge/infrastructure/kv-video.cache';
import { ExtractResearchUseCase } from '../../modules/research/application/extract-research.usecase';
import { chunkMarkdown } from '../../modules/research/domain/markdownChunker';
import { ResearchAiUnavailableError } from '../../modules/research/domain/research.types';
import { D1ResearchRepository } from '../../modules/research/infrastructure/researchRepository';

const MAX_REPORT_BYTES = 500_000;
const PURGE_PATHS = [
  '/api/v1/entities',
  '/api/v1/atoms',
  '/api/v1/briefs',
  '/api/v1/knowledge/schema',
  '/api/v1/knowledge/llms',
  '/api/v1/knowledge/gap-matrix',
  '/api/v1/knowledge/coverage',
];

async function readUpload(
  request: Request,
): Promise<{ content: string; filename: string; title: string }> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_REPORT_BYTES * 2) {
    throw new ValidationError('Báo cáo vượt quá 500 KB.');
  }
  if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') {
      throw new ValidationError('Thiếu tệp (trường "file").');
    }
    const upload = file as unknown as File;
    return {
      content: await upload.text(),
      filename: upload.name || 'report.md',
      title: String(form.get('title') ?? ''),
    };
  }
  const body = (await request.json().catch(() => null)) as {
    content?: unknown;
    filename?: unknown;
    title?: unknown;
  } | null;
  return {
    content: typeof body?.content === 'string' ? body.content : '',
    filename:
      typeof body?.filename === 'string' && body.filename ? body.filename : 'pasted-report.md',
    title: typeof body?.title === 'string' ? body.title : '',
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function registerResearchRoutes(
  app: Hono<WorkerBindings>,
  options?: { customTokenVerifier?: (token: string) => Promise<boolean> },
): void {
  const adminGuard = requireAdminAuth({ customTokenVerifier: options?.customTokenVerifier });

  app.get('/api/v1/research', adminGuard, async (c) => {
    const items = await new D1ResearchRepository(c.env.DB).list(100);
    c.header('Cache-Control', 'no-store');
    return c.json({ ok: true, data: items, meta: { total: items.length } });
  });

  app.post('/api/v1/research/upload', adminGuard, async (c) => {
    const upload = await readUpload(c.req.raw);
    const content = upload.content.normalize('NFC').trim();
    if (!/\.(md|markdown|txt)$/i.test(upload.filename)) {
      throw new ValidationError('Chỉ nhận tệp .md hoặc .txt.');
    }
    if (new TextEncoder().encode(content).byteLength > MAX_REPORT_BYTES) {
      throw new ValidationError('Báo cáo vượt quá 500 KB.');
    }
    const chunks = chunkMarkdown(content);
    if (chunks.length === 0) {
      throw new ValidationError('Báo cáo không có nội dung để tách.');
    }

    const repo = new D1ResearchRepository(c.env.DB);
    const contentHash = await sha256(content);
    const existing = await repo.findByHash(contentHash);
    if (existing) {
      return c.json({ ok: true, data: existing, meta: { reused: true } });
    }

    const r2 = resolveR2Binding(c.env);
    if (!r2) {
      throw new ExternalServiceError('cloudflare', 'Chưa cấu hình R2 bucket.');
    }
    const id = `res-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const r2Key = `research/${id}/source.md`;
    await r2.put(r2Key, content, {
      httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
    });
    const heading = content.match(/^#\s+(.+)$/m)?.[1] ?? '';
    const title = sanitizeYmylText(upload.title || heading || upload.filename).slice(0, 160);
    await repo.create({
      id,
      title,
      filename: upload.filename.slice(0, 160),
      r2Key,
      contentHash,
      charCount: content.length,
      chunkCount: chunks.length,
      uploadedBy: c.get('admin')?.email ?? 'admin',
    });
    return c.json({ ok: true, data: await repo.findById(id) }, 201);
  });

  app.post('/api/v1/research/:id/extract', adminGuard, async (c) => {
    if (!c.env.GEMINI_API_KEY?.trim()) {
      throw new ResearchAiUnavailableError();
    }
    const kv = resolveKvBinding(c.env);
    const r2 = resolveR2Binding(c.env);
    if (!kv || !r2) {
      throw new ExternalServiceError('cloudflare', 'Thiếu binding KV hoặc R2.');
    }
    const body = (await c.req.json().catch(() => null)) as { maxChunks?: number } | null;

    const useCase = new ExtractResearchUseCase({
      documents: new D1ResearchRepository(c.env.DB),
      readSource: async (document) => {
        const object = await r2.get(document.r2Key);
        if (!object) {
          throw new ExternalServiceError('cloudflare', 'Không tìm thấy tệp gốc trên R2.');
        }
        return object.text();
      },
      extractor: new GeminiAtomExtractor({
        apiKey: c.env.GEMINI_API_KEY,
        kv,
        dailyLimit:
          Number(c.env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT,
        model: c.env.GEMINI_MODEL,
      }),
      knowledge: new KnowledgeRepository(c.env.DB),
    });
    const result = await useCase.execute(c.req.param('id'), body?.maxChunks);

    await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    let ctx: WorkerExecutionContext | undefined;
    try {
      ctx = c.executionCtx as unknown as WorkerExecutionContext;
    } catch {
      ctx = undefined;
    }
    purgeEdgeCachePaths(
      c.env.PUBLIC_SITE_URL?.trim() || DEFAULT_PUBLIC_SITE_URL,
      PURGE_PATHS,
      ctx,
    );
    return c.json({ ok: true, data: result });
  });
}
