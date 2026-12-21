import { ValidationError } from '../../../core/errors';
import type { ParsedYouTubeTarget } from '../domain/ingest.types';

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{10,64}$/;
const CHANNEL_ID_REGEX = /^UC[a-zA-Z0-9_-]{22}$/;
const CHANNEL_HANDLE_REGEX = /^@[a-zA-Z0-9._-]{3,50}$/;

/**
 * Validates a raw YouTube video ID against YouTube's strict 11-character format.
 */
export function isValidYouTubeVideoId(videoId: string): boolean {
  return VIDEO_ID_REGEX.test(videoId.trim());
}

/**
 * Validates and parses a user-supplied YouTube URL into a canonical target.
 * Enforces an explicit YouTube hostname allowlist to prevent SSRF attacks.
 *
 * @param rawInput - Raw YouTube channel, /streams, playlist, or video URL.
 * @returns Structured ParsedYouTubeTarget ready for ingestion.
 * @throws ValidationError if URL scheme, hostname, or path is unsupported.
 */
export function parseYouTubeUrl(rawInput: string): ParsedYouTubeTarget {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new ValidationError('YouTube URL cannot be empty');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError('Invalid URL format provided');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ValidationError('Only HTTP and HTTPS YouTube URLs are supported');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(hostname)) {
    throw new ValidationError(
      `Unsupported host "${hostname}". Only official YouTube domains are allowed.`,
    );
  }

  if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
    const shortId = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
    if (!isValidYouTubeVideoId(shortId)) {
      throw new ValidationError('Invalid youtu.be video ID');
    }
    return {
      inputType: 'single',
      videoId: shortId,
      canonicalUrl: `https://www.youtube.com/watch?v=${shortId}`,
    };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const listParam = parsed.searchParams.get('list')?.trim();
  const vParam = parsed.searchParams.get('v')?.trim();

  if (pathname === '/playlist' && listParam) {
    if (!PLAYLIST_ID_REGEX.test(listParam)) {
      throw new ValidationError('Invalid YouTube playlist ID');
    }
    return {
      inputType: 'playlist',
      playlistId: listParam,
      canonicalUrl: `https://www.youtube.com/playlist?list=${listParam}`,
    };
  }

  if (pathname === '/watch' && vParam) {
    if (!isValidYouTubeVideoId(vParam)) {
      throw new ValidationError('Invalid YouTube video ID in watch URL');
    }
    return {
      inputType: 'single',
      videoId: vParam,
      canonicalUrl: `https://www.youtube.com/watch?v=${vParam}`,
    };
  }

  const pathParts = pathname.split('/').filter(Boolean);
  const firstPart = pathParts[0] ?? '';
  const secondPart = pathParts[1] ?? '';

  if (
    (firstPart === 'shorts' || firstPart === 'live' || firstPart === 'embed') &&
    secondPart
  ) {
    if (!isValidYouTubeVideoId(secondPart)) {
      throw new ValidationError(`Invalid YouTube video ID in /${firstPart}/ URL`);
    }
    return {
      inputType: 'single',
      videoId: secondPart,
      canonicalUrl: `https://www.youtube.com/watch?v=${secondPart}`,
    };
  }

  if (firstPart === 'channel' && secondPart) {
    if (!CHANNEL_ID_REGEX.test(secondPart)) {
      throw new ValidationError('Invalid YouTube channel ID');
    }
    const isStreamsTab = pathParts[2]?.toLowerCase() === 'streams';
    return {
      inputType: 'channel',
      channelId: secondPart,
      isStreamsTab,
      canonicalUrl: `https://www.youtube.com/channel/${secondPart}${isStreamsTab ? '/streams' : ''}`,
    };
  }

  if (firstPart.startsWith('@')) {
    if (!CHANNEL_HANDLE_REGEX.test(firstPart)) {
      throw new ValidationError('Invalid YouTube channel handle');
    }
    const isStreamsTab = secondPart.toLowerCase() === 'streams';
    return {
      inputType: 'channel',
      channelHandle: firstPart,
      isStreamsTab,
      canonicalUrl: `https://www.youtube.com/${firstPart}${isStreamsTab ? '/streams' : ''}`,
    };
  }

  if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
    return {
      inputType: 'playlist',
      playlistId: listParam,
      canonicalUrl: `https://www.youtube.com/playlist?list=${listParam}`,
    };
  }

  throw new ValidationError(
    'Unrecognized YouTube URL. Supported: video, /shorts, /live, playlist, /channel/UC..., /@handle, and /@handle/streams.',
  );
}
