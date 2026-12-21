CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    auto_sync INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ingest_jobs (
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
);

CREATE TABLE IF NOT EXISTS videos (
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
);

CREATE INDEX IF NOT EXISTS idx_channels_auto_sync ON channels(auto_sync, last_synced_at);
CREATE INDEX IF NOT EXISTS idx_ingest_jobs_status_created ON ingest_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_slug ON videos(slug);
CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos(channel_id);
CREATE INDEX IF NOT EXISTS idx_videos_speaker ON videos(speaker);
CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category);
CREATE INDEX IF NOT EXISTS idx_videos_published_at ON videos(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_created_at ON videos(created_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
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
);

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ai
AFTER INSERT ON videos
BEGIN
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (new.rowid, new.id, new.title, new.seo_title, new.tldr_summary, new.keywords, new.speaker, new.category);
END;

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ad
AFTER DELETE ON videos
BEGIN
    INSERT INTO videos_fts(videos_fts, rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES ('delete', old.rowid, old.id, old.title, old.seo_title, old.tldr_summary, old.keywords, old.speaker, old.category);
END;

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_au
AFTER UPDATE ON videos
BEGIN
    INSERT INTO videos_fts(videos_fts, rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES ('delete', old.rowid, old.id, old.title, old.seo_title, old.tldr_summary, old.keywords, old.speaker, old.category);
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (new.rowid, new.id, new.title, new.seo_title, new.tldr_summary, new.keywords, new.speaker, new.category);
END;
