import type { KVNamespace } from '@cloudflare/workers-types';
import { CACHE_TTL_SECONDS, buildKvKey } from '../../../core/config';
import type { IngestJobRecord, VideoRecord } from '../../../core/types';
import type { VideoCachePort } from '../domain/video.repository';

/**
 * Cloudflare KV edge cache adapter for SEO video pages, GEO artifacts, and job status.
 */
export class KVVideoCache implements VideoCachePort {
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  public async getVideoBySlug(slug: string): Promise<VideoRecord | null> {
    const raw = await this.kv.get(buildKvKey.videoSeo(slug));
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as VideoRecord;
    } catch {
      return null;
    }
  }

  public async setVideoBySlug(video: VideoRecord): Promise<void> {
    await this.kv.put(buildKvKey.videoSeo(video.slug), JSON.stringify(video), {
      expirationTtl: CACHE_TTL_SECONDS.videoSeo,
    });
  }

  public async invalidateVideoSlug(slug: string): Promise<void> {
    await this.kv.delete(buildKvKey.videoSeo(slug));
  }

  public async getLlmsTxt(full = false): Promise<string | null> {
    return this.kv.get(buildKvKey.llmsTxt(full));
  }

  public async setLlmsTxt(content: string, full = false): Promise<void> {
    await this.kv.put(buildKvKey.llmsTxt(full), content, {
      expirationTtl: CACHE_TTL_SECONDS.llmsTxt,
    });
  }

  public async getSitemapXml(): Promise<string | null> {
    return this.kv.get(buildKvKey.sitemapXml());
  }

  public async setSitemapXml(xml: string): Promise<void> {
    await this.kv.put(buildKvKey.sitemapXml(), xml, {
      expirationTtl: CACHE_TTL_SECONDS.sitemapXml,
    });
  }

  public async getJobStatus(jobId: string): Promise<IngestJobRecord | null> {
    const raw = await this.kv.get(buildKvKey.jobStatus(jobId));
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as IngestJobRecord;
    } catch {
      return null;
    }
  }

  public async setJobStatus(job: IngestJobRecord): Promise<void> {
    await this.kv.put(buildKvKey.jobStatus(job.id), JSON.stringify(job), {
      expirationTtl: CACHE_TTL_SECONDS.jobStatus,
    });
  }

  public async getBootstrap<T>(): Promise<T | null> {
    const raw = await this.kv.get(buildKvKey.bootstrap());
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  public async setBootstrap(payload: unknown): Promise<void> {
    await this.kv.put(buildKvKey.bootstrap(), JSON.stringify(payload), {
      expirationTtl: CACHE_TTL_SECONDS.bootstrap,
    });
  }

  public async invalidateGeoCaches(): Promise<void> {
    await Promise.all([
      this.kv.delete(buildKvKey.bootstrap()),
      this.kv.delete(buildKvKey.llmsTxt(false)),
      this.kv.delete(buildKvKey.llmsTxt(true)),
      this.kv.delete(buildKvKey.sitemapXml()),
    ]);
  }
}
