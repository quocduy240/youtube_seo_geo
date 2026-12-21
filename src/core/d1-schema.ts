import type { D1Database } from '@cloudflare/workers-types';
import { createLogger } from './logger';

const logger = createLogger('core.d1-schema');

const CORE_TABLE_NAMES = [
  'channels',
  'ingest_jobs',
  'videos',
  'videos_fts',
  'entities',
  'knowledge_atoms',
  'content_entity_links',
  'satellite_briefs',
  'satellite_targets',
] as const;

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
    transcript_source TEXT DEFAULT 'auto',
    needs_enrich INTEGER DEFAULT 0,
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
  'CREATE INDEX IF NOT EXISTS idx_videos_needs_enrich ON videos(needs_enrich)',
  `CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    canonical_name TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL,
    attributes_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(entity_type)',
  'CREATE INDEX IF NOT EXISTS idx_entities_slug ON entities(slug)',
  `CREATE TABLE IF NOT EXISTS knowledge_atoms (
    id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    intent_cluster TEXT NOT NULL,
    awareness_stage TEXT NOT NULL,
    bluf_answer TEXT NOT NULL,
    actionable_steps_json TEXT NOT NULL DEFAULT '[]',
    evidence_quote TEXT NOT NULL DEFAULT '',
    start_sec INTEGER NOT NULL DEFAULT 0,
    end_sec INTEGER NOT NULL DEFAULT 0,
    speaker TEXT NOT NULL DEFAULT 'Chuyên gia',
    ymyl_disclaimer_required INTEGER NOT NULL DEFAULT 1,
    svg_template TEXT,
    svg_data_json TEXT,
    status TEXT DEFAULT 'draft',
    reviewed_at TEXT,
    reviewer_email TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_atoms_video ON knowledge_atoms(video_id)',
  'CREATE INDEX IF NOT EXISTS idx_atoms_intent ON knowledge_atoms(intent_cluster)',
  'CREATE INDEX IF NOT EXISTS idx_atoms_stage ON knowledge_atoms(awareness_stage)',
  'CREATE INDEX IF NOT EXISTS idx_atoms_status ON knowledge_atoms(status)',
  `CREATE TABLE IF NOT EXISTS content_entity_links (
    id TEXT PRIMARY KEY,
    atom_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    relation_type TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.9,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(atom_id, entity_id, relation_type)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_links_atom ON content_entity_links(atom_id)',
  'CREATE INDEX IF NOT EXISTS idx_links_entity ON content_entity_links(entity_id)',
  `CREATE TABLE IF NOT EXISTS satellite_briefs (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    target_keyword TEXT NOT NULL,
    intent_cluster TEXT NOT NULL,
    bluf_summary TEXT NOT NULL,
    atom_ids_json TEXT NOT NULL DEFAULT '[]',
    entity_ids_json TEXT NOT NULL DEFAULT '[]',
    svg_template TEXT,
    markdown_content TEXT NOT NULL,
    schema_jsonld TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'ready',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_briefs_slug ON satellite_briefs(slug)',
  'CREATE INDEX IF NOT EXISTS idx_briefs_status ON satellite_briefs(status)',
  `CREATE TABLE IF NOT EXISTS satellite_targets (
    id TEXT PRIMARY KEY,
    site_name TEXT NOT NULL,
    domain TEXT UNIQUE NOT NULL,
    tone_profile TEXT DEFAULT 'giao-duc-am-ap',
    default_cta TEXT,
    webhook_url TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  'CREATE INDEX IF NOT EXISTS idx_targets_active ON satellite_targets(active)',
];

const D1_OPTIONAL_COLUMN_UPGRADES: readonly string[] = [
  "ALTER TABLE knowledge_atoms ADD COLUMN status TEXT DEFAULT 'draft'",
  'ALTER TABLE knowledge_atoms ADD COLUMN reviewed_at TEXT',
  'ALTER TABLE knowledge_atoms ADD COLUMN reviewer_email TEXT',
  "ALTER TABLE videos ADD COLUMN transcript_source TEXT DEFAULT 'auto'",
  'ALTER TABLE videos ADD COLUMN needs_enrich INTEGER DEFAULT 0',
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
  const placeholders = CORE_TABLE_NAMES.map(() => '?').join(', ');
  const row = await db
    .prepare(`SELECT COUNT(*) AS total FROM sqlite_master WHERE name IN (${placeholders})`)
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

  for (const upgradeSql of D1_OPTIONAL_COLUMN_UPGRADES) {
    try {
      await db.prepare(upgradeSql).run();
    } catch {
      // Column already exists on upgraded databases
    }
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
