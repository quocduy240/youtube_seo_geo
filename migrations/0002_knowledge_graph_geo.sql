CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    canonical_name TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL,
    attributes_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(entity_type);
CREATE INDEX IF NOT EXISTS idx_entities_slug ON entities(slug);

CREATE TABLE IF NOT EXISTS knowledge_atoms (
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
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_atoms_video ON knowledge_atoms(video_id);
CREATE INDEX IF NOT EXISTS idx_atoms_intent ON knowledge_atoms(intent_cluster);
CREATE INDEX IF NOT EXISTS idx_atoms_stage ON knowledge_atoms(awareness_stage);

CREATE TABLE IF NOT EXISTS content_entity_links (
    id TEXT PRIMARY KEY,
    atom_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    relation_type TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.9,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(atom_id, entity_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_links_atom ON content_entity_links(atom_id);
CREATE INDEX IF NOT EXISTS idx_links_entity ON content_entity_links(entity_id);

CREATE TABLE IF NOT EXISTS satellite_briefs (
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
);

CREATE INDEX IF NOT EXISTS idx_briefs_slug ON satellite_briefs(slug);
CREATE INDEX IF NOT EXISTS idx_briefs_status ON satellite_briefs(status);
