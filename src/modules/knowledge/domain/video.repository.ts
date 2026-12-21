import type {
  IngestJobRecord,
  VideoRecord,
  VideoSummary,
} from '../../../core/types';

/**
 * Filter parameters for full-text and faceted search over the knowledge base.
 */
export interface VideoSearchFilter {
  query?: string;
  channelId?: string;
  speaker?: string;
  category?: string;
  page?: number;
  limit?: number;
}

/**
 * Paginated list of compact video summaries (< 50 KB edge payload friendly).
 */
export interface PaginatedVideoSummaries {
  items: VideoSummary[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Upsert payload for inserting or updating a video knowledge record in D1.
 */
export type VideoUpsertInput = Omit<VideoRecord, 'createdAt' | 'updatedAt'>;

/**
 * Filter criteria used when selecting videos for the Export Engine.
 */
export interface VideoExportFilter {
  videoIds?: string[];
  channelId?: string;
  category?: string;
  limit?: number;
}

/**
 * Raw metadata fields safe to refresh during automated channel/cron re-sync
 * without overwriting human-edited SEO/GEO fields.
 */
export interface VideoMetadataRefreshInput {
  id: string;
  channelId?: string | null;
  title: string;
  publishedAt: string | null;
  durationIso: string | null;
  thumbnailUrl: string | null;
  r2RawKey: string | null;
  r2TranscriptKey: string | null;
}

/**
 * Domain repository port for querying and persisting videos in Cloudflare D1.
 */
export interface VideoRepository {
  upsert(video: VideoUpsertInput): Promise<VideoRecord>;
  refreshMetadata(input: VideoMetadataRefreshInput): Promise<VideoRecord | null>;
  findById(id: string): Promise<VideoRecord | null>;
  findBySlug(slug: string): Promise<VideoRecord | null>;
  searchSummaries(filter: VideoSearchFilter): Promise<PaginatedVideoSummaries>;
  listForExport(filter?: VideoExportFilter): Promise<VideoRecord[]>;
  listAllForGeo(limit?: number): Promise<VideoRecord[]>;
  deleteById(id: string): Promise<boolean>;
}

/**
 * Edge caching port backed by Cloudflare KV.
 */
export interface VideoCachePort {
  getVideoBySlug(slug: string): Promise<VideoRecord | null>;
  setVideoBySlug(video: VideoRecord): Promise<void>;
  invalidateVideoSlug(slug: string): Promise<void>;
  getLlmsTxt(full?: boolean): Promise<string | null>;
  setLlmsTxt(content: string, full?: boolean): Promise<void>;
  getSitemapXml(): Promise<string | null>;
  setSitemapXml(xml: string): Promise<void>;
  getJobStatus(jobId: string): Promise<IngestJobRecord | null>;
  setJobStatus(job: IngestJobRecord): Promise<void>;
  invalidateGeoCaches(): Promise<void>;
}
