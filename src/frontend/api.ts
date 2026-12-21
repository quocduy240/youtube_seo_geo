import type {
  EntityRecord,
  KnowledgeAtom,
  SatelliteBriefRecord,
  SvgTemplateId,
} from '../core/geoTypes';
import type {
  ChannelRecord,
  ExportArtifact,
  ExportFormat,
  IngestJobRecord,
  VideoRecord,
  VideoSummary,
} from '../core/types';

export interface AuthStatusInfo {
  initialized: boolean;
  adminEmail: string;
  environment: string;
}

export interface ExportFormatMeta {
  format: ExportFormat;
  extension: string;
  contentType: string;
  description: string;
}

export interface ExportApiResult extends ExportArtifact {
  r2Key?: string;
  downloadUrl?: string;
}

export interface BootstrapPayload {
  siteUrl: string;
  authStatus: AuthStatusInfo;
  videos: VideoSummary[];
  totalVideos: number;
  channels: ChannelRecord[];
  jobs: IngestJobRecord[];
  exportFormats: ExportFormatMeta[];
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
    cached?: boolean;
  };
  error?: {
    code: string;
    message: string;
  };
}

let inMemoryAdminToken = '';

export function setAdminToken(token: string): void {
  inMemoryAdminToken = token.trim();
}

export function clearAdminToken(): void {
  inMemoryAdminToken = '';
}

export function hasAdminToken(): boolean {
  return inMemoryAdminToken.length > 0;
}

export function getAuthHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (inMemoryAdminToken) {
    headers.Authorization = `Bearer ${inMemoryAdminToken}`;
  }
  return headers;
}

function buildHeaders(extra?: Record<string, string>): HeadersInit {
  return getAuthHeaders(extra);
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
): Promise<{ data: T; meta?: ApiEnvelope<T>['meta'] }> {
  const response = await fetch(url, {
    ...init,
    headers: buildHeaders(init?.headers as Record<string, string> | undefined),
  });

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload?.ok || payload.data === undefined) {
    const message = payload?.error?.message || `Yêu cầu thất bại (HTTP ${response.status})`;
    throw new Error(message);
  }
  return { data: payload.data, meta: payload.meta };
}

