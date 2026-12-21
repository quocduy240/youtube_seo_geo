import { ExternalServiceError, ValidationError } from '../../../core/errors';
import { createLogger } from '../../../core/logger';
import type {
  DiscoveredChannel,
  ParsedYouTubeTarget,
  RawYouTubeVideo,
  YouTubeFetcherPort,
} from '../domain/ingest.types';
import { isValidYouTubeVideoId } from './youtube-url.parser';
import {
  decodeXmlEntities,
  parseTimedTextXml,
  parseYouTubeRssXml,
} from './youtube-xml.parser';

export { parseTimedTextXml, parseYouTubeRssXml };
const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
const YOUTUBE_BASE_URL = 'https://www.youtube.com';
const YOUTUBE_API_BASE_URL = 'https://www.googleapis.com/youtube/v3';

interface YouTubeApiVideoItem {
  id?: string;
  snippet?: {
    channelId?: string;
    channelTitle?: string;
    title?: string;
    description?: string;
    publishedAt?: string;
    tags?: string[];
    thumbnails?: Record<'maxres' | 'high' | 'medium' | 'default', { url?: string } | undefined>;
  };
  contentDetails?: { duration?: string };
}

interface YouTubeApiPlaylistResponse {
  nextPageToken?: string;
  items?: Array<{ contentDetails?: { videoId?: string } }>;
}

interface YouTubeApiChannelResponse {
  items?: Array<{ id?: string; snippet?: { title?: string; customUrl?: string } }>;
}

/**
 * Cloudflare-native YouTube fetcher supporting RSS feeds, Data API v3,
 * /streams tab discovery, oEmbed fallback, and timedtext caption extraction.
 */
export class YouTubeFetcher implements YouTubeFetcherPort {
  private readonly youtubeApiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly logger = createLogger('ingest.youtube-fetcher');

  constructor(options?: { youtubeApiKey?: string; fetchImpl?: typeof fetch }) {
    this.youtubeApiKey = options?.youtubeApiKey?.trim() ?? '';
    this.fetchImpl = options?.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  /**
   * Resolves canonical channel ID, handle, and display name.
   */
  public async resolveChannel(
    target: ParsedYouTubeTarget,
  ): Promise<DiscoveredChannel> {
    if (target.inputType !== 'channel') {
      throw new ValidationError('Target URL must be a YouTube channel');
    }

    if (this.youtubeApiKey) {
      const apiUrl = new URL(`${YOUTUBE_API_BASE_URL}/channels`);
      apiUrl.searchParams.set('part', 'snippet,contentDetails');
      apiUrl.searchParams.set('key', this.youtubeApiKey);
      if (target.channelId) {
        apiUrl.searchParams.set('id', target.channelId);
      } else if (target.channelHandle) {
        apiUrl.searchParams.set('forHandle', target.channelHandle);
      }

      const data = await this.fetchJson<YouTubeApiChannelResponse>(apiUrl.toString());
      const item = data.items?.[0];
      if (item?.id) {
        const handle =
          item.snippet?.customUrl?.trim() ||
          target.channelHandle ||
          `@${item.id}`;
        return {
          id: item.id,
          handle: handle.startsWith('@') ? handle : `@${handle}`,
          name: item.snippet?.title?.trim() || handle,
          url: `${YOUTUBE_BASE_URL}/${handle.startsWith('@') ? handle : `channel/${item.id}`}`,
        };
      }
    }

    if (target.channelId) {
      const rssXml = await this.fetchText(
        `${YOUTUBE_BASE_URL}/feeds/videos.xml?channel_id=${encodeURIComponent(target.channelId)}`,
      );
      const parsed = parseYouTubeRssXml(rssXml);
      return {
        id: target.channelId,
        handle: target.channelHandle ?? `@${target.channelId}`,
        name: parsed.channelName ?? target.channelId,
        url: `${YOUTUBE_BASE_URL}/channel/${target.channelId}`,
      };
    }

    const html = await this.fetchText(target.canonicalUrl);
    const channelIdMatch =
      html.match(/"externalId":"(UC[a-zA-Z0-9_-]{22})"/) ||
      html.match(/"channelId":"(UC[a-zA-Z0-9_-]{22})"/);
    const titleMatch = html.match(/<meta property="og:title" content="([^"]+)"/);

    const resolvedId = channelIdMatch?.[1];
    if (!resolvedId) {
      throw new ExternalServiceError(
        'youtube',
        'Unable to resolve YouTube channel ID from channel handle page',
        { statusCode: 404 },
      );
    }

    const handle = target.channelHandle ?? `@${resolvedId}`;
    return {
      id: resolvedId,
      handle,
      name: titleMatch?.[1] ? decodeXmlEntities(titleMatch[1]) : handle,
      url: `${YOUTUBE_BASE_URL}/${handle}`,
    };
  }

