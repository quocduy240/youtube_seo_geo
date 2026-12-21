import type {
  KnowledgeExportArtifact,
  KnowledgeExportInput,
  KnowledgeExportStrategy,
} from './exportStrategy';

interface KvBulkEntry {
  key: string;
  value: string;
}

/**
 * Exports versioned (`v2:`) Knowledge Graph entries formatted for `wrangler kv bulk put`.
 */
export class KvBulkKnowledgeStrategy implements KnowledgeExportStrategy {
  readonly format = 'kv_bulk' as const;
  readonly label = 'Cloudflare KV Bulk JSON (v2)';
  readonly description =
    'Xuất mảng [{ key, value }] tương thích trực tiếp với wrangler kv bulk put cho edge cache vệ tinh.';

  export(input: KnowledgeExportInput): KnowledgeExportArtifact {
    const entries: KvBulkEntry[] = [];

    entries.push({
      key: 'v2:knowledge:index',
      value: JSON.stringify({
        siteUrl: input.siteUrl,
        entityCount: input.entities.length,
        atomCount: input.atoms.length,
        briefCount: input.briefs.length,
        generatedAt: new Date().toISOString(),
      }),
    });

    for (const entity of input.entities) {
      entries.push({
        key: `v2:entity:${entity.slug}`,
        value: JSON.stringify(entity),
      });
    }

    for (const atom of input.atoms) {
      entries.push({
        key: `v2:atom:${atom.slug}`,
        value: JSON.stringify(atom),
      });
    }

    for (const brief of input.briefs) {
      entries.push({
        key: `v2:brief:${brief.slug}`,
        value: JSON.stringify(brief),
      });
    }

    return {
      format: this.format,
      filename: `knowledge-graph-kv-bulk-${new Date().toISOString().slice(0, 10)}.json`,
      contentType: 'application/json; charset=utf-8',
      content: JSON.stringify(entries, null, 2),
      recordCount: entries.length,
      generatedAt: new Date().toISOString(),
    };
  }
}
