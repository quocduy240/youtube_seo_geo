import { isValidYouTubeVideoId } from './youtube-url.parser';

/**
 * Decodes common XML/HTML entities found in YouTube RSS feeds and captions.
 */
export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_match, dec: string) =>
      String.fromCharCode(Number.parseInt(dec, 10)),
    );
}

/**
 * Extracts channel metadata and validated video IDs from a YouTube Atom RSS feed.
 */
export function parseYouTubeRssXml(xml: string): {
  channelId: string | null;
  channelName: string | null;
  videoIds: string[];
} {
  const channelIdMatch = xml.match(
    /<yt:channelId>(UC[a-zA-Z0-9_-]{22})<\/yt:channelId>/,
  );
  const authorNameMatch = xml.match(/<author>\s*<name>([^<]+)<\/name>/);
  const videoIdMatches = xml.matchAll(
    /<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/g,
  );

  const uniqueIds = new Set<string>();
  for (const match of videoIdMatches) {
    const id = match[1];
    if (id && isValidYouTubeVideoId(id)) {
      uniqueIds.add(id);
    }
  }

  return {
    channelId: channelIdMatch?.[1] ?? null,
    channelName: authorNameMatch?.[1]
      ? decodeXmlEntities(authorNameMatch[1].trim())
      : null,
    videoIds: Array.from(uniqueIds),
  };
}

/**
 * Extracts plain-text transcript lines from YouTube timedtext XML caption tracks.
 */
export function parseTimedTextXml(xml: string): string {
  const matches = xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g);
  const lines: string[] = [];
  for (const match of matches) {
    const cleaned = decodeXmlEntities(match[1] ?? '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) {
      lines.push(cleaned);
    }
  }
  return lines.join('\n').trim();
}