  /**
   * Discovers video IDs from a single video, playlist, channel RSS, or /streams tab.
   */
  public async discoverVideoIds(
    target: ParsedYouTubeTarget,
    options?: { maxResults?: number },
  ): Promise<{ channel: DiscoveredChannel | null; videoIds: string[] }> {
    const maxResults = Math.min(Math.max(options?.maxResults ?? 25, 1), 100);

    if (target.inputType === 'single' && target.videoId) {
      return { channel: null, videoIds: [target.videoId] };
    }

    if (target.inputType === 'playlist' && target.playlistId) {
      const videoIds = await this.fetchPlaylistVideoIds(target.playlistId, maxResults);
      return { channel: null, videoIds };
    }

    const channel = await this.resolveChannel(target);
    const collected = new Set<string>();

    if (target.isStreamsTab) {
      const streamIds = await this.discoverVideoIdsFromPage(target.canonicalUrl, maxResults);
      for (const id of streamIds) {
        collected.add(id);
      }
    }

    if (collected.size < maxResults && this.youtubeApiKey) {
      const uploadsPlaylistId = channel.id.replace(/^UC/, 'UU');
      const apiIds = await this.fetchPlaylistVideoIds(uploadsPlaylistId, maxResults);
      for (const id of apiIds) {
        collected.add(id);
      }
    }

    if (collected.size === 0) {
      const rssXml = await this.fetchText(
        `${YOUTUBE_BASE_URL}/feeds/videos.xml?channel_id=${encodeURIComponent(channel.id)}`,
      );
      const parsed = parseYouTubeRssXml(rssXml);
      for (const id of parsed.videoIds) {
        collected.add(id);
      }
    }

    return {
      channel,
      videoIds: Array.from(collected).slice(0, maxResults),
    };
  }

