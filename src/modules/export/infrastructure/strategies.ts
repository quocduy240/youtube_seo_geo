import { buildKvKey } from '../../../core/config';
import type { ExportRequest, VideoRecord } from '../../../core/types';
import { generateLlmsTxt } from '../../seo-geo/application/geo-generator.usecase';
import type { ExportStrategy } from '../domain/export.strategy';

function sqlQuote(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  return `'${value.replace(/'/g, "''")}'`;
}

function escapeCsvCell(value: unknown): string {
  const raw =
    value === null || value === undefined
      ? ''
      : Array.isArray(value)
        ? value.join(' | ')
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);

  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Exports full structured JSON array including JSON-LD schemas.
 */
export class JsonExportStrategy implements ExportStrategy {
  public readonly format = 'json' as const;
  public readonly extension = 'json';
  public readonly contentType = 'application/json; charset=utf-8';
  public readonly description = 'Full structured JSON array with SEO/GEO and JSON-LD';

  public export(videos: VideoRecord[]): string {
    return JSON.stringify(videos, null, 2);
  }
}

/**
 * Exports clean Cloudflare D1 SQL `INSERT OR REPLACE` statements (no `--` comments, no CTEs).
 */
export class D1SqlExportStrategy implements ExportStrategy {
  public readonly format = 'd1_sql' as const;
  public readonly extension = 'sql';
  public readonly contentType = 'application/sql; charset=utf-8';
  public readonly description = 'Cloudflare D1 SQL INSERT OR REPLACE batch file';

  public export(videos: VideoRecord[]): string {
    if (videos.length === 0) {
      return '';
    }

    const statements = videos.map((v) => {
      const cols =
        'id, channel_id, slug, title, seo_title, meta_description, speaker, category, published_at, duration_iso, youtube_url, embed_url, thumbnail_url, tldr_summary, entities_json, timeline_json, key_takeaways_json, faq_json, keywords, schema_json_ld, r2_raw_key, r2_transcript_key, created_at, updated_at';
      const vals = [
        sqlQuote(v.id),
        sqlQuote(v.channelId),
        sqlQuote(v.slug),
        sqlQuote(v.title),
        sqlQuote(v.seoTitle),
        sqlQuote(v.metaDescription),
        sqlQuote(v.speaker),
        sqlQuote(v.category),
        sqlQuote(v.publishedAt),
        sqlQuote(v.durationIso),
        sqlQuote(v.youtubeUrl),
        sqlQuote(v.embedUrl),
        sqlQuote(v.thumbnailUrl),
        sqlQuote(v.tldrSummary),
        sqlQuote(JSON.stringify(v.entities)),
        sqlQuote(JSON.stringify(v.timeline)),
        sqlQuote(JSON.stringify(v.keyTakeaways)),
        sqlQuote(JSON.stringify(v.faq)),
        sqlQuote(v.keywords.join(', ')),
        sqlQuote(v.schemaJsonLd ? JSON.stringify(v.schemaJsonLd) : null),
        sqlQuote(v.r2RawKey),
        sqlQuote(v.r2TranscriptKey),
        sqlQuote(v.createdAt),
        sqlQuote(v.updatedAt),
      ].join(', ');
      return `INSERT OR REPLACE INTO videos (${cols}) VALUES (${vals});`;
    });

    return statements.join('\n') + '\n';
  }
}

/**
 * Exports Cloudflare KV bulk upload JSON (`[{ key, value }]`) compatible with `wrangler kv bulk put`.
 */
export class KvBulkExportStrategy implements ExportStrategy {
  public readonly format = 'kv_bulk' as const;
  public readonly extension = 'json';
  public readonly contentType = 'application/json; charset=utf-8';
  public readonly description = 'Cloudflare KV bulk JSON array for wrangler kv bulk put';

  public export(videos: VideoRecord[]): string {
    const entries = videos.map((video) => ({
      key: buildKvKey.videoSeo(video.slug),
      value: JSON.stringify(video),
    }));
    return JSON.stringify(entries, null, 2);
  }
}

/**
 * Exports AI-Search-friendly Markdown (`llms.txt` / `llms-full.txt`).
 */
export class GeoLlmsTxtExportStrategy implements ExportStrategy {
  public readonly format = 'geo_llms_txt' as const;
  public readonly extension = 'txt';
  public readonly contentType = 'text/plain; charset=utf-8';
  public readonly description = 'AI Search / GEO Markdown index (llms.txt)';

  public export(
    videos: VideoRecord[],
    request: ExportRequest,
    context: { siteUrl: string },
  ): string {
    return generateLlmsTxt(videos, context.siteUrl, request.includeFullContent ?? true);
  }
}

/**
 * Exports RAG / Fine-tuning JSONL (`{ prompt, completion, metadata }`).
 */
