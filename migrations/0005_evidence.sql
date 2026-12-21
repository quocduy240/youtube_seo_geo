ALTER TABLE knowledge_atoms ADD COLUMN risk_level TEXT DEFAULT 'normal';
ALTER TABLE knowledge_atoms ADD COLUMN content_hash TEXT;
ALTER TABLE knowledge_atoms ADD COLUMN transcript_version_id TEXT;

CREATE INDEX IF NOT EXISTS idx_atoms_risk_level ON knowledge_atoms(risk_level);

CREATE TABLE IF NOT EXISTS atom_evidence (
    id TEXT PRIMARY KEY,
    atom_id TEXT NOT NULL,
    segment_id TEXT NOT NULL,
    quote TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (atom_id) REFERENCES knowledge_atoms(id) ON DELETE CASCADE,
    FOREIGN KEY (segment_id) REFERENCES transcript_segments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_atom_evidence_atom ON atom_evidence(atom_id);
CREATE INDEX IF NOT EXISTS idx_atom_evidence_segment ON atom_evidence(segment_id);

CREATE TABLE IF NOT EXISTS rejected_claims (
    id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    claim_title TEXT NOT NULL,
    quote TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_rejected_claims_video ON rejected_claims(video_id, created_at DESC);
