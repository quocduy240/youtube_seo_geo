import type {
  KnowledgeExportArtifact,
  KnowledgeExportInput,
  KnowledgeExportStrategy,
} from './exportStrategy';

function sqlString(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Exports Entities, Knowledge Atoms, Entity Links, and Satellite Briefs as pure
 * Cloudflare D1 `INSERT OR REPLACE` SQL statements.
 * Strictly ZERO `--` comments and ZERO `WITH` CTE clauses.
 */
export class SqlD1KnowledgeStrategy implements KnowledgeExportStrategy {
  readonly format = 'sql_d1' as const;
  readonly label = 'Cloudflare D1 SQL (Satellite Sync)';
  readonly description =
    'Sinh câu lệnh INSERT OR REPLACE SQL thuần D1 (không --, không WITH) để nạp thẳng vào database vệ tinh.';

  export(input: KnowledgeExportInput): KnowledgeExportArtifact {
    const statements: string[] = [];

    for (const entity of input.entities) {
      statements.push(
        `INSERT OR REPLACE INTO entities (id, slug, canonical_name, entity_type, aliases_json, summary, attributes_json, created_at, updated_at) VALUES (${sqlString(entity.id)}, ${sqlString(entity.slug)}, ${sqlString(entity.canonicalName)}, ${sqlString(entity.entityType)}, ${sqlString(JSON.stringify(entity.aliases))}, ${sqlString(entity.summary)}, ${sqlString(JSON.stringify(entity.attributes))}, ${sqlString(entity.createdAt)}, ${sqlString(entity.updatedAt)});`,
      );
    }

    for (const atom of input.atoms) {
      statements.push(
        `INSERT OR REPLACE INTO knowledge_atoms (id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, created_at, updated_at, source_type, source_id) VALUES (${sqlString(atom.id)}, ${sqlString(atom.videoId)}, ${sqlString(atom.slug)}, ${sqlString(atom.title)}, ${sqlString(atom.intentCluster)}, ${sqlString(atom.awarenessStage)}, ${sqlString(atom.blufAnswer)}, ${sqlString(JSON.stringify(atom.actionableSteps))}, ${sqlString(atom.evidenceQuote)}, ${Math.floor(atom.startSec)}, ${Math.floor(atom.endSec)}, ${sqlString(atom.speaker)}, ${atom.ymylDisclaimerRequired ? 1 : 0}, ${sqlString(atom.svgTemplate)}, ${atom.svgData ? sqlString(JSON.stringify(atom.svgData)) : 'NULL'}, ${sqlString(atom.status ?? 'draft')}, ${sqlString(atom.createdAt)}, ${sqlString(atom.updatedAt)}, ${sqlString(atom.sourceType ?? 'video')}, ${sqlString(atom.sourceId ?? null)});`,
      );
    }

    for (const link of input.links) {
      statements.push(
        `INSERT OR REPLACE INTO content_entity_links (id, atom_id, entity_id, relation_type, confidence, created_at) VALUES (${sqlString(link.id)}, ${sqlString(link.atomId)}, ${sqlString(link.entityId)}, ${sqlString(link.relationType)}, ${Number(link.confidence.toFixed(3))}, ${sqlString(link.createdAt)});`,
      );
    }

    for (const brief of input.briefs) {
      statements.push(
        `INSERT OR REPLACE INTO satellite_briefs (id, slug, title, target_keyword, intent_cluster, bluf_summary, atom_ids_json, entity_ids_json, svg_template, markdown_content, schema_jsonld, status, created_at, updated_at) VALUES (${sqlString(brief.id)}, ${sqlString(brief.slug)}, ${sqlString(brief.title)}, ${sqlString(brief.targetKeyword)}, ${sqlString(brief.intentCluster)}, ${sqlString(brief.blufSummary)}, ${sqlString(JSON.stringify(brief.atomIds))}, ${sqlString(JSON.stringify(brief.entityIds))}, ${sqlString(brief.svgTemplate)}, ${sqlString(brief.markdownContent)}, ${sqlString(JSON.stringify(brief.schemaJsonLd))}, ${sqlString(brief.status)}, ${sqlString(brief.createdAt)}, ${sqlString(brief.updatedAt)});`,
      );
    }

    const totalRecords =
      input.entities.length + input.atoms.length + input.links.length + input.briefs.length;

    return {
      format: this.format,
      filename: `knowledge-graph-d1-${new Date().toISOString().slice(0, 10)}.sql`,
      contentType: 'application/sql; charset=utf-8',
      content: statements.join('\n'),
      recordCount: totalRecords,
      generatedAt: new Date().toISOString(),
    };
  }
}
