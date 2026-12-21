import type {
  ChannelRecord,
  IngestInputType,
  IngestJobRecord,
  IngestJobStatus,
} from '../../../core/types';

/**
 * Normalized YouTube target extracted from a validated YouTube URL.
 */
export interface ParsedYouTubeTarget {
  inputType: Exclude<IngestInputType, 'batch'>;
  canonicalUrl: string;
  videoId?: string;
  playlistId?: string;
  channelId?: string;
  channelHandle?: string;
  isStreamsTab?: boolean;
}

/**
 * Channel metadata resolved from YouTube RSS or Data API v3.
 */
export interface DiscoveredChannel {
  id: string;
  handle: string;
  name: string;
  url: string;
}

/**
 * Raw metadata and optional transcript collected for a single YouTube video.
 */
export interface RawYouTubeVideo {
  videoId: string;
  channelId: string | null;
  channelName: string | null;
  title: string;
  description: string;
  publishedAt: string | null;
  durationIso: string | null;
  youtubeUrl: string;
  embedUrl: string;
  thumbnailUrl: string | null;
  tags: string[];
  transcriptText: string | null;
  source: 'youtube_api' | 'youtube_rss' | 'youtube_oembed';
  fetchedAt: string;
}

/**
 * Port for discovering video IDs and fetching raw YouTube metadata/transcripts.
 */
export interface YouTubeFetcherPort {
  resolveChannel(target: ParsedYouTubeTarget): Promise<DiscoveredChannel>;
  discoverVideoIds(
    target: ParsedYouTubeTarget,
    options?: { maxResults?: number },
  ): Promise<{ channel: DiscoveredChannel | null; videoIds: string[] }>;
  fetchVideoDetails(videoId: string): Promise<RawYouTubeVideo>;
}

/**
 * Port for immutable raw payloads, transcripts, and export archives in Cloudflare R2.
 */
export interface RawStorageRepository {
  saveRawVideo(
    channelId: string,
    videoId: string,
    payload: RawYouTubeVideo,
  ): Promise<string>;
  getRawVideo(r2Key: string): Promise<RawYouTubeVideo | null>;
  saveTranscript(videoId: string, transcript: string): Promise<string>;
  getTranscript(r2Key: string): Promise<string | null>;
  saveExportArtifact(
    jobId: string,
    extension: string,
    content: string,
    contentType: string,
  ): Promise<string>;
}

/**
 * Port for tracking asynchronous ingestion jobs in Cloudflare D1.
 */
export interface IngestJobRepository {
  create(job: {
    id: string;
    inputType: IngestInputType;
    targetUrl: string;
    totalVideos: number;
  }): Promise<IngestJobRecord>;
  findById(id: string): Promise<IngestJobRecord | null>;
  listRecent(limit?: number): Promise<IngestJobRecord[]>;
  updateStatus(
    id: string,
    status: IngestJobStatus,
    errorLog?: string | null,
  ): Promise<void>;
  incrementProgress(
    id: string,
    delta: { processed?: number; failed?: number; errorNote?: string | null },
  ): Promise<IngestJobRecord | null>;
}

/**
 * Port for managing registered YouTube channels synced by Cloudflare Cron.
 */
export interface ChannelRepository {
  upsert(channel: DiscoveredChannel & { autoSync?: boolean }): Promise<ChannelRecord>;
  findById(id: string): Promise<ChannelRecord | null>;
  listAutoSyncEnabled(): Promise<ChannelRecord[]>;
  listAll(): Promise<ChannelRecord[]>;
  markSynced(channelId: string, syncedAtIso: string): Promise<void>;
}