export const apiClient = {
  async getBootstrap(): Promise<BootstrapPayload> {
    const { data } = await requestJson<BootstrapPayload>('/api/v1/bootstrap');
    return data;
  },

  async getAuthStatus(): Promise<AuthStatusInfo> {
    const { data } = await requestJson<AuthStatusInfo>('/api/auth/status');
    return data;
  },

  async setupAdminToken(token: string): Promise<{ adminEmail: string }> {
    const { data } = await requestJson<{ admin: { email: string } }>('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    setAdminToken(token);
    return { adminEmail: data.admin.email };
  },

  async verifyAdminToken(token: string): Promise<{ adminEmail: string }> {
    const response = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.trim()}`,
      },
    });
    const payload = (await response.json().catch(() => null)) as ApiEnvelope<{
      admin: { email: string };
    }> | null;
    if (!response.ok || !payload?.ok || !payload.data) {
      throw new Error(payload?.error?.message || 'Admin Token không hợp lệ');
    }
    setAdminToken(token);
    return { adminEmail: payload.data.admin.email };
  },

  async listVideos(params?: {
    q?: string;
    category?: string;
    page?: number;
    limit?: number;
  }): Promise<{ items: VideoSummary[]; total: number }> {
    const search = new URLSearchParams();
    if (params?.q) search.set('q', params.q);
    if (params?.category) search.set('category', params.category);
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    const { data, meta } = await requestJson<VideoSummary[]>(
      `/api/videos${qs ? `?${qs}` : ''}`,
    );
    return { items: data, total: meta?.total ?? data.length };
  },

  async getVideoBySlug(slug: string): Promise<{ video: VideoRecord; cached: boolean }> {
    const { data, meta } = await requestJson<VideoRecord>(
      `/api/videos/${encodeURIComponent(slug)}`,
    );
    return { video: data, cached: Boolean(meta?.cached) };
  },

  async createVideo(input: {
    title: string;
    seoTitle?: string;
    metaDescription?: string;
    speaker?: string;
    category?: string;
    youtubeUrl: string;
    thumbnailUrl?: string;
    tldrSummary?: string;
    keywords?: string[];
  }): Promise<VideoRecord> {
    const { data } = await requestJson<VideoRecord>('/api/videos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return data;
  },

  async updateVideo(
    id: string,
    patch: Partial<{
      title: string;
      seoTitle: string;
      metaDescription: string;
      speaker: string | null;
      category: string | null;
      thumbnailUrl: string | null;
      tldrSummary: string | null;
      keywords: string[];
    }>,
  ): Promise<VideoRecord> {
    const { data } = await requestJson<VideoRecord>(
      `/api/videos/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
    );
    return data;
  },

  async deleteVideo(id: string): Promise<void> {
    await requestJson(`/api/videos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async enrichVideoWithAi(id: string): Promise<VideoRecord> {
    const { data } = await requestJson<VideoRecord>(
      `/api/videos/${encodeURIComponent(id)}/enrich`,
      { method: 'POST' },
    );
    return data;
  },

  async ingestYouTubeUrl(input: {
    url: string;
    maxVideos: number;
    enrichWithAi: boolean;
  }): Promise<{ job: IngestJobRecord; videos: VideoRecord[] }> {
    const { data } = await requestJson<{
      job: IngestJobRecord;
      videos: VideoRecord[];
    }>('/api/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return data;
  },

  async listChannels(): Promise<ChannelRecord[]> {
    const { data } = await requestJson<ChannelRecord[]>('/api/channels');
    return data;
  },

  async listJobs(): Promise<IngestJobRecord[]> {
    const { data } = await requestJson<IngestJobRecord[]>('/api/jobs');
    return data;
  },

  async listExportFormats(): Promise<ExportFormatMeta[]> {
    const { data } = await requestJson<ExportFormatMeta[]>('/api/export/formats');
    return data;
  },

  async runExport(input: {
    format: ExportFormat;
    category?: string;
    fields?: string[];
    includeFullContent?: boolean;
    archiveToR2?: boolean;
  }): Promise<ExportApiResult> {
    const { data } = await requestJson<ExportApiResult>('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return data;
  },

  async uploadToR2(file: File): Promise<{ key: string; url: string; size: number }> {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await requestJson<{ key: string; url: string; size: number }>(
      '/api/upload',
      {
        method: 'POST',
        body: formData,
      },
    );
    return data;
  },

  async fetchTextEndpoint(
    path: '/llms.txt' | '/llms-full.txt' | '/sitemap.xml' | '/robots.txt' | '/api/v1/knowledge/llms',
  ): Promise<string> {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error(`Không thể tải ${path} (HTTP ${response.status})`);
    }
    return response.text();
  },

  async listEntities(): Promise<EntityRecord[]> {
    const { data } = await requestJson<EntityRecord[]>('/api/v1/entities');
    return data;
  },

  async listAtoms(): Promise<KnowledgeAtom[]> {
    const { data } = await requestJson<KnowledgeAtom[]>('/api/v1/atoms');
    return data;
  },

  async listBriefs(): Promise<SatelliteBriefRecord[]> {
    const { data } = await requestJson<SatelliteBriefRecord[]>('/api/v1/briefs');
    return data;
  },

  async listSvgTemplates(): Promise<
    Array<{
      id: SvgTemplateId;
      name: string;
      description: string;
      defaultTitle: string;
      defaultSubtitle: string;
      defaultItems: string[];
    }>
  > {
    const { data } = await requestJson<
      Array<{
        id: SvgTemplateId;
        name: string;
        description: string;
        defaultTitle: string;
        defaultSubtitle: string;
        defaultItems: string[];
      }>
    >('/api/v1/svg/templates');
    return data;
  },

  async runSatelliteExport(
    format: 'sql_d1' | 'kv_bulk' | 'satellite_md' | 'video_script_json',
  ): Promise<{
    format: string;
    filename: string;
    contentType: string;
    content: string;
    recordCount: number;
    generatedAt: string;
  }> {
    const { data } = await requestJson<{
      format: string;
      filename: string;
      contentType: string;
      content: string;
      recordCount: number;
      generatedAt: string;
    }>('/api/v1/export/satellite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format }),
    });
    return data;
  },
};
