ALTER TABLE knowledge_atoms ADD COLUMN status TEXT DEFAULT 'draft';
ALTER TABLE knowledge_atoms ADD COLUMN reviewed_at TEXT;
ALTER TABLE knowledge_atoms ADD COLUMN reviewer_email TEXT;

ALTER TABLE videos ADD COLUMN transcript_source TEXT DEFAULT 'auto';
ALTER TABLE videos ADD COLUMN needs_enrich INTEGER DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_atoms_status ON knowledge_atoms(status);
CREATE INDEX IF NOT EXISTS idx_videos_needs_enrich ON videos(needs_enrich);

CREATE TABLE IF NOT EXISTS satellite_targets (
    id TEXT PRIMARY KEY,
    site_name TEXT NOT NULL,
    domain TEXT UNIQUE NOT NULL,
    tone_profile TEXT DEFAULT 'giao-duc-am-ap',
    default_cta TEXT,
    webhook_url TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_targets_active ON satellite_targets(active);
