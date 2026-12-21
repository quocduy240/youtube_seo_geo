type Row = Record<string, unknown>;

/** Giả lập bảng `research_documents` cho bản xem trước cục bộ và test. */
export function createResearchPreviewStore(options: { assertTableExists: (table: string) => void }) {
  const documents = new Map<string, Row>();
  const matches = (sql: string): boolean =>
    /^(SELECT|INSERT|UPDATE)\b/.test(sql) &&
    sql.includes('research_documents') &&
    (options.assertTableExists('research_documents'), true);

  return {
    first(sql: string, params: unknown[]): Row | null | undefined {
      if (!matches(sql)) return undefined;
      const column = sql.includes('WHERE content_hash = ?') ? 'content_hash' : 'id';
      return [...documents.values()].find((row) => row[column] === params[0]) ?? null;
    },
    all(sql: string, params: unknown[]): Row[] | undefined {
      if (!matches(sql)) return undefined;
      return [...documents.values()].reverse().slice(0, Number(params[0] ?? 50));
    },
    run(sql: string, params: unknown[]): { success: boolean; meta: { changes: number } } | undefined {
      if (!matches(sql)) return undefined;
      const done = (changes: number) => ({ success: true, meta: { changes } });
      if (sql.startsWith('INSERT INTO research_documents')) {
        const [
          id,
          title,
          filename,
          r2_key,
          content_hash,
          char_count,
          chunk_count,
          uploaded_by,
          created_at,
          updated_at,
        ] = params;
        documents.set(String(id), {
          id,
          title,
          filename,
          r2_key,
          content_hash,
          char_count,
          chunk_count,
          uploaded_by,
          created_at,
          updated_at,
          next_chunk: 0,
          atom_count: 0,
          unverified_quotes: 0,
          status: 'uploaded',
          last_error: null,
        });
        return done(1);
      }
      if (sql.includes("SET status = 'extracting'")) {
        const [now, id, staleBefore] = params;
        const row = documents.get(String(id));
        if (!row || (row.status === 'extracting' && String(row.updated_at) >= String(staleBefore))) {
          return done(0);
        }
        Object.assign(row, { status: 'extracting', updated_at: now });
        return done(1);
      }
      if (sql.startsWith('UPDATE research_documents SET next_chunk')) {
        const [next_chunk, atom_count, unverified_quotes, status, last_error, updated_at, id] = params;
        const row = documents.get(String(id));
        if (row) {
          Object.assign(row, {
            next_chunk,
            atom_count,
            unverified_quotes,
            status,
            last_error,
            updated_at,
          });
        }
        return done(row ? 1 : 0);
      }
      return undefined;
    },
  };
}
