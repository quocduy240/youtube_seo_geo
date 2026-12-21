import type { D1Database } from '@cloudflare/workers-types';
import {
  computeTranscriptHash,
  parseTranscriptToSegments,
  type TranscriptFormat,
  type TranscriptSegmentDraft,
  type TranscriptSource,
} from '../../domain/transcript/TranscriptParser';
import { normalizeVietnameseSearchText } from '../../domain/services/vietnameseSearch';

export interface TranscriptVersionRecord {
  id: string;
  videoId: string;
  source: TranscriptSource;
  contentHash: string;
  isActive: boolean;
  createdAt: string;
}

export interface TranscriptSegmentRecord {
  id: string;
  versionId: string;
  videoId: string;
  seq: number;
  startMs: number;
  endMs: number;
  text: string;
  searchText: string;
}

export interface SegmentSearchHit {
  segmentId: string;
  versionId: string;
  videoId: string;
  seq: number;
  startMs: number;
  endMs: number;
  startSec: number;
  text: string;
  youtubeTimestampUrl: string;
}

export interface SaveTranscriptVersionResult {
  version: TranscriptVersionRecord;
  format: TranscriptFormat;
  segmentCount: number;
  reusedExisting: boolean;
}

interface VersionRow {
  id: string;
  video_id: string;
  source: string;
  content_hash: string;
  is_active: number;
  created_at: string;
}

interface SegmentRow {
  id: string;
  version_id: string;
  video_id: string;
  seq: number;
  start_ms: number;
  end_ms: number;
  text: string;
  search_text: string;
}

function mapVersionRow(row: VersionRow): TranscriptVersionRecord {
  return {
    id: row.id,
    videoId: row.video_id,
    source: (row.source as TranscriptSource) || 'manual',
    contentHash: row.content_hash,
    isActive: Number(row.is_active) === 1,
    createdAt: row.created_at,
  };
}

function mapSegmentRow(row: SegmentRow): TranscriptSegmentRecord {
  return {
    id: row.id,
    versionId: row.version_id,
    videoId: row.video_id,
    seq: Number(row.seq),
    startMs: Number(row.start_ms),
    endMs: Number(row.end_ms),
    text: row.text,
    searchText: row.search_text,
  };
}

function buildSegmentFtsQuery(rawQuery: string): string {
  const normalized = normalizeVietnameseSearchText(rawQuery);
  const tokens = normalized
    .split(/\s+/)
    .filter((token) => token.length > 0 && !/^(and|or|not|near)$/i.test(token))
    .slice(0, 12);
  return tokens.map((token) => `"${token}"*`).join(' ');
}

/**
 * Cloudflare D1 repository for versioned Transcript Ledger (`transcript_versions` +
 * `transcript_segments` + `segments_fts`) with atomic `db.batch()` writes and `&t=<sec>s` deep links.
 * Pure parameterized D1 SQL — zero `--` comments, zero `WITH` CTEs.
 */
export class D1TranscriptLedgerRepository {
  constructor(private readonly db: D1Database) {}

