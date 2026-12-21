import type { D1Database } from '@cloudflare/workers-types';
import { NotFoundError, ValidationError } from '../../../core/errors';
import type {
  AtomStatus,
  ContentGapRow,
  GeoCoverageReport,
  KnowledgeAtom,
} from '../../../core/geoTypes';
import {
  mapAtomRow,
  mapEntityRow,
  type EntityRow,
  type KnowledgeAtomRow,
} from './knowledgeRowMappers';

type FunnelStage = 'unaware' | 'problem_aware' | 'solution_aware' | 'product_aware';

const FUNNEL_STAGES: readonly FunnelStage[] = [
  'unaware',
  'problem_aware',
  'solution_aware',
  'product_aware',
];

function mapAwarenessToFunnelStage(raw: string): FunnelStage {
  switch (raw) {
    case 'unaware':
    case 'awareness':
      return 'unaware';
    case 'problem_aware':
    case 'education':
      return 'problem_aware';
    case 'solution_aware':
    case 'consideration':
      return 'solution_aware';
    case 'product_aware':
    case 'action':
      return 'product_aware';
    default:
      return 'problem_aware';
  }
}

/**
 * Pure D1 repository for Phase 3–7 Master Knowledge Compiler operations:
 * - Atom YMYL status transitions (`draft` -> `approved` -> `archived`)
 * - Entity deduplication / merge via `db.batch()`
 * - Manual transcript & self-healing `needs_enrich` video queries
 * - Content Gap Heatmap (`SELECT ... GROUP BY`, zero CTEs)
 * - Satellite Targets CRUD & GEO Coverage Score
 */
export class KnowledgeCompilerRepository {
  constructor(private readonly db: D1Database) {}

  async findAtomById(atomId: string): Promise<KnowledgeAtom | null> {
    const row = await this.db
      .prepare(
        'SELECT id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, reviewed_at, reviewer_email, created_at, updated_at, source_type, source_id FROM knowledge_atoms WHERE id = ? LIMIT 1',
      )
      .bind(atomId)
      .first<KnowledgeAtomRow>();
    return row ? mapAtomRow(row) : null;
  }

