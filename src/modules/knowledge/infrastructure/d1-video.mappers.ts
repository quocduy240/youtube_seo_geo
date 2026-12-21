import type {
  FaqItem,
  TimelineItem,
  VideoRecord,
  VideoSummary,
} from '../../../core/types';

export interface VideoRow {
  id: string;
  channel_id: string | null;
  slug: string;
  title: string;
  seo_title: string;
  meta_description: string | null;
  speaker: string | null;
  category: string | null;
  published_at: string | null;
  duration_iso: string | null;
  youtube_url: string;
  embed_url: string;
  thumbnail_url: string | null;
  tldr_summary: string | null;
  entities_json: string | null;
  timeline_json: string | null;
  key_takeaways_json: string | null;
  faq_json: string | null;
  keywords: string | null;
  schema_json_ld: string | null;
  r2_raw_key: string | null;
  r2_transcript_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface VideoSummaryRow {
  id: string;
  slug: string;
  title: string;
  seo_title: string;
  speaker: string | null;
  category: string | null;
  published_at: string | null;
  thumbnail_url: string | null;
  tldr_summary: string | null;
}

export function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function parseKeywords(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function mapVideoRow(row: VideoRow): VideoRecord {
  return {
    id: row.id,
    channelId: row.channel_id ?? null,
    slug: row.slug,
    title: row.title,
    seoTitle: row.seo_title,
    metaDescription: row.meta_description ?? null,
    speaker: row.speaker ?? null,
    category: row.category ?? null,
    publishedAt: row.published_at ?? null,
    durationIso: row.duration_iso ?? null,
    youtubeUrl: row.youtube_url,
    embedUrl: row.embed_url,
    thumbnailUrl: row.thumbnail_url ?? null,
    tldrSummary: row.tldr_summary ?? null,
    entities: safeParseJson<string[]>(row.entities_json, []),
    timeline: safeParseJson<TimelineItem[]>(row.timeline_json, []),
    keyTakeaways: safeParseJson<string[]>(row.key_takeaways_json, []),
    faq: safeParseJson<FaqItem[]>(row.faq_json, []),
    keywords: parseKeywords(row.keywords),
    schemaJsonLd: safeParseJson<Record<string, unknown> | null>(
      row.schema_json_ld,
      null,
    ),
    r2RawKey: row.r2_raw_key ?? null,
    r2TranscriptKey: row.r2_transcript_key ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapSummaryRow(row: VideoSummaryRow): VideoSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    seoTitle: row.seo_title,
    speaker: row.speaker ?? null,
    category: row.category ?? null,
    publishedAt: row.published_at ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    tldrSummary: row.tldr_summary ?? null,
  };
}
