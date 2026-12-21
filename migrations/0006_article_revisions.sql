CREATE TABLE IF NOT EXISTS article_revisions (
    slug TEXT NOT NULL,
    revision INTEGER NOT NULL,
    video_id TEXT NOT NULL,
    origin TEXT NOT NULL CHECK (origin IN ('build', 'import', 'upgrade', 'edit', 'approve')),
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (slug, revision),
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_article_revisions_video ON article_revisions(video_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_article_revisions_created ON article_revisions(created_at DESC);
