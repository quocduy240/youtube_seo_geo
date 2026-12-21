import { createLogger } from '../../../core/logger';
import type { IngestJobRecord, VideoRecord } from '../../../core/types';
import type {
  VideoCachePort,
  VideoRepository,
} from '../../knowledge/domain/video.repository';
import { buildDeterministicSeoPayload } from '../../seo-geo/application/geo-generator.usecase';
import type { SeoGeoEnricherPort } from '../../seo-geo/domain/seo-geo.schema';
import type {
  ChannelRepository,
  IngestJobRepository,
  RawStorageRepository,
  YouTubeFetcherPort,
} from '../domain/ingest.types';
import { parseYouTubeUrl } from '../infrastructure/youtube-url.parser';

export interface IngestUrlCommand {
  url: string;
  maxVideos?: number;
  enrichWithAi?: boolean;
}

export interface IngestExecutionResult {
  job: IngestJobRecord;
  videos: VideoRecord[];
}

/**
 * Application Use Case orchestrating YouTube discovery -> R2 raw archival ->
 * SEO/GEO enrichment -> D1 persistence -> KV cache invalidation.
 */
export class IngestYouTubeUseCase {
  private readonly fetcher: YouTubeFetcherPort;
  private readonly rawStorage: RawStorageRepository;
  private readonly jobRepo: IngestJobRepository;
  private readonly channelRepo: ChannelRepository;
  private readonly videoRepo: VideoRepository;
  private readonly cache: VideoCachePort;
  private readonly aiEnricher?: SeoGeoEnricherPort;
  private readonly siteUrl: string;
  private readonly logger = createLogger('ingest.usecase');

  constructor(deps: {
    fetcher: YouTubeFetcherPort;
    rawStorage: RawStorageRepository;
    jobRepo: IngestJobRepository;
    channelRepo: ChannelRepository;
    videoRepo: VideoRepository;
    cache: VideoCachePort;
    aiEnricher?: SeoGeoEnricherPort;
    siteUrl: string;
  }) {
    this.fetcher = deps.fetcher;
    this.rawStorage = deps.rawStorage;
    this.jobRepo = deps.jobRepo;
    this.channelRepo = deps.channelRepo;
    this.videoRepo = deps.videoRepo;
    this.cache = deps.cache;
    this.aiEnricher = deps.aiEnricher;
    this.siteUrl = deps.siteUrl;
  }

  /**
   * Discovers videos from a YouTube URL and processes them into D1, R2, and KV.
   */
  public async execute(command: IngestUrlCommand): Promise<IngestExecutionResult> {
    const target = parseYouTubeUrl(command.url);
    const maxVideos = Math.min(Math.max(command.maxVideos ?? 10, 1), 30);

    const { channel, videoIds } = await this.fetcher.discoverVideoIds(target, {
      maxResults: maxVideos,
    });

    if (channel) {
      await this.channelRepo.upsert({ ...channel, autoSync: true });
    }

    const jobId = `job_${crypto.randomUUID().slice(0, 12)}`;
    const job = await this.jobRepo.create({
      id: jobId,
      inputType: target.inputType,
      targetUrl: target.canonicalUrl,
      totalVideos: videoIds.length,
    });
    await this.cache.setJobStatus(job);

    const savedVideos: VideoRecord[] = [];
    for (const videoId of videoIds) {
      try {
        const saved = await this.processSingleVideo(
          videoId,
          channel?.id ?? null,
          Boolean(command.enrichWithAi),
        );
        savedVideos.push(saved);
        const updated = await this.jobRepo.incrementProgress(jobId, { processed: 1 });
        if (updated) await this.cache.setJobStatus(updated);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown error';
        this.logger.error('Failed to process YouTube video', { videoId, reason });
        const updated = await this.jobRepo.incrementProgress(jobId, {
          failed: 1,
          errorNote: `${videoId}: ${reason}`,
        });
        if (updated) await this.cache.setJobStatus(updated);
      }
    }

    if (channel) {
      await this.channelRepo.markSynced(channel.id, new Date().toISOString());
    }
    await this.cache.invalidateGeoCaches();

    const finalJob = (await this.jobRepo.findById(jobId)) ?? job;
    return { job: finalJob, videos: savedVideos };
  }

  /**
   * Processes a single YouTube video ID (used by both HTTP ingest and Queue/Cron).
   */
  public async processSingleVideo(
    videoId: string,
    channelIdOverride: string | null,
    useAi: boolean,
  ): Promise<VideoRecord> {
    const raw = await this.fetcher.fetchVideoDetails(videoId);
    const effectiveChannelId = raw.channelId ?? channelIdOverride ?? 'standalone';

    const r2RawKey = await this.rawStorage.saveRawVideo(effectiveChannelId, videoId, raw);
    let r2TranscriptKey: string | null = null;
    if (raw.transcriptText) {
      r2TranscriptKey = await this.rawStorage.saveTranscript(videoId, raw.transcriptText);
    }

    const seoPayload =
      useAi && this.aiEnricher
        ? await this.aiEnricher.enrichVideo(raw, { siteUrl: this.siteUrl })
        : buildDeterministicSeoPayload(raw, this.siteUrl);

    const saved = await this.videoRepo.upsert({
      id: raw.videoId,
      channelId: raw.channelId ?? channelIdOverride,
      slug: seoPayload.slug,
      title: raw.title,
      seoTitle: seoPayload.seoTitle,
      metaDescription: seoPayload.metaDescription,
      speaker: seoPayload.speaker,
      category: seoPayload.category,
      publishedAt: raw.publishedAt,
      durationIso: raw.durationIso,
      youtubeUrl: raw.youtubeUrl,
      embedUrl: raw.embedUrl,
      thumbnailUrl: raw.thumbnailUrl,
      tldrSummary: seoPayload.tldrSummary,
      entities: seoPayload.entities,
      timeline: seoPayload.timeline,
      keyTakeaways: seoPayload.keyTakeaways,
      faq: seoPayload.faq,
      keywords: seoPayload.keywords,
      schemaJsonLd: seoPayload.schemaJsonLd,
      r2RawKey,
      r2TranscriptKey,
    });

    await this.cache.setVideoBySlug(saved);
    return saved;
  }
}