export class AiJsonlExportStrategy implements ExportStrategy {
  public readonly format = 'ai_jsonl' as const;
  public readonly extension = 'jsonl';
  public readonly contentType = 'application/x-ndjson; charset=utf-8';
  public readonly description = 'JSONL dataset for RAG, Vector DB, and LLM fine-tuning';

  public export(videos: VideoRecord[]): string {
    const lines: string[] = [];

    for (const v of videos) {
      lines.push(
        JSON.stringify({
          prompt: `Tóm tắt kiến thức chính từ video "${v.seoTitle}"`,
          completion: [
            v.tldrSummary ?? v.metaDescription ?? v.title,
            ...(v.keyTakeaways.length > 0
              ? ['Điểm chính:', ...v.keyTakeaways.map((k) => `- ${k}`)]
              : []),
          ].join('\n'),
          metadata: {
            videoId: v.id,
            slug: v.slug,
            speaker: v.speaker,
            category: v.category,
            youtubeUrl: v.youtubeUrl,
            keywords: v.keywords,
          },
        }),
      );

      for (const item of v.faq) {
        lines.push(
          JSON.stringify({
            prompt: item.q,
            completion: item.a,
            metadata: {
              videoId: v.id,
              slug: v.slug,
              type: 'faq',
              youtubeUrl: v.youtubeUrl,
            },
          }),
        );
      }
    }

    return lines.join('\n') + (lines.length > 0 ? '\n' : '');
  }
}

/**
 * Exports SEO Markdown documents with YAML frontmatter, Timeline, Takeaways, and FAQ.
 */
export class BlogMarkdownExportStrategy implements ExportStrategy {
  public readonly format = 'blog_md' as const;
  public readonly extension = 'md';
  public readonly contentType = 'text/markdown; charset=utf-8';
  public readonly description = 'Markdown articles with SEO frontmatter for CMS/Notion';

  public export(videos: VideoRecord[]): string {
    const docs = videos.map((v) => {
      const lines = [
        '---',
        `title: "${v.seoTitle.replace(/"/g, '\\"')}"`,
        `slug: "${v.slug}"`,
        `description: "${(v.metaDescription ?? '').replace(/"/g, '\\"')}"`,
        `speaker: "${(v.speaker ?? '').replace(/"/g, '\\"')}"`,
        `category: "${(v.category ?? '').replace(/"/g, '\\"')}"`,
        `publishedAt: "${v.publishedAt ?? v.createdAt}"`,
        `youtubeUrl: "${v.youtubeUrl}"`,
        `keywords: [${v.keywords.map((k) => `"${k.replace(/"/g, '\\"')}"`).join(', ')}]`,
        '---',
        '',
        `# ${v.seoTitle}`,
        '',
        v.tldrSummary ? `> ${v.tldrSummary}` : '',
        '',
        `[Xem video gốc trên YouTube](${v.youtubeUrl})`,
        '',
      ];

      if (v.keyTakeaways.length > 0) {
        lines.push('## Điểm chính cần nhớ', '');
        for (const point of v.keyTakeaways) {
          lines.push(`- ${point}`);
        }
        lines.push('');
      }

      if (v.timeline.length > 0) {
        lines.push('## Mục lục thời gian (Timeline)', '');
        for (const ch of v.timeline) {
          lines.push(`- **${ch.time}** — ${ch.topic}`);
        }
        lines.push('');
      }

      if (v.faq.length > 0) {
        lines.push('## Câu hỏi thường gặp (FAQ)', '');
        for (const qa of v.faq) {
          lines.push(`### ${qa.q}`, '', qa.a, '');
        }
      }

      return lines.join('\n').trim();
    });

    return docs.join('\n\n---\n\n') + (docs.length > 0 ? '\n' : '');
  }
}

const DEFAULT_CSV_FIELDS: Array<keyof VideoRecord> = [
  'id',
  'slug',
  'seoTitle',
  'speaker',
  'category',
  'publishedAt',
  'youtubeUrl',
  'tldrSummary',
  'keywords',
];

/**
 * Exports RFC 4180 CSV with customizable column selection for Excel/Sheets/Looker.
 */
export class AnalyticsCsvExportStrategy implements ExportStrategy {
  public readonly format = 'analytics_csv' as const;
  public readonly extension = 'csv';
  public readonly contentType = 'text/csv; charset=utf-8';
  public readonly description = 'Selectable-column CSV for Excel, Sheets, and Looker';

  public export(videos: VideoRecord[], request: ExportRequest): string {
    const fields =
      request.fields && request.fields.length > 0
        ? request.fields
        : DEFAULT_CSV_FIELDS;

    const header = fields.map((f) => escapeCsvCell(f)).join(',');
    const rows = videos.map((video) =>
      fields.map((field) => escapeCsvCell(video[field])).join(','),
    );
    return [header, ...rows].join('\n') + '\n';
  }
}
