CREATE TABLE IF NOT EXISTS research_documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    filename TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    content_hash TEXT UNIQUE NOT NULL,
    char_count INTEGER NOT NULL DEFAULT 0,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    next_chunk INTEGER NOT NULL DEFAULT 0,
    atom_count INTEGER NOT NULL DEFAULT 0,
    unverified_quotes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'extracting', 'partial', 'extracted', 'failed')),
    last_error TEXT,
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_research_documents_created ON research_documents(created_at DESC);

ALTER TABLE knowledge_atoms ADD COLUMN source_type TEXT NOT NULL DEFAULT 'video';

ALTER TABLE knowledge_atoms ADD COLUMN source_id TEXT;

CREATE INDEX IF NOT EXISTS idx_atoms_source ON knowledge_atoms(source_type, source_id);
