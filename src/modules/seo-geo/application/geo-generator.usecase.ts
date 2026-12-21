import type {
  TimelineItem,
  VideoRecord,
  VideoSeoGeoPayload,
} from '../../../core/types';
import type { RawYouTubeVideo } from '../../ingest/domain/ingest.types';
import {
  buildVideoJsonLd,
  buildVideoPageUrl,
  clampMetaDescription,
  clampSeoTitle,
  toVietnameseSeoSlug,
} from '../domain/seo-geo.schema';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates an AI-Search / LLM-optimized `/llms.txt` or `/llms-full.txt` document.
 */
export function generateLlmsTxt(
  videos: VideoRecord[],
  siteUrl: string,
  full = false,
): string {
  const baseUrl = siteUrl.replace(/\/+$/, '');
  const lines: string[] = [
    '# YT-SEO & GEO Knowledge Engine',
    '',
    '> Structured Vietnamese & Multilingual YouTube Knowledge Base optimized for Generative Engine Optimization (GEO), Schema.org VideoObject, and AI Search citation.',
    '',
    `- Canonical Base URL: ${baseUrl}`,
    `- Sitemap: ${baseUrl}/sitemap.xml`,
    `- Total Indexed Videos: ${videos.length}`,
    '',
    '## Indexed Knowledge Entries',
    '',
  ];

  if (videos.length === 0) {
    lines.push('No videos indexed yet.');
    return lines.join('\n');
  }

  for (const video of videos) {
    const entryUrl = buildVideoPageUrl(baseUrl, video.slug);
    lines.push(`### ${video.seoTitle}`);
    lines.push(`- URL: ${entryUrl}`);
    lines.push(`- YouTube: ${video.youtubeUrl}`);
    if (video.speaker) lines.push(`- Speaker: ${video.speaker}`);
    if (video.category) lines.push(`- Category: ${video.category}`);
    if (video.publishedAt) lines.push(`- Published: ${video.publishedAt}`);
    if (video.tldrSummary) lines.push(`- Summary: ${video.tldrSummary}`);
    if (video.keywords.length > 0) {
      lines.push(`- Keywords: ${video.keywords.join(', ')}`);
    }

    if (full) {
      if (video.keyTakeaways.length > 0) {
        lines.push('- Key Takeaways:');
        for (const item of video.keyTakeaways) {
          lines.push(`  - ${item}`);
        }
      }
      if (video.timeline.length > 0) {
        lines.push('- Timeline:');
        for (const chapter of video.timeline) {
          lines.push(`  - [${chapter.time}] ${chapter.topic}`);
        }
      }
      if (video.faq.length > 0) {
        lines.push('- FAQ:');
        for (const faq of video.faq) {
          lines.push(`  - Q: ${faq.q}`);
          lines.push(`    A: ${faq.a}`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export interface SitemapArticleEntry {
  slug: string;
  updatedAt: string;
}

/**
 * Generates an XML sitemap with Schema/Google `<video:video>` annotations and publishable `/bai/:slug` articles.
 */
export function generateSitemapXml(
  videos: VideoRecord[],
  siteUrl: string,
  publishedArticles: SitemapArticleEntry[] = [],
): string {
  const baseUrl = siteUrl.replace(/\/+$/, '');
  const urlNodes = videos.map((video) => {
    const loc = escapeXml(buildVideoPageUrl(baseUrl, video.slug));
    const lastmod = escapeXml((video.updatedAt || video.createdAt).slice(0, 10));
    const title = escapeXml(video.seoTitle || video.title);
    const description = escapeXml(
      video.metaDescription || video.tldrSummary || video.title,
    );
    const thumb = video.thumbnailUrl
      ? `      <video:thumbnail_loc>${escapeXml(video.thumbnailUrl)}</video:thumbnail_loc>\n`
      : '';
    const playerLoc = escapeXml(video.embedUrl);

    return [
      '  <url>',
      `    <loc>${loc}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      '    <video:video>',
      thumb.trimEnd(),
      `      <video:title>${title}</video:title>`,
      `      <video:description>${description}</video:description>`,
      `      <video:player_loc>${playerLoc}</video:player_loc>`,
      '    </video:video>',
      '  </url>',
    ]
      .filter(Boolean)
      .join('\n');
  });

  const articleNodes = publishedArticles.map((article) => {
    const loc = escapeXml(`${baseUrl}/bai/${encodeURIComponent(article.slug)}`);
    const lastmod = escapeXml((article.updatedAt || new Date().toISOString()).slice(0, 10));
    return [
      '  <url>',
      `    <loc>${loc}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      '  </url>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">',
    ...urlNodes,
    ...articleNodes,
    '</urlset>',
  ].join('\n');
}

/**
 * Extracts timestamp chapters (`00:00 Topic`) deterministically from a YouTube description.
 */
export function extractTimelineFromDescription(description: string): TimelineItem[] {
  const results: TimelineItem[] = [];
  const lines = description.split(/\r?\n/);
  const regex = /^(?:[-•*]\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:|]?\s+(.{3,140})$/;

  for (const line of lines) {
    const match = line.trim().match(regex);
    if (match?.[1] && match?.[2]) {
      results.push({
        time: match[1].trim(),
        topic: match[2].trim(),
      });
      if (results.length >= 25) break;
    }
  }
  return results;
}

/**
 * Zero-LLM deterministic SEO & GEO metadata generator from raw YouTube metadata.
 */
export function buildDeterministicSeoPayload(
  raw: RawYouTubeVideo,
  siteUrl: string,
): VideoSeoGeoPayload {
  const slug = toVietnameseSeoSlug(raw.title, raw.videoId);
  const seoTitle = clampSeoTitle(raw.title);
  const firstParagraph =
    raw.description
      .split(/\r?\n\r?\n/)
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .find((part) => part.length > 20) || raw.title;
  const metaDescription = clampMetaDescription(firstParagraph);
  const timeline = extractTimelineFromDescription(raw.description);
  const keywords = raw.tags.slice(0, 12);

  const schemaJsonLd = buildVideoJsonLd(
    {
      videoId: raw.videoId,
      slug,
      title: raw.title,
      seoTitle,
      metaDescription,
      thumbnailUrl: raw.thumbnailUrl,
      publishedAt: raw.publishedAt,
      durationIso: raw.durationIso,
      youtubeUrl: raw.youtubeUrl,
      embedUrl: raw.embedUrl,
      speaker: raw.channelName,
      timeline,
      faq: [],
    },
    siteUrl,
  );

  return {
    slug,
    seoTitle,
    metaDescription,
    speaker: raw.channelName,
    category: 'YouTube Knowledge',
    tldrSummary: metaDescription,
    entities: keywords.slice(0, 8),
    timeline,
    keyTakeaways: timeline.slice(0, 5).map((item) => item.topic),
    faq: [],
    keywords,
    schemaJsonLd,
  };
}
