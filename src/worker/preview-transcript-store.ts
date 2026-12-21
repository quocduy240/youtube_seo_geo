import { normalizeVietnameseSearchText } from '../domain/services/vietnameseSearch';

export interface StoredTranscriptVersionRow {
  id: string;
  video_id: string;
  source: string;
  content_hash: string;
  is_active: number;
  created_at: string;
}

export interface StoredTranscriptSegmentRow {
  id: string;
  version_id: string;
  video_id: string;
  seq: number;
  start_ms: number;
  end_ms: number;
  text: string;
  search_text: string;
}

export interface TranscriptPreviewStore {
  first(sql: string, params: unknown[]): unknown | null | undefined;
  all(sql: string, params: unknown[]): unknown[] | undefined;
  run(sql: string, params: unknown[]): { success: boolean; meta: { changes: number } } | undefined;
}

/**
 * In-memory D1 handler for `transcript_versions`, `transcript_segments`, and `segments_fts`
 * used strictly in local AI Studio preview and automated unit/integration tests.
 */
export function createTranscriptPreviewStore(options: {
  assertTableExists: (tableName: string) => void;
}): TranscriptPreviewStore {
  const versions = new Map<string, StoredTranscriptVersionRow>();
  const segments = new Map<string, StoredTranscriptSegmentRow>();

  return {
    first(sql: string, params: unknown[]) {
      if (sql.includes('FROM transcript_versions WHERE video_id = ? AND content_hash = ?')) {
        options.assertTableExists('transcript_versions');
        const videoId = String(params[0]);
        const hash = String(params[1]);
        return (
          Array.from(versions.values()).find(
            (v) => v.video_id === videoId && v.content_hash === hash,
          ) ?? null
        );
      }
      if (sql.includes('FROM transcript_versions WHERE video_id = ? AND is_active = 1')) {
        options.assertTableExists('transcript_versions');
        const videoId = String(params[0]);
        const active = Array.from(versions.values())
          .filter((v) => v.video_id === videoId && v.is_active === 1)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        return active[0] ?? null;
      }
      return undefined;
    },

    all(sql: string, params: unknown[]) {
      if (sql.includes('FROM transcript_segments WHERE version_id = ?')) {
        options.assertTableExists('transcript_segments');
        const versionId = String(params[0]);
        const limit = Number(params[1] ?? 500);
        return Array.from(segments.values())
          .filter((s) => s.version_id === versionId)
          .sort((a, b) => a.seq - b.seq)
          .slice(0, limit);
      }

      if (sql.includes('FROM transcript_segments ts')) {
        options.assertTableExists('transcript_segments');
        const activeVersionIds = new Set(
          Array.from(versions.values())
            .filter((v) => v.is_active === 1)
            .map((v) => v.id),
        );
        let list = Array.from(segments.values()).filter((s) => activeVersionIds.has(s.version_id));
        let pIdx = 0;

        if (sql.includes('segments_fts MATCH ?')) {
          const rawMatch = String(params[pIdx++] ?? '');
          const tokens = rawMatch
            .replace(/["*]/g, ' ')
            .split(/\s+/)
            .map((t) => normalizeVietnameseSearchText(t))
            .filter(Boolean);
          if (tokens.length > 0) {
            list = list.filter((s) => tokens.every((tok) => s.search_text.includes(tok)));
          }
        } else if (sql.includes('ts.search_text LIKE ?')) {
          const needle = String(params[pIdx++] ?? '').replace(/%/g, '');
          list = list.filter((s) => s.search_text.includes(needle));
        }

        if (sql.includes('ts.video_id = ?')) {
          const videoId = String(params[pIdx++]);
          list = list.filter((s) => s.video_id === videoId);
        }

        const limit = Number(params[pIdx] ?? 20);
        return list.sort((a, b) => a.start_ms - b.start_ms).slice(0, limit);
      }

      return undefined;
    },

    run(sql: string, params: unknown[]) {
      if (sql.startsWith('UPDATE transcript_versions SET is_active = 0 WHERE video_id = ? AND id != ?')) {
        const videoId = String(params[0]);
        const keepId = String(params[1]);
        let changes = 0;
        for (const v of versions.values()) {
          if (v.video_id === videoId && v.id !== keepId) {
            v.is_active = 0;
            changes += 1;
          }
        }
        return { success: true, meta: { changes } };
      }

      if (sql.startsWith('UPDATE transcript_versions SET is_active = 0 WHERE video_id = ?')) {
        const videoId = String(params[0]);
        let changes = 0;
        for (const v of versions.values()) {
          if (v.video_id === videoId) {
            v.is_active = 0;
            changes += 1;
          }
        }
        return { success: true, meta: { changes } };
      }

      if (sql.startsWith('UPDATE transcript_versions SET is_active = 1 WHERE id = ?')) {
        const v = versions.get(String(params[0]));
        if (v) {
          v.is_active = 1;
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }

      if (sql.startsWith('INSERT INTO transcript_versions')) {
        options.assertTableExists('transcript_versions');
        const id = String(params[0]);
        versions.set(id, {
          id,
          video_id: String(params[1]),
          source: String(params[2]),
          content_hash: String(params[3]),
          is_active: 1,
          created_at: String(params[4]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('INSERT INTO transcript_segments')) {
        options.assertTableExists('transcript_segments');
        const id = String(params[0]);
        segments.set(id, {
          id,
          version_id: String(params[1]),
          video_id: String(params[2]),
          seq: Number(params[3]),
          start_ms: Number(params[4]),
          end_ms: Number(params[5]),
          text: String(params[6]),
          search_text: String(params[7]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      return undefined;
    },
  };
}
