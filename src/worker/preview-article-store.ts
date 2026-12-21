export interface StoredArticleRevisionRow {
  slug: string;
  revision: number;
  video_id: string;
  origin: string;
  payload_json: string;
  created_at: string;
}

export interface ArticlePreviewStore {
  first(sql: string, params: unknown[]): unknown | null | undefined;
  all(sql: string, params: unknown[]): unknown[] | undefined;
  run(sql: string, params: unknown[]): { success: boolean; meta: { changes: number } } | undefined;
}

export function createArticlePreviewStore(options: {
  assertTableExists: (tableName: string) => void;
}): ArticlePreviewStore {
  const { assertTableExists } = options;
  const rows: StoredArticleRevisionRow[] = [];

  const appendRevision = (params: unknown[]): number => {
    assertTableExists('article_revisions');
    const slug = String(params[0]);
    const videoId = String(params[1]);
    const origin = String(params[2]);
    const payloadJson = String(params[3]);
    let maxRevision = 0;
    for (const row of rows) {
      if (row.slug === slug && row.revision > maxRevision) {
        maxRevision = row.revision;
      }
    }
    const nextRevision = maxRevision + 1;
    rows.push({
      slug,
      revision: nextRevision,
      video_id: videoId,
      origin,
      payload_json: payloadJson,
      created_at: new Date().toISOString(),
    });
    return nextRevision;
  };

  return {
    first(sql, params) {
      if (sql.includes('INSERT INTO article_revisions')) {
        const revision = appendRevision(params);
        return { revision };
      }
      if (sql.includes('FROM article_revisions') && sql.includes('WHERE slug = ?')) {
        assertTableExists('article_revisions');
        const slug = String(params[0]);
        let latest: StoredArticleRevisionRow | null = null;
        for (const row of rows) {
          if (row.slug === slug && (!latest || row.revision > latest.revision)) {
            latest = row;
          }
        }
        if (!latest) return null;
        return {
          payload_json: latest.payload_json,
          revision: latest.revision,
          video_id: latest.video_id,
        };
      }
      return undefined;
    },

    all(sql, params) {
      if (sql.includes('FROM article_revisions')) {
        assertTableExists('article_revisions');
        const limit = Number(params[0] ?? 200);
        const latestBySlug = new Map<string, StoredArticleRevisionRow>();
        for (const row of rows) {
          const existing = latestBySlug.get(row.slug);
          if (!existing || row.revision > existing.revision) {
            latestBySlug.set(row.slug, row);
          }
        }
        return Array.from(latestBySlug.values())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, Math.max(1, limit))
          .map((row) => ({
            payload_json: row.payload_json,
            revision: row.revision,
            video_id: row.video_id,
          }));
      }
      return undefined;
    },

    run(sql, params) {
      if (sql.includes('INSERT INTO article_revisions')) {
        appendRevision(params);
        return { success: true, meta: { changes: 1 } };
      }
      return undefined;
    },
  };
}
