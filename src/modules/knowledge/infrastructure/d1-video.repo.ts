import type { D1Database } from '@cloudflare/workers-types';
import type { VideoRecord } from '../../../core/types';
import { replaceVietnameseD } from '../../../domain/services/vietnameseSearch';
import type {
  PaginatedVideoSummaries,
  VideoExportFilter,
  VideoMetadataRefreshInput,
  VideoRepository,
  VideoSearchFilter,
  VideoUpsertInput,
} from '../domain/video.repository';
import {
  mapSummaryRow,
  mapVideoRow,
  type VideoRow,
  type VideoSummaryRow,
} from './d1-video.mappers';

/**
 * Sanitizes user search text into a safe SQLite FTS5 MATCH expression.
 * Normalizes Vietnamese `đ`/`Đ` -> `d` so queries like `duong` match `đường` in D1 FTS5,
 * and strips FTS5 syntax operators to prevent malformed MATCH errors or query injection.
 */
export function sanitizeFts5Query(rawQuery: string): string {
  const cleanedTokens = replaceVietnameseD(rawQuery)
    .replace(/["*^():{}\[\]\\+-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !/^(AND|OR|NOT|NEAR)$/i.test(token))
    .slice(0, 12);

  if (cleanedTokens.length === 0) {
    return '';
  }

  return cleanedTokens.map((token) => `"${token}"*`).join(' ');
}

/**
 * Cloudflare D1 implementation of VideoRepository with Vietnamese FTS5 search,
 * deterministic slug collision resolution (B10), and non-destructive metadata refresh (B2).
 */
export class D1VideoRepository implements VideoRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  private async resolveUniqueSlug(videoId: string, desiredSlug: string): Promise<string> {
    const cleanDesired = desiredSlug.trim() || `video-${videoId.toLowerCase()}`;
    const existingBySlug = await this.findBySlug(cleanDesired);
    if (!existingBySlug || existingBySlug.id === videoId) {
      return cleanDesired;
    }

    const suffix = videoId.toLowerCase().replace(/[^a-z0-9]/g, '') || 'v2';
    const maxBase = Math.max(8, 95 - suffix.length);
    const trimmedBase = cleanDesired.slice(0, maxBase).replace(/-+$/g, '');
    return `${trimmedBase}-${suffix}`;
  }

  public async upsert(video: VideoUpsertInput): Promise<VideoRecord> {
    const now = new Date().toISOString();
    const keywordsStr = video.keywords.join(', ');
    const safeSlug = await this.resolveUniqueSlug(video.id, video.slug);

    await this.db
      .prepare(
        'INSERT INTO videos (id, channel_id, slug, title, seo_title, meta_description, speaker, category, published_at, duration_iso, youtube_url, embed_url, thumbnail_url, tldr_summary, entities_json, timeline_json, key_takeaways_json, faq_json, keywords, schema_json_ld, r2_raw_key, r2_transcript_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET channel_id = excluded.channel_id, slug = excluded.slug, title = excluded.title, seo_title = excluded.seo_title, meta_description = excluded.meta_description, speaker = excluded.speaker, category = excluded.category, published_at = excluded.published_at, duration_iso = excluded.duration_iso, youtube_url = excluded.youtube_url, embed_url = excluded.embed_url, thumbnail_url = excluded.thumbnail_url, tldr_summary = excluded.tldr_summary, entities_json = excluded.entities_json, timeline_json = excluded.timeline_json, key_takeaways_json = excluded.key_takeaways_json, faq_json = excluded.faq_json, keywords = excluded.keywords, schema_json_ld = excluded.schema_json_ld, r2_raw_key = excluded.r2_raw_key, r2_transcript_key = excluded.r2_transcript_key, updated_at = excluded.updated_at',
      )
      .bind(
        video.id,
        video.channelId,
        safeSlug,
        video.title,
        video.seoTitle,
        video.metaDescription,
        video.speaker,
        video.category,
        video.publishedAt,
        video.durationIso,
        video.youtubeUrl,
        video.embedUrl,
        video.thumbnailUrl,
        video.tldrSummary,
        JSON.stringify(video.entities),
        JSON.stringify(video.timeline),
        JSON.stringify(video.keyTakeaways),
        JSON.stringify(video.faq),
        keywordsStr,
        video.schemaJsonLd ? JSON.stringify(video.schemaJsonLd) : null,
        video.r2RawKey,
        video.r2TranscriptKey,
        now,
        now,
      )
      .run();

    const saved = await this.findById(video.id);
    if (!saved) {
      return {
        ...video,
        slug: safeSlug,
        createdAt: now,
        updatedAt: now,
      };
    }
    return saved;
  }

  /**
   * Refreshes only upstream raw YouTube fields (`title`, `published_at`, `duration_iso`,
   * `thumbnail_url`, `r2_raw_key`, `r2_transcript_key`) without clobbering human-edited
   * `slug`, `seo_title`, `meta_description`, `speaker`, `category`, `tldr_summary`, `faq`,
   * `timeline`, `keywords`, or `schema_json_ld`.
   */
  public async refreshMetadata(
    input: VideoMetadataRefreshInput,
  ): Promise<VideoRecord | null> {
    const existing = await this.findById(input.id);
    if (!existing) {
      return null;
    }

    const now = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE videos SET channel_id = COALESCE(?, channel_id), title = ?, published_at = COALESCE(?, published_at), duration_iso = COALESCE(?, duration_iso), thumbnail_url = COALESCE(?, thumbnail_url), r2_raw_key = COALESCE(?, r2_raw_key), r2_transcript_key = COALESCE(?, r2_transcript_key), updated_at = ? WHERE id = ?',
      )
      .bind(
        input.channelId ?? null,
        input.title,
        input.publishedAt,
        input.durationIso,
        input.thumbnailUrl,
        input.r2RawKey,
        input.r2TranscriptKey,
        now,
        input.id,
      )
      .run();

    return (await this.findById(input.id)) ?? existing;
  }

  public async findById(id: string): Promise<VideoRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, channel_id, slug, title, seo_title, meta_description, speaker, category, published_at, duration_iso, youtube_url, embed_url, thumbnail_url, tldr_summary, entities_json, timeline_json, key_takeaways_json, faq_json, keywords, schema_json_ld, r2_raw_key, r2_transcript_key, created_at, updated_at FROM videos WHERE id = ? LIMIT 1',
      )
      .bind(id)
      .first<VideoRow>();

    return row ? mapVideoRow(row) : null;
  }

  public async findBySlug(slug: string): Promise<VideoRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, channel_id, slug, title, seo_title, meta_description, speaker, category, published_at, duration_iso, youtube_url, embed_url, thumbnail_url, tldr_summary, entities_json, timeline_json, key_takeaways_json, faq_json, keywords, schema_json_ld, r2_raw_key, r2_transcript_key, created_at, updated_at FROM videos WHERE slug = ? LIMIT 1',
      )
      .bind(slug)
      .first<VideoRow>();

    return row ? mapVideoRow(row) : null;
  }

  public async searchSummaries(
    filter: VideoSearchFilter,
  ): Promise<PaginatedVideoSummaries> {
    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const limit = Math.min(Math.max(1, Math.floor(filter.limit ?? 20)), 50);
    const offset = (page - 1) * limit;
    const ftsQuery = filter.query ? sanitizeFts5Query(filter.query) : '';

    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (ftsQuery) {
      whereClauses.push('videos_fts MATCH ?');
      params.push(ftsQuery);
    }
    if (filter.channelId) {
      whereClauses.push('v.channel_id = ?');
      params.push(filter.channelId);
    }
    if (filter.speaker) {
      whereClauses.push('v.speaker = ?');
      params.push(filter.speaker);
    }
    if (filter.category) {
      whereClauses.push('v.category = ?');
      params.push(filter.category);
    }

    const fromClause = ftsQuery
      ? 'FROM videos v INNER JOIN videos_fts ON videos_fts.rowid = v.rowid'
      : 'FROM videos v';
    const whereSql =
      whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';
    const orderSql = ftsQuery
      ? ' ORDER BY bm25(videos_fts) ASC, COALESCE(v.published_at, v.created_at) DESC'
      : ' ORDER BY COALESCE(v.published_at, v.created_at) DESC';

    try {
      const countStmt = this.db
        .prepare(`SELECT COUNT(*) AS total ${fromClause}${whereSql}`)
        .bind(...params);
      const rowsStmt = this.db
        .prepare(
          `SELECT v.id, v.slug, v.title, v.seo_title, v.speaker, v.category, v.published_at, v.thumbnail_url, v.tldr_summary ${fromClause}${whereSql}${orderSql} LIMIT ? OFFSET ?`,
        )
        .bind(...params, limit, offset);

      let totalCount = 0;
      let summaryRows: VideoSummaryRow[] = [];

      if (typeof this.db.batch === 'function') {
        const [countRes, rowsRes] = await this.db.batch([countStmt, rowsStmt]);
        const firstCount = (countRes?.results as Array<{ total: number }> | undefined)?.[0];
        totalCount = Number(firstCount?.total ?? 0);
        summaryRows = (rowsRes?.results as VideoSummaryRow[] | undefined) ?? [];
      } else {
        const countRow = await countStmt.first<{ total: number }>();
        const rows = await rowsStmt.all<VideoSummaryRow>();
        totalCount = Number(countRow?.total ?? 0);
        summaryRows = rows.results ?? [];
      }

      return {
        items: summaryRows.map(mapSummaryRow),
        total: totalCount,
        page,
        limit,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err ?? '');
      if (!ftsQuery || !/videos_fts/i.test(message)) {
        throw err;
      }
      return this.searchSummariesWithLike(filter, page, limit, offset);
    }
  }

  private async searchSummariesWithLike(
    filter: VideoSearchFilter,
    page: number,
    limit: number,
    offset: number,
  ): Promise<PaginatedVideoSummaries> {
    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (filter.query?.trim()) {
      const pattern = `%${filter.query.trim()}%`;
      whereClauses.push(
        '(v.title LIKE ? OR v.seo_title LIKE ? OR COALESCE(v.tldr_summary, \'\') LIKE ? OR COALESCE(v.keywords, \'\') LIKE ? OR COALESCE(v.speaker, \'\') LIKE ? OR COALESCE(v.category, \'\') LIKE ?)',
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }
    if (filter.channelId) {
      whereClauses.push('v.channel_id = ?');
      params.push(filter.channelId);
    }
    if (filter.speaker) {
      whereClauses.push('v.speaker = ?');
      params.push(filter.speaker);
    }
    if (filter.category) {
      whereClauses.push('v.category = ?');
      params.push(filter.category);
    }

    const whereSql =
      whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';
    const orderSql = ' ORDER BY COALESCE(v.published_at, v.created_at) DESC';

    const countRow = await this.db
      .prepare(`SELECT COUNT(*) AS total FROM videos v${whereSql}`)
      .bind(...params)
      .first<{ total: number }>();

    const rows = await this.db
      .prepare(
        `SELECT v.id, v.slug, v.title, v.seo_title, v.speaker, v.category, v.published_at, v.thumbnail_url, v.tldr_summary FROM videos v${whereSql}${orderSql} LIMIT ? OFFSET ?`,
      )
      .bind(...params, limit, offset)
      .all<VideoSummaryRow>();

    return {
      items: (rows.results ?? []).map(mapSummaryRow),
      total: Number(countRow?.total ?? 0),
      page,
      limit,
    };
  }

  public async listForExport(filter?: VideoExportFilter): Promise<VideoRecord[]> {
    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (filter?.videoIds && filter.videoIds.length > 0) {
      const cappedIds = filter.videoIds.slice(0, 200);
      const placeholders = cappedIds.map(() => '?').join(', ');
      whereClauses.push(`id IN (${placeholders})`);
      params.push(...cappedIds);
    }
    if (filter?.channelId) {
      whereClauses.push('channel_id = ?');
      params.push(filter.channelId);
    }
    if (filter?.category) {
      whereClauses.push('category = ?');
      params.push(filter.category);
    }

    const whereSql =
      whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';
    const limit = Math.min(Math.max(1, filter?.limit ?? 500), 1000);

    const rows = await this.db
      .prepare(
        `SELECT id, channel_id, slug, title, seo_title, meta_description, speaker, category, published_at, duration_iso, youtube_url, embed_url, thumbnail_url, tldr_summary, entities_json, timeline_json, key_takeaways_json, faq_json, keywords, schema_json_ld, r2_raw_key, r2_transcript_key, created_at, updated_at FROM videos${whereSql} ORDER BY COALESCE(published_at, created_at) DESC LIMIT ?`,
      )
      .bind(...params, limit)
      .all<VideoRow>();

    return (rows.results ?? []).map(mapVideoRow);
  }

  public async listAllForGeo(limit = 500): Promise<VideoRecord[]> {
    return this.listForExport({ limit });
  }

  public async deleteById(id: string): Promise<boolean> {
    const result = await this.db
      .prepare('DELETE FROM videos WHERE id = ?')
      .bind(id)
      .run();

    return Number(result.meta?.changes ?? 0) > 0;
  }
}