  async saveTranscriptVersion(input: {
    videoId: string;
    source: TranscriptSource;
    rawContent: string;
    filenameHint?: string;
  }): Promise<SaveTranscriptVersionResult> {
    const contentHash = await computeTranscriptHash(input.rawContent);
    const parsed = parseTranscriptToSegments(input.rawContent, input.filenameHint);

    const existing = await this.db
      .prepare(
        'SELECT id, video_id, source, content_hash, is_active, created_at FROM transcript_versions WHERE video_id = ? AND content_hash = ? LIMIT 1',
      )
      .bind(input.videoId, contentHash)
      .first<VersionRow>();

    if (existing) {
      await this.db.batch([
        this.db
          .prepare('UPDATE transcript_versions SET is_active = 0 WHERE video_id = ? AND id != ?')
          .bind(input.videoId, existing.id),
        this.db
          .prepare('UPDATE transcript_versions SET is_active = 1 WHERE id = ?')
          .bind(existing.id),
      ]);
      const segs = await this.listSegmentsByVersion(existing.id);
      return {
        version: { ...mapVersionRow(existing), isActive: true },
        format: parsed.format,
        segmentCount: segs.length,
        reusedExisting: true,
      };
    }

    const versionId = `tv_${input.videoId}_${contentHash.slice(0, 10)}`;
    const now = new Date().toISOString();

    const batchStatements = [
      this.db
        .prepare('UPDATE transcript_versions SET is_active = 0 WHERE video_id = ?')
        .bind(input.videoId),
      this.db
        .prepare(
          'INSERT INTO transcript_versions (id, video_id, source, content_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
        )
        .bind(versionId, input.videoId, input.source, contentHash, now),
    ];

    const chunkSize = 80;
    const segments: TranscriptSegmentDraft[] = parsed.segments;
    for (let i = 0; i < Math.min(segments.length, chunkSize); i += 1) {
      const seg = segments[i];
      batchStatements.push(
        this.db
          .prepare(
            'INSERT INTO transcript_segments (id, version_id, video_id, seq, start_ms, end_ms, text, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            `seg_${versionId}_${seg.seq}`,
            versionId,
            input.videoId,
            seg.seq,
            seg.startMs,
            seg.endMs,
            seg.text,
            seg.searchText,
          ),
      );
    }

    await this.db.batch(batchStatements);

    for (let offset = chunkSize; offset < segments.length; offset += chunkSize) {
      const chunk = segments.slice(offset, offset + chunkSize);
      await this.db.batch(
        chunk.map((seg) =>
          this.db
            .prepare(
              'INSERT INTO transcript_segments (id, version_id, video_id, seq, start_ms, end_ms, text, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            )
            .bind(
              `seg_${versionId}_${seg.seq}`,
              versionId,
              input.videoId,
              seg.seq,
              seg.startMs,
              seg.endMs,
              seg.text,
              seg.searchText,
            ),
        ),
      );
    }

    return {
      version: {
        id: versionId,
        videoId: input.videoId,
        source: input.source,
        contentHash,
        isActive: true,
        createdAt: now,
      },
      format: parsed.format,
      segmentCount: segments.length,
      reusedExisting: false,
    };
  }

  async getActiveVersion(videoId: string): Promise<TranscriptVersionRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, video_id, source, content_hash, is_active, created_at FROM transcript_versions WHERE video_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1',
      )
      .bind(videoId)
      .first<VersionRow>();
    return row ? mapVersionRow(row) : null;
  }

  async listSegmentsByVersion(versionId: string, limit = 500): Promise<TranscriptSegmentRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 2000);
    const res = await this.db
      .prepare(
        'SELECT id, version_id, video_id, seq, start_ms, end_ms, text, search_text FROM transcript_segments WHERE version_id = ? ORDER BY seq ASC LIMIT ?',
      )
      .bind(versionId, safeLimit)
      .all<SegmentRow>();
    return (res.results ?? []).map(mapSegmentRow);
  }

  async listActiveSegmentsByVideo(videoId: string, limit = 500): Promise<TranscriptSegmentRecord[]> {
    const active = await this.getActiveVersion(videoId);
    if (!active) {
      return [];
    }
    return this.listSegmentsByVersion(active.id, limit);
  }

  async searchSegments(params: {
    query: string;
    videoId?: string;
    limit?: number;
  }): Promise<SegmentSearchHit[]> {
    const ftsQuery = buildSegmentFtsQuery(params.query);
    if (!ftsQuery) {
      return [];
    }
    const safeLimit = Math.min(Math.max(params.limit ?? 20, 1), 50);

    try {
      const clauses = ['segments_fts MATCH ?', 'tv.is_active = 1'];
      const bindParams: unknown[] = [ftsQuery];
      if (params.videoId) {
        clauses.push('ts.video_id = ?');
        bindParams.push(params.videoId);
      }

      const sql = `SELECT ts.id, ts.version_id, ts.video_id, ts.seq, ts.start_ms, ts.end_ms, ts.text, ts.search_text FROM transcript_segments ts INNER JOIN segments_fts ON segments_fts.rowid = ts.rowid INNER JOIN transcript_versions tv ON tv.id = ts.version_id WHERE ${clauses.join(' AND ')} ORDER BY bm25(segments_fts) ASC, ts.start_ms ASC LIMIT ?`;
      const res = await this.db
        .prepare(sql)
        .bind(...bindParams, safeLimit)
        .all<SegmentRow>();
      return (res.results ?? []).map(toSearchHit);
    } catch {
      const normalized = normalizeVietnameseSearchText(params.query);
      const clauses = ['ts.search_text LIKE ?', 'tv.is_active = 1'];
      const bindParams: unknown[] = [`%${normalized}%`];
      if (params.videoId) {
        clauses.push('ts.video_id = ?');
        bindParams.push(params.videoId);
      }
      const sql = `SELECT ts.id, ts.version_id, ts.video_id, ts.seq, ts.start_ms, ts.end_ms, ts.text, ts.search_text FROM transcript_segments ts INNER JOIN transcript_versions tv ON tv.id = ts.version_id WHERE ${clauses.join(' AND ')} ORDER BY ts.start_ms ASC LIMIT ?`;
      const res = await this.db
        .prepare(sql)
        .bind(...bindParams, safeLimit)
        .all<SegmentRow>();
      return (res.results ?? []).map(toSearchHit);
    }
  }
}

function toSearchHit(row: SegmentRow): SegmentSearchHit {
  const startMs = Number(row.start_ms);
  const startSec = Math.floor(startMs / 1000);
  return {
    segmentId: row.id,
    versionId: row.version_id,
    videoId: row.video_id,
    seq: Number(row.seq),
    startMs,
    endMs: Number(row.end_ms),
    startSec,
    text: row.text,
    youtubeTimestampUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(row.video_id)}&t=${startSec}s`,
  };
}
