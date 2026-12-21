import { z } from 'zod';
import { SEO_LIMITS } from '../../../core/config';
import type {
  FaqItem,
  TimelineItem,
  VideoSeoGeoPayload,
} from '../../../core/types';
import type { RawYouTubeVideo } from '../../ingest/domain/ingest.types';

/**
 * Zod schema for a single timeline chapter item.
 */
export const timelineItemSchema = z.object({
  time: z.string().trim().min(1).max(16),
  topic: z.string().trim().min(1).max(160),
});

/**
 * Zod schema for a single GEO/FAQPage question-answer pair.
 */
export const faqItemSchema = z.object({
  q: z.string().trim().min(5).max(240),
  a: z.string().trim().min(10).max(600),
});

/**
 * Zod Single Source of Truth validating Gemini's structured SEO/GEO output.
 */
export const aiEnrichmentOutputSchema = z.object({
  slug: z.string().trim().min(2).max(120),
  seoTitle: z.string().trim().min(5).max(120),
  metaDescription: z.string().trim().min(10).max(240),
  speaker: z.string().trim().nullable().optional(),
  category: z.string().trim().nullable().optional(),
  tldrSummary: z.string().trim().min(10).max(500),
  entities: z.array(z.string().trim().min(1)).max(25).default([]),
  timeline: z.array(timelineItemSchema).max(30).default([]),
  keyTakeaways: z.array(z.string().trim().min(3)).max(15).default([]),
  faq: z.array(faqItemSchema).max(10).default([]),
  keywords: z.array(z.string().trim().min(1)).max(20).default([]),
});

export type AiEnrichmentRawOutput = z.infer<typeof aiEnrichmentOutputSchema>;

/**
 * Port for generating SEO & GEO metadata from raw YouTube video content.
 */
export interface SeoGeoEnricherPort {
  enrichVideo(
    raw: RawYouTubeVideo,
    options?: { siteUrl?: string },
  ): Promise<VideoSeoGeoPayload>;
}

/**
 * Converts a Vietnamese or multilingual title into a clean ASCII SEO slug.
 */
export function toVietnameseSeoSlug(input: string, fallbackId = 'video'): string {
  const normalized = input
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96)
    .replace(/-$/g, '');

  return normalized || `video-${fallbackId.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

function clampAtWordBoundary(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) {
    return clean;
  }
  const sliced = clean.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,.;:!?-]+$/, '').trim()}…`;
}

/**
 * Enforces the <= 65 character SEO title guardrail.
 */
export function clampSeoTitle(title: string): string {
  return clampAtWordBoundary(title, SEO_LIMITS.maxSeoTitleLength);
}

/**
 * Enforces the <= 160 character meta description guardrail.
 */
export function clampMetaDescription(description: string): string {
  return clampAtWordBoundary(description, SEO_LIMITS.maxMetaDescriptionLength);
}

/**
 * Parses `MM:SS` or `HH:MM:SS` timestamps into integer seconds for Schema.org Clip.
 */
export function parseTimestampToSeconds(timestamp: string): number {
  const parts = timestamp
    .trim()
    .split(':')
    .map((segment) => Number.parseInt(segment, 10));

  if (parts.some((n) => Number.isNaN(n) || n < 0)) {
    return 0;
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] ?? 0;
}

/**
 * Single Source of Truth for canonical public HTML video page URLs (`/video/:slug`).
 */
export function buildVideoPageUrl(siteUrl: string, slug: string): string {
  const baseUrl = siteUrl.replace(/\/+$/, '');
  return `${baseUrl}/video/${encodeURIComponent(slug)}`;
}

/**
 * Builds deterministic Schema.org JSON-LD (`VideoObject` + `FAQPage` + `Clip` chapters)
 * optimized for Google Rich Results and AI Generative Engines (GEO).
 */
export function buildVideoJsonLd(
  input: {
    videoId: string;
    slug: string;
    title: string;
    seoTitle: string;
    metaDescription: string;
    thumbnailUrl: string | null;
    publishedAt: string | null;
    durationIso: string | null;
    youtubeUrl: string;
    embedUrl: string;
    speaker: string | null;
    timeline: TimelineItem[];
    faq: FaqItem[];
  },
  siteUrl: string,
): Record<string, unknown> {
  const canonicalPageUrl = buildVideoPageUrl(siteUrl, input.slug);

  const clips = input.timeline.map((item, idx) => {
    const startOffset = parseTimestampToSeconds(item.time);
    return {
      '@type': 'Clip',
      name: item.topic,
      startOffset,
      url: `${input.youtubeUrl}&t=${startOffset}s`,
      position: idx + 1,
    };
  });

  const videoObject: Record<string, unknown> = {
    '@type': 'VideoObject',
    '@id': `${canonicalPageUrl}#video`,
    name: input.seoTitle || input.title,
    alternateName: input.title,
    description: input.metaDescription,
    url: canonicalPageUrl,
    contentUrl: input.youtubeUrl,
    embedUrl: input.embedUrl,
    ...(input.thumbnailUrl ? { thumbnailUrl: [input.thumbnailUrl] } : {}),
    ...(input.publishedAt ? { uploadDate: input.publishedAt } : {}),
    ...(input.durationIso ? { duration: input.durationIso } : {}),
    ...(input.speaker
      ? {
          author: {
            '@type': 'Person',
            name: input.speaker,
          },
        }
      : {}),
    ...(clips.length > 0 ? { hasPart: clips } : {}),
  };

  const graph: Array<Record<string, unknown>> = [videoObject];

  if (input.faq.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${canonicalPageUrl}#faq`,
      mainEntity: input.faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
