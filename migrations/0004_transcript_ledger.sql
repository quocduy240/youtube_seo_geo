CREATE TABLE IF NOT EXISTS transcript_versions (
    id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('manual', 'owner_caption', 'gemini')),
    content_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(video_id, content_hash),
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_transcript_versions_video ON transcript_versions(video_id, is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS transcript_segments (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL,
    video_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    text TEXT NOT NULL,
    search_text TEXT NOT NULL,
    UNIQUE(version_id, seq),
    FOREIGN KEY (version_id) REFERENCES transcript_versions(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_segments_video ON transcript_segments(video_id, start_ms);
CREATE INDEX IF NOT EXISTS idx_segments_version ON transcript_segments(version_id, seq);

CREATE VIRTUAL TABLE IF NOT EXISTS segments_fts USING fts5(
    video_id UNINDEXED,
    search_text,
    content='transcript_segments',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS trg_segments_fts_ai
AFTER INSERT ON transcript_segments
BEGIN
    INSERT INTO segments_fts(rowid, video_id, search_text)
    VALUES (new.rowid, new.video_id, new.search_text);
END;

CREATE TRIGGER IF NOT EXISTS trg_segments_fts_ad
AFTER DELETE ON transcript_segments
BEGIN
    INSERT INTO segments_fts(segments_fts, rowid, video_id, search_text)
    VALUES ('delete', old.rowid, old.video_id, old.search_text);
END;

CREATE TRIGGER IF NOT EXISTS trg_segments_fts_au
AFTER UPDATE ON transcript_segments
BEGIN
    INSERT INTO segments_fts(segments_fts, rowid, video_id, search_text)
    VALUES ('delete', old.rowid, old.video_id, old.search_text);
    INSERT INTO segments_fts(rowid, video_id, search_text)
    VALUES (new.rowid, new.video_id, new.search_text);
END;

DROP TRIGGER IF EXISTS trg_videos_fts_ai;
DROP TRIGGER IF EXISTS trg_videos_fts_ad;
DROP TRIGGER IF EXISTS trg_videos_fts_au;
DROP TABLE IF EXISTS videos_fts;

CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
    id UNINDEXED,
    title,
    seo_title,
    tldr_summary,
    keywords,
    speaker,
    category,
    tokenize='unicode61 remove_diacritics 2'
);

INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
SELECT
    rowid,
    id,
    replace(replace(COALESCE(title, ''), 'đ', 'd'), 'Đ', 'D'),
    replace(replace(COALESCE(seo_title, ''), 'đ', 'd'), 'Đ', 'D'),
    replace(replace(COALESCE(tldr_summary, ''), 'đ', 'd'), 'Đ', 'D'),
    replace(replace(COALESCE(keywords, ''), 'đ', 'd'), 'Đ', 'D'),
    replace(replace(COALESCE(speaker, ''), 'đ', 'd'), 'Đ', 'D'),
    replace(replace(COALESCE(category, ''), 'đ', 'd'), 'Đ', 'D')
FROM videos;

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ai
AFTER INSERT ON videos
BEGIN
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (
        new.rowid,
        new.id,
        replace(replace(COALESCE(new.title, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.seo_title, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.tldr_summary, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.keywords, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.speaker, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.category, ''), 'đ', 'd'), 'Đ', 'D')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_ad
AFTER DELETE ON videos
BEGIN
    DELETE FROM videos_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS trg_videos_fts_au
AFTER UPDATE ON videos
BEGIN
    DELETE FROM videos_fts WHERE rowid = old.rowid;
    INSERT INTO videos_fts(rowid, id, title, seo_title, tldr_summary, keywords, speaker, category)
    VALUES (
        new.rowid,
        new.id,
        replace(replace(COALESCE(new.title, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.seo_title, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.tldr_summary, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.keywords, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.speaker, ''), 'đ', 'd'), 'Đ', 'D'),
        replace(replace(COALESCE(new.category, ''), 'đ', 'd'), 'Đ', 'D')
    );
END;
