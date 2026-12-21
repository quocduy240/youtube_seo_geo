import type { AuditReport } from '../domain/article/ArticleAuditor';
import type { Article } from '../domain/article/article.types';
import type { ArticleEditInput } from '../use-cases/editArticle';
import type { UpgradeResult } from '../use-cases/upgradeArticle';
import { getAuthHeaders } from './api';

export interface ArticleSummaryItem {
  slug: string;
  videoId: string;
  revision: number;
  title: string;
  primaryKeyword: string;
  author: string;
  updatedAt: string;
  score: number;
  publishable: boolean;
  blockingCount: number;
  advisoryCount: number;
  sectionCount: number;
  publicUrl: string | null;
}

export interface ArticleDetailPayload {
  article: Article;
  revision: number;
  videoId: string;
  audit: AuditReport;
  publicUrl: string | null;
}

export interface ArticleImportPayload {
  slug: string;
  revision: number;
  audit: AuditReport;
  publicUrl: string | null;
}

export interface ArticleApprovePayload {
  revision: number;
  audit: AuditReport;
  publicUrl: string | null;
}

export interface UploadedImagePayload {
  key: string;
  url: string;
  size: number;
  contentType: string;
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function requestArticleJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: getAuthHeaders(init?.headers as Record<string, string> | undefined),
  });
  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload?.ok || payload.data === undefined) {
    throw new Error(payload?.error?.message || `Yêu cầu thất bại (HTTP ${response.status})`);
  }
  return payload.data;
}

export const articleApi = {
  listArticles(): Promise<ArticleSummaryItem[]> {
    return requestArticleJson<ArticleSummaryItem[]>('/api/v1/articles');
  },

  getArticle(slug: string): Promise<ArticleDetailPayload> {
    return requestArticleJson<ArticleDetailPayload>(
      `/api/v1/articles/${encodeURIComponent(slug)}`,
    );
  },

  createFromVideo(
    videoId: string,
    payload: { primaryKeyword?: string; disclaimer?: string },
  ): Promise<ArticleDetailPayload> {
    return requestArticleJson<ArticleDetailPayload>(
      `/api/v1/articles/from-video/${encodeURIComponent(videoId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  },

  saveEditedArticle(
    slug: string,
    payload: ArticleEditInput,
  ): Promise<{ article: Article; revision: number; audit: AuditReport; publicUrl: string | null }> {
    return requestArticleJson(
      `/api/v1/articles/${encodeURIComponent(slug)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
  },

  importArticlePackage(rawText: string): Promise<ArticleImportPayload> {
    return requestArticleJson<ArticleImportPayload>('/api/v1/articles/import', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: rawText,
    });
  },

  async exportArticleText(
    slug: string,
    format: 'html' | 'md',
  ): Promise<{ content: string; filename: string; contentType: string }> {
    const response = await fetch(
      `/api/v1/articles/${encodeURIComponent(slug)}/export?format=${format}`,
      { headers: getAuthHeaders() },
    );
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as ApiEnvelope<unknown> | null;
      throw new Error(payload?.error?.message || `Không thể xuất bài viết (HTTP ${response.status})`);
    }
    const content = await response.text();
    const filename = format === 'md' ? `${slug}-aistudio.md` : `${slug}.html`;
    const contentType =
      format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8';
    return { content, filename, contentType };
  },

  upgradeArticle(slug: string, dryRun: boolean): Promise<UpgradeResult> {
    return requestArticleJson<UpgradeResult>(
      `/api/v1/articles/${encodeURIComponent(slug)}/upgrade${dryRun ? '?dryRun=1' : ''}`,
      { method: 'POST' },
    );
  },

  approveArticle(slug: string, seenRevision: number): Promise<ArticleApprovePayload> {
    return requestArticleJson<ArticleApprovePayload>(
      `/api/v1/articles/${encodeURIComponent(slug)}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seenRevision }),
      },
    );
  },

  async uploadArticleImage(file: File): Promise<UploadedImagePayload> {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      throw new Error('Chỉ hỗ trợ ảnh định dạng PNG, JPG, WebP hoặc GIF.');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error('Ảnh vượt quá giới hạn tối đa 5 MB.');
    }

    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/api/upload', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
    });
    const payload = (await response.json().catch(() => null)) as ApiEnvelope<UploadedImagePayload> | null;
    if (!response.ok || !payload?.ok || !payload.data) {
      throw new Error(payload?.error?.message || `Tải ảnh thất bại (HTTP ${response.status})`);
    }
    return payload.data;
  },
};