  async updateAtomStatus(
    atomId: string,
    status: AtomStatus,
    reviewerEmail: string,
  ): Promise<KnowledgeAtom> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE knowledge_atoms SET status = ?, reviewed_at = ?, reviewer_email = ?, updated_at = ? WHERE id = ?',
      )
      .bind(status, now, reviewerEmail, now, atomId)
      .run();

    const updated = await this.db
      .prepare(
        'SELECT id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, reviewed_at, reviewer_email, created_at, updated_at, source_type, source_id FROM knowledge_atoms WHERE id = ? LIMIT 1',
      )
      .bind(atomId)
      .first<KnowledgeAtomRow>();

    if (!updated) {
      throw new NotFoundError(`Không tìm thấy Knowledge Atom (${atomId})`);
    }
    return mapAtomRow(updated);
  }

  async mergeEntities(
    sourceEntityId: string,
    targetEntityId: string,
  ): Promise<{ mergedIntoId: string; movedLinks: number; updatedBriefs: number }> {
    const src = sourceEntityId.trim();
    const tgt = targetEntityId.trim();
    if (!src || !tgt || src === tgt) {
      throw new ValidationError('sourceEntityId và targetEntityId phải khác nhau và không rỗng.');
    }

    const [sourceRow, targetRow] = await Promise.all([
      this.db
        .prepare('SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities WHERE id = ? LIMIT 1')
        .bind(src)
        .first<EntityRow>(),
      this.db
        .prepare('SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities WHERE id = ? LIMIT 1')
        .bind(tgt)
        .first<EntityRow>(),
    ]);

    if (!sourceRow) {
      throw new NotFoundError(`Không tìm thấy thực thể nguồn (${src})`);
    }
    if (!targetRow) {
      throw new NotFoundError(`Không tìm thấy thực thể đích (${tgt})`);
    }

    const sourceEntity = mapEntityRow(sourceRow);
    const targetEntity = mapEntityRow(targetRow);
    const mergedAliases = Array.from(
      new Set([
        ...targetEntity.aliases,
        sourceEntity.canonicalName,
        ...sourceEntity.aliases,
      ]),
    ).filter((alias) => alias !== targetEntity.canonicalName);

    const linksResult = await this.db
      .prepare(
        'SELECT id, atom_id, entity_id, relation_type, confidence, created_at FROM content_entity_links WHERE entity_id = ?',
      )
      .bind(src)
      .all<{
        id: string;
        atom_id: string;
        entity_id: string;
        relation_type: string;
        confidence: number;
        created_at: string;
      }>();
    const sourceLinks = linksResult.results ?? [];

    const briefsResult = await this.db
      .prepare('SELECT id, entity_ids_json FROM satellite_briefs')
      .all<{ id: string; entity_ids_json: string }>();
    const briefsToUpdate: Array<{ id: string; entityIdsJson: string }> = [];
    for (const brief of briefsResult.results ?? []) {
      let ids: string[] = [];
      try {
        ids = JSON.parse(brief.entity_ids_json) as string[];
      } catch {
        ids = [];
      }
      if (ids.includes(src)) {
        const nextIds = Array.from(new Set(ids.map((item) => (item === src ? tgt : item))));
        briefsToUpdate.push({ id: brief.id, entityIdsJson: JSON.stringify(nextIds) });
      }
    }

    const now = new Date().toISOString();
    const statements = [
      ...sourceLinks.map((lnk) =>
        this.db
          .prepare(
            'INSERT OR IGNORE INTO content_entity_links (id, atom_id, entity_id, relation_type, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(
            `lnk_${lnk.atom_id}_${tgt}_${lnk.relation_type}`.slice(0, 96),
            lnk.atom_id,
            tgt,
            lnk.relation_type,
            lnk.confidence,
            lnk.created_at,
          ),
      ),
      this.db.prepare('DELETE FROM content_entity_links WHERE entity_id = ?').bind(src),
      ...briefsToUpdate.map((brief) =>
        this.db
          .prepare('UPDATE satellite_briefs SET entity_ids_json = ?, updated_at = ? WHERE id = ?')
          .bind(brief.entityIdsJson, now, brief.id),
      ),
      this.db
        .prepare('UPDATE entities SET aliases_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(mergedAliases), now, tgt),
      this.db.prepare('DELETE FROM entities WHERE id = ?').bind(src),
    ];

    await this.db.batch(statements);

    return {
      mergedIntoId: tgt,
      movedLinks: sourceLinks.length,
      updatedBriefs: briefsToUpdate.length,
    };
  }

  async updateVideoTranscript(
    videoId: string,
    r2TranscriptKey: string,
    source: 'manual' | 'auto' = 'manual',
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare(
        'UPDATE videos SET r2_transcript_key = ?, transcript_source = ?, needs_enrich = 1, updated_at = ? WHERE id = ?',
      )
      .bind(r2TranscriptKey, source, now, videoId)
      .run();
  }

  async listVideosNeedingEnrich(limit = 5): Promise<Array<{ id: string; title: string; r2TranscriptKey: string | null; speaker: string | null }>> {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const result = await this.db
      .prepare(
        'SELECT id, title, r2_transcript_key, speaker FROM videos WHERE needs_enrich = 1 ORDER BY updated_at ASC LIMIT ?',
      )
      .bind(safeLimit)
      .all<{ id: string; title: string; r2_transcript_key: string | null; speaker: string | null }>();
    return (result.results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      r2TranscriptKey: row.r2_transcript_key ?? null,
      speaker: row.speaker ?? null,
    }));
  }

  async markVideoEnriched(videoId: string): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .prepare('UPDATE videos SET needs_enrich = 0, updated_at = ? WHERE id = ?')
      .bind(now, videoId)
      .run();
  }

  async getContentGapMatrix(): Promise<ContentGapRow[]> {
    const [entitiesRes, countsRes] = await Promise.all([
      this.db
        .prepare(
          'SELECT id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at FROM entities ORDER BY canonical_name ASC LIMIT 200',
        )
        .all<EntityRow>(),
      this.db
        .prepare(
          'SELECT l.entity_id AS entity_id, a.awareness_stage AS awareness_stage, COUNT(DISTINCT a.id) AS total FROM content_entity_links l INNER JOIN knowledge_atoms a ON a.id = l.atom_id GROUP BY l.entity_id, a.awareness_stage',
        )
        .all<{ entity_id: string; awareness_stage: string; total: number }>(),
    ]);

    const entities = (entitiesRes.results ?? []).map(mapEntityRow);
    const matrixMap = new Map<string, Record<FunnelStage, number>>();

    for (const row of countsRes.results ?? []) {
      const stage = mapAwarenessToFunnelStage(row.awareness_stage);
      const current = matrixMap.get(row.entity_id) ?? {
        unaware: 0,
        problem_aware: 0,
        solution_aware: 0,
        product_aware: 0,
      };
      current[stage] += Number(row.total ?? 0);
      matrixMap.set(row.entity_id, current);
    }

    return entities.map((entity) => {
      const counts = matrixMap.get(entity.id) ?? {
        unaware: 0,
        problem_aware: 0,
        solution_aware: 0,
        product_aware: 0,
      };
      const totalAtoms =
        counts.unaware + counts.problem_aware + counts.solution_aware + counts.product_aware;
      const missingStages = FUNNEL_STAGES.filter((stage) => counts[stage] === 0);

      return {
        entityId: entity.id,
        entitySlug: entity.slug,
        canonicalName: entity.canonicalName,
        entityType: entity.entityType,
        counts,
        totalAtoms,
        missingStages,
      };
    });
  }

  async getGeoCoverageReport(): Promise<GeoCoverageReport> {
    const [videosRes, atomsRes, linksRes] = await Promise.all([
      this.db
        .prepare('SELECT id, r2_transcript_key, needs_enrich FROM videos LIMIT 1000')
        .all<{ id: string; r2_transcript_key: string | null; needs_enrich?: number | null }>(),
      this.db
        .prepare('SELECT id, video_id, status, svg_template FROM knowledge_atoms LIMIT 2000')
        .all<{ id: string; video_id: string; status?: string | null; svg_template: string | null }>(),
      this.db
        .prepare('SELECT atom_id, entity_id FROM content_entity_links LIMIT 5000')
        .all<{ atom_id: string; entity_id: string }>(),
    ]);

    const videos = videosRes.results ?? [];
    const atoms = atomsRes.results ?? [];
    const linkedAtomIds = new Set((linksRes.results ?? []).map((row) => row.atom_id));

    const atomsByVideo = new Map<string, typeof atoms>();
    for (const atom of atoms) {
      const list = atomsByVideo.get(atom.video_id) ?? [];
      list.push(atom);
      atomsByVideo.set(atom.video_id, list);
    }

    let withTranscript = 0;
    let withApprovedAtom = 0;
    let withEntityLink = 0;
    let withSvgTemplate = 0;
    let fullyCoveredVideos = 0;
    let pendingEnrichCount = 0;

    for (const video of videos) {
      if (Number(video.needs_enrich ?? 0) === 1) {
        pendingEnrichCount += 1;
      }
      const hasTranscript = Boolean(video.r2_transcript_key && video.r2_transcript_key.trim());
      const vAtoms = atomsByVideo.get(video.id) ?? [];
      const hasApproved = vAtoms.some((a) => (a.status ?? 'draft') === 'approved');
      const hasEntity = vAtoms.some((a) => linkedAtomIds.has(a.id));
      const hasSvg = vAtoms.some((a) => Boolean(a.svg_template && a.svg_template.trim()));

      if (hasTranscript) withTranscript += 1;
      if (hasApproved) withApprovedAtom += 1;
      if (hasEntity) withEntityLink += 1;
      if (hasSvg) withSvgTemplate += 1;
      if (hasTranscript && hasApproved && hasEntity && hasSvg) {
        fullyCoveredVideos += 1;
      }
    }

    const totalVideos = videos.length;
    const coveragePercent =
      totalVideos === 0 ? 0 : Math.round((fullyCoveredVideos / totalVideos) * 100);

    return {
      totalVideos,
      withTranscript,
      withApprovedAtom,
      withEntityLink,
      withSvgTemplate,
      fullyCoveredVideos,
      coveragePercent,
      pendingEnrichCount,
      generatedAt: new Date().toISOString(),
    };
  }
}
