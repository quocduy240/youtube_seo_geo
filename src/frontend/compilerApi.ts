import type {
  AtomStatus,
  ContentGapRow,
  GeoCoverageReport,
  KnowledgeAtom,
  SatelliteTargetRecord,
} from '../core/geoTypes';
import { getAuthHeaders } from './api';

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  meta?: Record<string, unknown>;
  error?: { code: string; message: string };
}

async function requestCompilerJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export const compilerApi = {
  async updateAtomStatus(atomId: string, status: AtomStatus): Promise<KnowledgeAtom> {
    return requestCompilerJson<KnowledgeAtom>(
      `/api/v1/atoms/${encodeURIComponent(atomId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      },
    );
  },

  async mergeEntities(
    sourceEntityId: string,
    targetEntityId: string,
  ): Promise<{ mergedIntoId: string; movedLinks: number; updatedBriefs: number }> {
    return requestCompilerJson('/api/v1/entities/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceEntityId, targetEntityId }),
    });
  },

  async getContentGapMatrix(): Promise<ContentGapRow[]> {
    return requestCompilerJson<ContentGapRow[]>('/api/v1/knowledge/gap-matrix');
  },

  async getGeoCoverage(): Promise<GeoCoverageReport> {
    return requestCompilerJson<GeoCoverageReport>('/api/v1/knowledge/coverage');
  },

  async listTargets(): Promise<SatelliteTargetRecord[]> {
    return requestCompilerJson<SatelliteTargetRecord[]>('/api/v1/targets');
  },

  async upsertTarget(input: {
    siteName: string;
    domain: string;
    toneProfile?: string;
    defaultCta?: string;
    webhookUrl?: string;
  }): Promise<SatelliteTargetRecord> {
    return requestCompilerJson<SatelliteTargetRecord>('/api/v1/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  async deleteTarget(targetId: string): Promise<{ deletedId: string }> {
    return requestCompilerJson<{ deletedId: string }>(
      `/api/v1/targets/${encodeURIComponent(targetId)}`,
      { method: 'DELETE' },
    );
  },

  async pushBriefToTarget(
    briefIdOrSlug: string,
    input: { targetId?: string; domain?: string; webhookUrl?: string },
  ): Promise<{
    delivered: boolean;
    statusCode: number;
    signatureHeader: string;
    timestamp: string;
    targetUrl: string;
  }> {
    return requestCompilerJson(
      `/api/v1/briefs/${encodeURIComponent(briefIdOrSlug)}/push`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
  },

  async uploadVideoTranscript(
    videoId: string,
    file: File,
  ): Promise<{
    videoId: string;
    r2TranscriptKey: string;
    transcriptSource: string;
    needsEnrich: boolean;
    characterCount: number;
  }> {
    const formData = new FormData();
    formData.append('file', file);
    return requestCompilerJson(`/api/v1/videos/${encodeURIComponent(videoId)}/transcript`, {
      method: 'POST',
      body: formData,
    });
  },

  async cloudWarmup(): Promise<{
    warmedKeys: string[];
    warmedVideos: number;
    totalBytes: number;
    generatedAt: string;
  }> {
    return requestCompilerJson('/api/v1/cloud/warmup', {
      method: 'POST',
    });
  },

  async cloudBackupToR2(): Promise<{
    snapshotId: string;
    r2Key: string;
    downloadUrl: string;
    bytes: number;
    counts: Record<string, number>;
    generatedAt: string;
  }> {
    return requestCompilerJson('/api/v1/cloud/backup', {
      method: 'POST',
    });
  },

  async cloudImportSnapshot(payload: unknown): Promise<{
    imported: Record<string, number>;
    warmedKeys: string[];
  }> {
    return requestCompilerJson('/api/v1/cloud/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },
};
