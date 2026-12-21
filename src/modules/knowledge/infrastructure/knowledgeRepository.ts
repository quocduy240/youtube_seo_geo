import type { D1Database } from '@cloudflare/workers-types';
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
  SvgTemplateId,
} from '../../../core/geoTypes';
import { sanitizeYmylText, slugifyVietnamese } from '../domain/ymylGuard';
import {
  mapAtomRow,
  mapBriefRow,
  mapEntityRow,
  mapLinkRow,
  type ContentEntityLinkRow,
  type EntityRow,
  type KnowledgeAtomRow,
  type SatelliteBriefRow,
} from './knowledgeRowMappers';

const ATOM_SELECT_COLUMNS =
  'id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, reviewed_at, reviewer_email, created_at, updated_at, source_type, source_id';

/**
 * Pure parameterized Cloudflare D1 repository for Knowledge Graph entities,
 * atomic knowledge units, entity-atom links, and satellite briefs.
 * Strictly zero `--` SQL comments and zero `WITH` CTEs.
 */
export class KnowledgeRepository {
  constructor(private readonly db: D1Database) {}

  async upsertEntity(input: {
    id?: string;
    slug?: string;
    canonicalName: string;
    entityType: EntityType;
    aliases?: string[];
    summary: string;
    attributes?: Record<string, unknown>;
  }): Promise<EntityRecord> {
    const now = new Date().toISOString();
    const slug = slugifyVietnamese(input.slug || input.canonicalName);
    const id = input.id?.trim() || `ent_${slug}`;
    const aliases = (input.aliases ?? []).map((item) => item.trim()).filter(Boolean);
    const summary = sanitizeYmylText(input.summary);
    const attributes = input.attributes ?? {};

    await this.db
      .prepare(
        'INSERT INTO entities (id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET canonical_name = excluded.canonical_name, entity_type = excluded.entity_type, aliases_json = excluded.aliases_json, summary = excluded.summary, attributes_json = excluded.attributes_json, updated_at = excluded.updated_at',
      )
      .bind(
        id,
        slug,
        input.canonicalName.trim(),
        input.entityType,
        JSON.stringify(aliases),
        summary,
        JSON.stringify(attributes),
        now,
        now,
      )
      .run();

    const stored = await this.findEntityBySlug(slug);
    return (
      stored ?? {
        id,
        slug,
        canonicalName: input.canonicalName.trim(),
        entityType: input.entityType,
        aliases,
        summary,
        attributes,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  async findEntityBySlug(slug: string): Promise<EntityRecord | null> {
    const row = await this.db
      .prepare(
        'SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities WHERE slug = ? LIMIT 1',
      )
      .bind(slug)
      .first<EntityRow>();
    return row ? mapEntityRow(row) : null;
  }

  async listEntities(options?: {
    entityType?: EntityType;
    limit?: number;
  }): Promise<EntityRecord[]> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    if (options?.entityType) {
      const result = await this.db
        .prepare(
          'SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities WHERE entity_type = ? ORDER BY updated_at DESC LIMIT ?',
        )
        .bind(options.entityType, limit)
        .all<EntityRow>();
      return (result.results ?? []).map(mapEntityRow);
    }

    const result = await this.db
      .prepare(
        'SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities ORDER BY updated_at DESC LIMIT ?',
      )
      .bind(limit)
      .all<EntityRow>();
    return (result.results ?? []).map(mapEntityRow);
  }

  async upsertKnowledgeAtom(input: {
    id?: string;
    videoId: string;
    sourceType?: 'video' | 'research';
    sourceId?: string | null;
    slug?: string;
    title: string;
    intentCluster: IntentCluster;
    awarenessStage: AwarenessStage;
    blufAnswer: string;
    actionableSteps?: string[];
    evidenceQuote?: string;
    startSec?: number;
    endSec?: number;
    speaker?: string;
    ymylDisclaimerRequired?: boolean;
    svgTemplate?: SvgTemplateId | null;
    svgData?: Record<string, unknown> | null;
    status?: AtomStatus;
  }): Promise<KnowledgeAtom> {
    const now = new Date().toISOString();
    const cleanTitle = sanitizeYmylText(input.title);
    const slug = slugifyVietnamese(input.slug || `${input.videoId}-${cleanTitle}`, 84);
    const id = input.id?.trim() || `atom_${slug}`;
    const blufAnswer = sanitizeYmylText(input.blufAnswer);
    const actionableSteps = (input.actionableSteps ?? [])
      .map((step) => sanitizeYmylText(step))
      .filter(Boolean);
    const evidenceQuote = sanitizeYmylText(input.evidenceQuote ?? '');
    const startSec = Math.max(0, Math.floor(input.startSec ?? 0));
    const endSec = Math.max(startSec, Math.floor(input.endSec ?? startSec));
    const speaker = (input.speaker ?? 'Chuyên gia').trim() || 'Chuyên gia';
    const ymylFlag = input.ymylDisclaimerRequired === false ? 0 : 1;
    const status: AtomStatus = input.status ?? 'draft';

    await this.db
      .prepare(
        "INSERT INTO knowledge_atoms (id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, created_at, updated_at, source_type, source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET title = excluded.title, intent_cluster = excluded.intent_cluster, awareness_stage = excluded.awareness_stage, bluf_answer = excluded.bluf_answer, actionable_steps_json = excluded.actionable_steps_json, evidence_quote = excluded.evidence_quote, start_sec = excluded.start_sec, end_sec = excluded.end_sec, speaker = excluded.speaker, ymyl_disclaimer_required = excluded.ymyl_disclaimer_required, svg_template = excluded.svg_template, svg_data_json = excluded.svg_data_json, status = CASE WHEN knowledge_atoms.title != excluded.title OR knowledge_atoms.bluf_answer != excluded.bluf_answer OR knowledge_atoms.actionable_steps_json != excluded.actionable_steps_json OR knowledge_atoms.evidence_quote != excluded.evidence_quote THEN 'draft' ELSE knowledge_atoms.status END, reviewed_at = CASE WHEN knowledge_atoms.title != excluded.title OR knowledge_atoms.bluf_answer != excluded.bluf_answer OR knowledge_atoms.actionable_steps_json != excluded.actionable_steps_json OR knowledge_atoms.evidence_quote != excluded.evidence_quote THEN NULL ELSE knowledge_atoms.reviewed_at END, reviewer_email = CASE WHEN knowledge_atoms.title != excluded.title OR knowledge_atoms.bluf_answer != excluded.bluf_answer OR knowledge_atoms.actionable_steps_json != excluded.actionable_steps_json OR knowledge_atoms.evidence_quote != excluded.evidence_quote THEN NULL ELSE knowledge_atoms.reviewer_email END, updated_at = excluded.updated_at",
      )
      .bind(
        id, input.videoId, slug, cleanTitle, input.intentCluster, input.awarenessStage,
        blufAnswer, JSON.stringify(actionableSteps), evidenceQuote, startSec, endSec, speaker,
        ymylFlag, input.svgTemplate ?? null, input.svgData ? JSON.stringify(input.svgData) : null,
        status, now, now, input.sourceType ?? 'video', input.sourceId ?? null,
      )
      .run();

    const stored = await this.findAtomBySlug(slug);
    return (
      stored ?? {
        id,
        videoId: input.videoId,
        sourceType: input.sourceType ?? 'video',
        sourceId: input.sourceId ?? null,
        slug,
        title: cleanTitle,
        intentCluster: input.intentCluster,
        awarenessStage: input.awarenessStage,
        blufAnswer,
        actionableSteps,
        evidenceQuote,
        startSec,
        endSec,
        speaker,
        ymylDisclaimerRequired: ymylFlag === 1,
        svgTemplate: input.svgTemplate ?? null,
        svgData: input.svgData ?? null,
        status,
        reviewedAt: null,
        reviewerEmail: null,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  async findAtomBySlug(slug: string): Promise<KnowledgeAtom | null> {
    const row = await this.db
      .prepare(`SELECT ${ATOM_SELECT_COLUMNS} FROM knowledge_atoms WHERE slug = ? LIMIT 1`)
      .bind(slug)
      .first<KnowledgeAtomRow>();
    return row ? mapAtomRow(row) : null;
  }

  async listAtoms(options?: {
    videoId?: string;
    intentCluster?: IntentCluster;
    status?: AtomStatus | 'all';
    limit?: number;
  }): Promise<KnowledgeAtom[]> {
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.videoId) {
      clauses.push('video_id = ?');
      params.push(options.videoId);
    }
    if (options?.intentCluster) {
      clauses.push('intent_cluster = ?');
      params.push(options.intentCluster);
    }
    if (options?.status && options.status !== 'all') {
      clauses.push('status = ?');
      params.push(options.status);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')} ` : '';
    const orderSql = options?.videoId ? 'ORDER BY start_sec ASC, updated_at DESC' : 'ORDER BY updated_at DESC';
    const sql = `SELECT ${ATOM_SELECT_COLUMNS} FROM knowledge_atoms ${whereSql}${orderSql} LIMIT ?`;
    params.push(limit);

    const result = await this.db
      .prepare(sql)
      .bind(...params)
      .all<KnowledgeAtomRow>();
    return (result.results ?? []).map(mapAtomRow);
  }

  async linkAtomEntity(input: {
    atomId: string;
    entityId: string;
    relationType: RelationType;
    confidence?: number;
  }): Promise<ContentEntityLink> {
    const now = new Date().toISOString();
    const id = `lnk_${input.atomId}_${input.entityId}_${input.relationType}`.slice(0, 96);
    const confidence = Math.min(Math.max(input.confidence ?? 0.9, 0), 1);

    await this.db
      .prepare(
        'INSERT INTO content_entity_links (id, atom_id, entity_id, relation_type, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(atom_id, entity_id, relation_type) DO UPDATE SET confidence = excluded.confidence',
      )
      .bind(id, input.atomId, input.entityId, input.relationType, confidence, now)
      .run();

    return {
      id,
      atomId: input.atomId,
      entityId: input.entityId,
      relationType: input.relationType,
      confidence,
      createdAt: now,
    };
  }

  async linkAtomEntitiesBatch(
    items: Array<{
      atomId: string;
      entityId: string;
      relationType: RelationType;
      confidence?: number;
    }>,
  ): Promise<void> {
    if (items.length === 0) {
      return;
    }
    const now = new Date().toISOString();
    const statements = items.map((input) => {
      const id = `lnk_${input.atomId}_${input.entityId}_${input.relationType}`.slice(0, 96);
      const confidence = Math.min(Math.max(input.confidence ?? 0.9, 0), 1);
      return this.db
        .prepare(
          'INSERT INTO content_entity_links (id, atom_id, entity_id, relation_type, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(atom_id, entity_id, relation_type) DO UPDATE SET confidence = excluded.confidence',
        )
        .bind(id, input.atomId, input.entityId, input.relationType, confidence, now);
    });
    await this.db.batch(statements);
  }

  async listLinks(limit = 200): Promise<ContentEntityLink[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const result = await this.db
      .prepare(
        'SELECT id, atom_id, entity_id, relation_type, confidence, created_at FROM content_entity_links ORDER BY created_at DESC LIMIT ?',
      )
      .bind(safeLimit)
      .all<ContentEntityLinkRow>();
    return (result.results ?? []).map(mapLinkRow);
  }

  async upsertSatelliteBrief(input: {
    id?: string;
    slug?: string;
    title: string;
    targetKeyword: string;
    intentCluster: IntentCluster;
    blufSummary: string;
    atomIds: string[];
    entityIds: string[];
    svgTemplate?: SvgTemplateId | null;
    markdownContent: string;
    schemaJsonLd: Record<string, unknown>;
    status?: 'draft' | 'ready' | 'published';
  }): Promise<SatelliteBriefRecord> {
    const now = new Date().toISOString();
    const title = sanitizeYmylText(input.title);
    const slug = slugifyVietnamese(input.slug || input.targetKeyword || title, 80);
    const id = input.id?.trim() || `brief_${slug}`;
    const blufSummary = sanitizeYmylText(input.blufSummary);
    const status = input.status ?? 'ready';

    await this.db
      .prepare(
        'INSERT INTO satellite_briefs (id, slug, title, target_keyword, intent_cluster, bluf_summary, atom_ids_json, entity_ids_json, svg_template, markdown_content, schema_jsonld, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO UPDATE SET title = excluded.title, target_keyword = excluded.target_keyword, intent_cluster = excluded.intent_cluster, bluf_summary = excluded.bluf_summary, atom_ids_json = excluded.atom_ids_json, entity_ids_json = excluded.entity_ids_json, svg_template = excluded.svg_template, markdown_content = excluded.markdown_content, schema_jsonld = excluded.schema_jsonld, status = excluded.status, updated_at = excluded.updated_at',
      )
      .bind(
        id,
        slug,
        title,
        input.targetKeyword.trim(),
        input.intentCluster,
        blufSummary,
        JSON.stringify(input.atomIds),
        JSON.stringify(input.entityIds),
        input.svgTemplate ?? null,
        input.markdownContent,
        JSON.stringify(input.schemaJsonLd),
        status,
        now,
        now,
      )
      .run();

    return {
      id,
      slug,
      title,
      targetKeyword: input.targetKeyword.trim(),
      intentCluster: input.intentCluster,
      blufSummary,
      atomIds: input.atomIds,
      entityIds: input.entityIds,
      svgTemplate: input.svgTemplate ?? null,
      markdownContent: input.markdownContent,
      schemaJsonLd: input.schemaJsonLd,
      status,
      createdAt: now,
      updatedAt: now,
    };
  }

  async setSatelliteBriefStatus(slug: string, status: 'draft' | 'ready'): Promise<void> {
    await this.db
      .prepare('UPDATE satellite_briefs SET status = ?, updated_at = ? WHERE slug = ?')
      .bind(status, new Date().toISOString(), slug)
      .run();
  }

  /** `publicOnly` loại bản nháp; dùng cho mọi bề mặt công khai. */
  async listSatelliteBriefs(limit = 50, options?: { publicOnly?: boolean }): Promise<SatelliteBriefRecord[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const result = await this.db
      .prepare(
        'SELECT id, slug, title, target_keyword, intent_cluster, bluf_summary, atom_ids_json, entity_ids_json, svg_template, markdown_content, schema_jsonld, status, created_at, updated_at FROM satellite_briefs WHERE status != ? ORDER BY updated_at DESC LIMIT ?',
      )
      .bind(options?.publicOnly ? 'draft' : '', safeLimit)
      .all<SatelliteBriefRow>();
    return (result.results ?? []).map(mapBriefRow);
  }
}