  /**
   * Fetches structured metadata and optional Vietnamese/English captions for a video ID.
   */
  public async fetchVideoDetails(videoId: string): Promise<RawYouTubeVideo> {
    if (!isValidYouTubeVideoId(videoId)) {
      throw new ValidationError(`Invalid YouTube video ID: ${videoId}`);
    }

    const youtubeUrl = `${YOUTUBE_BASE_URL}/watch?v=${videoId}`;
    const embedUrl = `${YOUTUBE_BASE_URL}/embed/${videoId}`;
    const fetchedAt = new Date().toISOString();

    const transcriptText = await this.tryFetchTranscript(videoId);

    if (this.youtubeApiKey) {
      const apiUrl = new URL(`${YOUTUBE_API_BASE_URL}/videos`);
      apiUrl.searchParams.set('part', 'snippet,contentDetails');
      apiUrl.searchParams.set('id', videoId);
      apiUrl.searchParams.set('key', this.youtubeApiKey);

      const response = await this.fetchJson<{ items?: YouTubeApiVideoItem[] }>(
        apiUrl.toString(),
      );
      const item = response.items?.[0];
      if (item?.snippet) {
        const thumbs = item.snippet.thumbnails;
        const thumbnailUrl =
          thumbs?.maxres?.url ||
          thumbs?.high?.url ||
          thumbs?.medium?.url ||
          thumbs?.default?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        return {
          videoId,
          channelId: item.snippet.channelId ?? null,
          channelName: item.snippet.channelTitle ?? null,
          title: item.snippet.title?.trim() || videoId,
          description: item.snippet.description ?? '',
          publishedAt: item.snippet.publishedAt ?? null,
          durationIso: item.contentDetails?.duration ?? null,
          youtubeUrl,
          embedUrl,
          thumbnailUrl,
          tags: item.snippet.tags ?? [],
          transcriptText,
          source: 'youtube_api',
          fetchedAt,
        };
      }
    }

    const oembedUrl = `${YOUTUBE_BASE_URL}/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
    const oembed = await this.fetchJson<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    }>(oembedUrl);

    return {
      videoId,
      channelId: null,
      channelName: oembed.author_name ?? null,
      title: oembed.title?.trim() || videoId,
      description: '',
      publishedAt: null,
      durationIso: null,
      youtubeUrl,
      embedUrl,
      thumbnailUrl:
        oembed.thumbnail_url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      tags: [],
      transcriptText,
      source: 'youtube_oembed',
      fetchedAt,
    };
  }

  private async fetchPlaylistVideoIds(
    playlistId: string,
    maxResults: number,
  ): Promise<string[]> {
    const ids: string[] = [];

    if (this.youtubeApiKey) {
      let pageToken = '';
      while (ids.length < maxResults) {
        const url = new URL(`${YOUTUBE_API_BASE_URL}/playlistItems`);
        url.searchParams.set('part', 'contentDetails');
        url.searchParams.set('playlistId', playlistId);
        url.searchParams.set('maxResults', String(Math.min(50, maxResults - ids.length)));
        url.searchParams.set('key', this.youtubeApiKey);
        if (pageToken) {
          url.searchParams.set('pageToken', pageToken);
        }

        const page = await this.fetchJson<YouTubeApiPlaylistResponse>(url.toString());
        for (const item of page.items ?? []) {
          const vid = item.contentDetails?.videoId;
          if (vid && isValidYouTubeVideoId(vid)) {
            ids.push(vid);
          }
        }
        if (!page.nextPageToken) {
          break;
        }
        pageToken = page.nextPageToken;
      }
      return Array.from(new Set(ids)).slice(0, maxResults);
    }

    const rssXml = await this.fetchText(
      `${YOUTUBE_BASE_URL}/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`,
    );
    return parseYouTubeRssXml(rssXml).videoIds.slice(0, maxResults);
  }

  private async discoverVideoIdsFromPage(
    canonicalYoutubeUrl: string,
    maxResults: number,
  ): Promise<string[]> {
    const html = await this.fetchText(canonicalYoutubeUrl);
    const matches = html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g);
    const ids = new Set<string>();
    for (const match of matches) {
      if (match[1] && isValidYouTubeVideoId(match[1])) {
        ids.add(match[1]);
        if (ids.size >= maxResults) {
          break;
        }
      }
    }
    return Array.from(ids);
  }

  private async tryFetchTranscript(videoId: string): Promise<string | null> {
    try {
      const html = await this.fetchText(`${YOUTUBE_BASE_URL}/watch?v=${videoId}`);
      const captionBlockMatch = html.match(/"captionTracks":(\[[\s\S]*?\])/);
      if (!captionBlockMatch?.[1]) {
        return null;
      }

      const tracks = JSON.parse(captionBlockMatch[1]) as Array<{
        baseUrl?: string;
        languageCode?: string;
      }>;
      const preferredTrack =
        tracks.find((t) => t.languageCode === 'vi') ||
        tracks.find((t) => t.languageCode?.startsWith('vi')) ||
        tracks.find((t) => t.languageCode === 'en') ||
        tracks[0];

      if (!preferredTrack?.baseUrl) {
        return null;
      }

      const trackUrl = new URL(preferredTrack.baseUrl);
      if (
        trackUrl.protocol !== 'https:' ||
        !trackUrl.hostname.endsWith('youtube.com')
      ) {
        return null;
      }

      const captionXml = await this.fetchText(trackUrl.toString());
      const transcript = parseTimedTextXml(captionXml);
      return transcript.length > 0 ? transcript : null;
    } catch (error) {
      this.logger.warn('Transcript unavailable for video, continuing with metadata', {
        videoId,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      return null;
    }
  }

  private async fetchText(url: string): Promise<string> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_FETCH_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(url, {
        signal: controller.signal,
        headers: {
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; YT-SEO-GEO-Engine/1.0)',
        },
      });
      if (!response.ok) {
        throw new ExternalServiceError(
          'youtube',
          `YouTube responded with HTTP ${response.status}`,
          {
            statusCode: response.status >= 500 ? 502 : response.status,
            retryable: response.status === 429 || response.status >= 500,
          },
        );
      }
      return await response.text();
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const raw = await this.fetchText(url);
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new ExternalServiceError(
        'youtube',
        'Invalid JSON payload returned by YouTube endpoint',
        { statusCode: 502, retryable: true },
      );
    }
  }
}
