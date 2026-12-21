import type {
  AtomStatus,
  AwarenessStage,
  ContentEntityLink,
  EntityRecord,
  EntityType,
  IntentCluster,
  KnowledgeAtom,
  RelationType,
  SatelliteBriefRecord,
  SatelliteTargetRecord,
  SvgTemplateId,
} from '../../../core/geoTypes';

export interface EntityRow {
  id: string;
  slug: string;
  canonical_name: string;
  entity_type: string;
  aliases_json: string;
  summary: string;
  attributes_json: string;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeAtomRow {
  id: string;
  video_id: string;
  source_type?: string | null;
  source_id?: string | null;
  slug: string;
  title: string;
  intent_cluster: string;
  awareness_stage: string;
  bluf_answer: string;
  actionable_steps_json: string;
  evidence_quote: string;
  start_sec: number;
  end_sec: number;
  speaker: string;
  ymyl_disclaimer_required: number;
  svg_template: string | null;
  svg_data_json: string | null;
  status?: string | null;
  reviewed_at?: string | null;
  reviewer_email?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentEntityLinkRow {
  id: string;
  atom_id: string;
  entity_id: string;
  relation_type: string;
  confidence: number;
  created_at: string;
}

export interface SatelliteBriefRow {
  id: string;
  slug: string;
  title: string;
  target_keyword: string;
  intent_cluster: string;
  bluf_summary: string;
  atom_ids_json: string;
  entity_ids_json: string;
  svg_template: string | null;
  markdown_content: string;
  schema_jsonld: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface SatelliteTargetRow {
  id: string;
  site_name: string;
  domain: string;
  tone_profile: string;
  default_cta: string | null;
  webhook_url: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) {
    return fallback;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapEntityRow(row: EntityRow): EntityRecord {
  return {
    id: row.id,
    slug: row.slug,
    canonicalName: row.canonical_name,
    entityType: (row.entity_type as EntityType) || 'concept',
    aliases: safeParseJson<string[]>(row.aliases_json, []),
    summary: row.summary,
    attributes: safeParseJson<Record<string, unknown>>(row.attributes_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapAtomRow(row: KnowledgeAtomRow): KnowledgeAtom {
  const rawStatus = row.status ?? 'draft';
  const status: AtomStatus =
    rawStatus === 'approved' || rawStatus === 'archived' ? rawStatus : 'draft';

  return {
    id: row.id,
    videoId: row.video_id,
    sourceType: row.source_type === 'research' ? 'research' : 'video',
    sourceId: row.source_id ?? null,
    slug: row.slug,
    title: row.title,
    intentCluster: (row.intent_cluster as IntentCluster) || 'dinh_duong',
    awarenessStage: (row.awareness_stage as AwarenessStage) || 'education',
    blufAnswer: row.bluf_answer,
    actionableSteps: safeParseJson<string[]>(row.actionable_steps_json, []),
    evidenceQuote: row.evidence_quote ?? '',
    startSec: Number(row.start_sec ?? 0),
    endSec: Number(row.end_sec ?? 0),
    speaker: row.speaker ?? 'Chuyên gia',
    ymylDisclaimerRequired: Number(row.ymyl_disclaimer_required ?? 1) === 1,
    svgTemplate: (row.svg_template as SvgTemplateId | null) ?? null,
    svgData: safeParseJson<Record<string, unknown> | null>(row.svg_data_json, null),
    status,
    reviewedAt: row.reviewed_at ?? null,
    reviewerEmail: row.reviewer_email ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapLinkRow(row: ContentEntityLinkRow): ContentEntityLink {
  return {
    id: row.id,
    atomId: row.atom_id,
    entityId: row.entity_id,
    relationType: (row.relation_type as RelationType) || 'mentions',
    confidence: Number(row.confidence ?? 0.9),
    createdAt: row.created_at,
  };
}

export function mapBriefRow(row: SatelliteBriefRow): SatelliteBriefRecord {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    targetKeyword: row.target_keyword,
    intentCluster: (row.intent_cluster as IntentCluster) || 'dinh_duong',
    blufSummary: row.bluf_summary,
    atomIds: safeParseJson<string[]>(row.atom_ids_json, []),
    entityIds: safeParseJson<string[]>(row.entity_ids_json, []),
    svgTemplate: (row.svg_template as SvgTemplateId | null) ?? null,
    markdownContent: row.markdown_content,
    schemaJsonLd: safeParseJson<Record<string, unknown>>(row.schema_jsonld, {}),
    status: (row.status as SatelliteBriefRecord['status']) || 'ready',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapTargetRow(row: SatelliteTargetRow): SatelliteTargetRecord {
  return {
    id: row.id,
    siteName: row.site_name,
    domain: row.domain,
    toneProfile: row.tone_profile || 'giao-duc-am-ap',
    defaultCta: row.default_cta ?? null,
    webhookUrl: row.webhook_url ?? null,
    active: Number(row.active ?? 1) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
