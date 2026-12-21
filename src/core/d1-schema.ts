import type { D1Database } from '@cloudflare/workers-types';
import { createLogger } from './logger';

const logger = createLogger('core.d1-schema');

const CORE_TABLE_NAMES = ['channels', 'ingest_jobs', 'videos', 'videos_fts'] as const;

/**
 * Idempotent core DDL statements for Cloudflare D1.
 * Strictly free of SQL comments (`--`) and CTEs (`WITH`) per Cloudflare D1 rules.
 */
export const D1_CORE_DDL_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    auto_sync INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS ingest_jobs (
    id TEXT PRIMARY KEY,
    input_type TEXT NOT NULL CHECK (input_type IN ('channel', 'playlist', 'single', 'batch')),
    target_url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
    total_videos INTEGER NOT NULL DEFAULT 0,
    processed_videos INTEGER NOT NULL DEFAULT 0,
    failed_videos INTEGER NOT NULL DEFAULT 0,
    error_log TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    channel_id TEXT,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    seo_title TEXT NOT NULL,
    meta_description TEXT,
    speaker TEXT,
    category TEXT,
    published_at TEXT,
    duration_iso TEXT,
    youtube_url TEXT NOT NULL,
    embed_url TEXT NOT NULL,
    thumbnail_url TEXT,
    tldr_summary TEXT,
    entities_json TEXT,
    timeline_json TEXT,
    key_takeaways_json TEXT,
    faq_json TEXT,
    keywords TEXT,
    schema_json_ld TEXT,
    r2_raw_key TEXT,
    r2_transcript_key TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE SET NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_channels_auto_sync ON channels(auto_sync, last_synced_at)',
  'CREATE INDEX IF NOT EXISTS idx_ingest_jobs_status_created ON ingest_jobs(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_videos_slug ON videos(slug)',
  'CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos(channel_id)',
  'CREATE INDEX IF NOT EXISTS idx_videos_speaker ON videos(speaker)',
  'CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category)',
  'CREATE INDEX IF NOT EXISTS idx_videos_published_at ON videos(published_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_videos_created_at ON videos(created_at DESC)',
];

/**
 * Idempotent Vietnamese FTS5 virtual table and synchronization triggers.
 */
export const D1_FTS_DDL_STATEMENTS: readonly string[] = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
    id UNINDEXED,
    title,
    seo_title,
    tldr_summary,
    keywords,
    speaker,
    category,
    content='videos',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
  )`,
  `CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ai
  AFTER INSERT ON videos
  BEGIN
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (new.rowid, new.id, new.title, new.seo_title, new.tldr_summary, new.keywords, new.speaker, new.category);
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ad
  AFTER DELETE ON videos
  BEGIN
    INSERT INTO videos_fts(videos_fts, rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES ('delete', old.rowid, old.id, old.title, old.seo_title, old.tldr_summary, old.keywords, old.speaker, old.category);
  END`,
  `CREATE TRIGGER IF NOT EXISTS trg_videos_fts_au
  AFTER UPDATE ON videos
  BEGIN
    INSERT INTO videos_fts(videos_fts, rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES ('delete', old.rowid, old.id, old.title, old.seo_title, old.tldr_summary, old.keywords, old.speaker, old.category);
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (new.rowid, new.id, new.title, new.seo_title, new.tldr_summary, new.keywords, new.speaker, new.category);
  END`,
];

/**
 * Checks whether all core tables already exist in D1 `sqlite_master`.
 */
async function hasAllCoreTables(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS total FROM sqlite_master WHERE name IN (?, ?, ?, ?)',
    )
    .bind(...CORE_TABLE_NAMES)
    .first<{ total: number }>();

  return Number(row?.total ?? 0) >= CORE_TABLE_NAMES.length;
}

/**
 * Idempotently initializes the required Cloudflare D1 schema (`channels`, `ingest_jobs`,
 * `videos`, indexes, `videos_fts`, and triggers) via single-statement `prepare().run()` calls.
 * Prevents `D1_ERROR: no such table: videos: SQLITE_ERROR` on freshly provisioned databases.
 */
export async function ensureD1Schema(
  db: D1Database,
  options?: { force?: boolean },
): Promise<{ created: boolean }> {
  if (!options?.force) {
    try {
      if (await hasAllCoreTables(db)) {
        return { created: false };
      }
    } catch {
      // Proceed to DDL creation if metadata check fails
    }
  }

  for (const statement of D1_CORE_DDL_STATEMENTS) {
    await db.prepare(statement).run();
  }

  for (const statement of D1_FTS_DDL_STATEMENTS) {
    try {
      await db.prepare(statement).run();
    } catch (err) {
      logger.warn('Optional FTS5 DDL statement failed during D1 bootstrap', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  return { created: true };
}

/**
 * Detects SQLite / Cloudflare D1 missing-table errors to trigger safe self-healing.
 */
export function isMissingTableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /no such table/i.test(message);
}
