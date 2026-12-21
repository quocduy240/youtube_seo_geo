import {
  buildKnowledgePreviewSeeds,
  type StoredBriefRow,
  type StoredEntityRow,
  type StoredKnowledgeAtomRow,
  type StoredLinkRow,
  type StoredTargetRow,
} from './preview-knowledge-seed';

export interface KnowledgePreviewStore {
  first(sql: string, params: unknown[]): unknown | null | undefined;
  all(sql: string, params: unknown[]): unknown[] | undefined;
  run(sql: string, params: unknown[]): { success: boolean; meta: { changes: number } } | undefined;
}

/**
 * In-memory D1 handler for Master Knowledge Compiler tables (`entities`, `knowledge_atoms`,
 * `content_entity_links`, `satellite_briefs`, `satellite_targets`) used in local preview & tests.
 */
export function createKnowledgePreviewStore(options: {
  siteUrl: string;
  seed: boolean;
  assertTableExists: (tableName: string) => void;
}): KnowledgePreviewStore {
  const entities = new Map<string, StoredEntityRow>();
  const atoms = new Map<string, StoredKnowledgeAtomRow>();
  const links = new Map<string, StoredLinkRow>();
  const briefs = new Map<string, StoredBriefRow>();
  const targets = new Map<string, StoredTargetRow>();

  if (options.seed) {
    const seeds = buildKnowledgePreviewSeeds(options.siteUrl);
    for (const e of seeds.entities) entities.set(e.slug, e);
    for (const a of seeds.atoms) atoms.set(a.slug, a);
    for (const l of seeds.links) links.set(`${l.atom_id}:${l.entity_id}:${l.relation_type}`, l);
    for (const b of seeds.briefs) briefs.set(b.slug, b);
    for (const t of seeds.targets) targets.set(t.domain, t);
  }

  const findEntityById = (id: string) =>
    Array.from(entities.values()).find((e) => e.id === id) ?? null;

  const findAtomById = (id: string) =>
    Array.from(atoms.values()).find((a) => a.id === id) ?? null;

  return {
    first(sql: string, params: unknown[]) {
      if (sql.includes('FROM entities WHERE slug = ?')) {
        options.assertTableExists('entities');
        return entities.get(String(params[0])) ?? null;
      }
      if (sql.includes('FROM entities WHERE id = ?')) {
        options.assertTableExists('entities');
        return findEntityById(String(params[0]));
      }
      if (sql.includes('FROM knowledge_atoms WHERE id = ?')) {
        options.assertTableExists('knowledge_atoms');
        return findAtomById(String(params[0]));
      }
      if (sql.includes('FROM knowledge_atoms WHERE slug = ?')) {
        options.assertTableExists('knowledge_atoms');
        return atoms.get(String(params[0])) ?? null;
      }
      if (sql.includes('FROM satellite_targets WHERE domain = ?')) {
        options.assertTableExists('satellite_targets');
        return targets.get(String(params[0])) ?? null;
      }
      if (sql.includes('FROM satellite_targets WHERE id = ?')) {
        options.assertTableExists('satellite_targets');
        return Array.from(targets.values()).find((t) => t.id === String(params[0])) ?? null;
      }
      if (sql.includes('FROM satellite_briefs WHERE id = ? OR slug = ?')) {
        options.assertTableExists('satellite_briefs');
        const idOrSlug = String(params[0]);
        return (
          Array.from(briefs.values()).find((b) => b.id === idOrSlug || b.slug === idOrSlug) ?? null
        );
      }
      return undefined;
    },

    all(sql: string, params: unknown[]) {
      if (sql.includes('GROUP BY l.entity_id, a.awareness_stage')) {
        options.assertTableExists('content_entity_links');
        options.assertTableExists('knowledge_atoms');
        const atomById = new Map(Array.from(atoms.values()).map((a) => [a.id, a]));
        const bucket = new Map<string, Set<string>>();
        for (const lnk of links.values()) {
          const atom = atomById.get(lnk.atom_id);
          if (!atom) continue;
          const key = `${lnk.entity_id}||${atom.awareness_stage}`;
          const set = bucket.get(key) ?? new Set<string>();
          set.add(atom.id);
          bucket.set(key, set);
        }
        return Array.from(bucket.entries()).map(([key, atomSet]) => {
          const [entity_id, awareness_stage] = key.split('||');
          return { entity_id, awareness_stage, total: atomSet.size };
        });
      }

      if (sql.includes('FROM entities')) {
        options.assertTableExists('entities');
        let list = Array.from(entities.values());
        if (sql.includes('WHERE entity_type = ?')) {
          list = list.filter((item) => item.entity_type === String(params[0]));
          return list.slice(0, Number(params[1] ?? 50));
        }
        return list.slice(0, Number(params[0] ?? 200));
      }

      if (sql.includes('FROM knowledge_atoms')) {
        options.assertTableExists('knowledge_atoms');
        let list = Array.from(atoms.values());
        let pIdx = 0;
        if (sql.includes('video_id = ?')) {
          const videoId = String(params[pIdx++]);
          list = list.filter((item) => item.video_id === videoId);
        }
        if (sql.includes('intent_cluster = ?')) {
          const intent = String(params[pIdx++]);
          list = list.filter((item) => item.intent_cluster === intent);
        }
        if (sql.includes('status = ?')) {
          const status = String(params[pIdx++]);
          list = list.filter((item) => (item.status ?? 'draft') === status);
        }
        const limit = sql.includes('LIMIT ?') ? Number(params[pIdx] ?? 50) : 2000;
        return list.slice(0, limit);
      }

      if (sql.includes('FROM content_entity_links')) {
        options.assertTableExists('content_entity_links');
        let list = Array.from(links.values());
        if (sql.includes('WHERE entity_id = ?')) {
          list = list.filter((lnk) => lnk.entity_id === String(params[0]));
          return list;
        }
        return list.slice(0, Number(params[0] ?? 5000));
      }

      if (sql.includes('FROM satellite_briefs')) {
        options.assertTableExists('satellite_briefs');
        let list = Array.from(briefs.values());
        const filtered = sql.includes('WHERE status != ?');
        if (filtered) {
          list = list.filter((brief) => brief.status !== String(params[0]));
        }
        return sql.includes('LIMIT ?') ? list.slice(0, Number(params[filtered ? 1 : 0] ?? 50)) : list;
      }

      if (sql.includes('FROM satellite_targets')) {
        options.assertTableExists('satellite_targets');
        let list = Array.from(targets.values());
        if (sql.includes('WHERE active = 1')) {
          list = list.filter((t) => t.active === 1);
        }
        return list.slice(0, 100);
      }

      return undefined;
    },

    run(sql: string, params: unknown[]) {
      if (sql.startsWith('INSERT INTO entities')) {
        options.assertTableExists('entities');
        const slug = String(params[1]);
        const prev = entities.get(slug);
        entities.set(slug, {
          id: prev?.id ?? String(params[0]),
          slug,
          canonical_name: String(params[2]),
          entity_type: String(params[3]),
          aliases_json: String(params[4]),
          summary: String(params[5]),
          attributes_json: String(params[6]),
          created_at: prev?.created_at ?? String(params[7]),
          updated_at: String(params[8]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('UPDATE entities SET aliases_json = ?')) {
        const target = findEntityById(String(params[2]));
        if (target) {
          target.aliases_json = String(params[0]);
          target.updated_at = String(params[1]);
        }
        return { success: true, meta: { changes: target ? 1 : 0 } };
      }

      if (sql.startsWith('DELETE FROM entities WHERE id = ?')) {
        const found = findEntityById(String(params[0]));
        if (found) {
          entities.delete(found.slug);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }

      if (sql.startsWith('INSERT INTO knowledge_atoms')) {
        options.assertTableExists('knowledge_atoms');
        const slug = String(params[2]);
        const prev = atoms.get(slug);
        const nextTitle = String(params[3]);
        const nextBluf = String(params[6]);
        const nextSteps = String(params[7]);
        const nextQuote = String(params[8]);
        const contentChanged = Boolean(
          prev &&
            (prev.title !== nextTitle ||
              prev.bluf_answer !== nextBluf ||
              prev.actionable_steps_json !== nextSteps ||
              prev.evidence_quote !== nextQuote),
        );
        const nextStatus = prev
          ? contentChanged
            ? 'draft'
            : prev.status
          : String(params[15] ?? 'draft');
        atoms.set(slug, {
          id: prev?.id ?? String(params[0]),
          video_id: String(params[1]),
          source_type: String(params[18] ?? 'video'),
          source_id: (params[19] as string | null) ?? null,
          slug,
          title: nextTitle,
          intent_cluster: String(params[4]),
          awareness_stage: String(params[5]),
          bluf_answer: nextBluf,
          actionable_steps_json: nextSteps,
          evidence_quote: nextQuote,
          start_sec: Number(params[9] ?? 0),
          end_sec: Number(params[10] ?? 0),
          speaker: String(params[11]),
          ymyl_disclaimer_required: Number(params[12] ?? 1),
          svg_template: (params[13] as string | null) ?? null,
          svg_data_json: (params[14] as string | null) ?? null,
          status: nextStatus,
          reviewed_at: contentChanged ? null : (prev?.reviewed_at ?? null),
          reviewer_email: contentChanged ? null : (prev?.reviewer_email ?? null),
          created_at: prev?.created_at ?? String(params[16]),
          updated_at: String(params[17]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('UPDATE knowledge_atoms SET status = ?')) {
        const target = findAtomById(String(params[4]));
        if (target) {
          target.status = String(params[0]);
          target.reviewed_at = String(params[1]);
          target.reviewer_email = String(params[2]);
          target.updated_at = String(params[3]);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }

      if (
        sql.startsWith('INSERT INTO content_entity_links') ||
        sql.startsWith('INSERT OR IGNORE INTO content_entity_links')
      ) {
        options.assertTableExists('content_entity_links');
        const compositeKey = `${String(params[1])}:${String(params[2])}:${String(params[3])}`;
        if (!sql.includes('OR IGNORE') || !links.has(compositeKey)) {
          links.set(compositeKey, {
            id: String(params[0]),
            atom_id: String(params[1]),
            entity_id: String(params[2]),
            relation_type: String(params[3]),
            confidence: Number(params[4] ?? 0.9),
            created_at: String(params[5]),
          });
        }
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('DELETE FROM content_entity_links WHERE entity_id = ?')) {
        let deleted = 0;
        for (const [key, lnk] of links.entries()) {
          if (lnk.entity_id === String(params[0])) {
            links.delete(key);
            deleted += 1;
          }
        }
        return { success: true, meta: { changes: deleted } };
      }

      if (sql.startsWith('UPDATE satellite_briefs SET status = ?')) {
        const brief = briefs.get(String(params[2]));
        if (brief) {
          Object.assign(brief, { status: String(params[0]), updated_at: String(params[1]) });
        }
        return { success: true, meta: { changes: brief ? 1 : 0 } };
      }

      if (sql.startsWith('INSERT INTO satellite_briefs')) {
        options.assertTableExists('satellite_briefs');
        const slug = String(params[1]);
        const prev = briefs.get(slug);
        briefs.set(slug, {
          id: prev?.id ?? String(params[0]),
          slug,
          title: String(params[2]),
          target_keyword: String(params[3]),
          intent_cluster: String(params[4]),
          bluf_summary: String(params[5]),
          atom_ids_json: String(params[6]),
          entity_ids_json: String(params[7]),
          svg_template: (params[8] as string | null) ?? null,
          markdown_content: String(params[9]),
          schema_jsonld: String(params[10]),
          status: String(params[11]),
          created_at: prev?.created_at ?? String(params[12]),
          updated_at: String(params[13]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('UPDATE satellite_briefs SET entity_ids_json = ?')) {
        const brief = Array.from(briefs.values()).find((b) => b.id === String(params[2]));
        if (brief) {
          brief.entity_ids_json = String(params[0]);
          brief.updated_at = String(params[1]);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }

      if (sql.startsWith('INSERT INTO satellite_targets')) {
        options.assertTableExists('satellite_targets');
        const domain = String(params[2]);
        const prev = targets.get(domain);
        targets.set(domain, {
          id: prev?.id ?? String(params[0]),
          site_name: String(params[1]),
          domain,
          tone_profile: String(params[3]),
          default_cta: (params[4] as string | null) ?? null,
          webhook_url: (params[5] as string | null) ?? null,
          active: Number(params[6] ?? 1),
          created_at: prev?.created_at ?? String(params[7]),
          updated_at: String(params[8]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('DELETE FROM satellite_targets WHERE id = ?')) {
        const targetId = String(params[0]);
        for (const [domain, item] of targets.entries()) {
          if (item.id === targetId) {
            targets.delete(domain);
            return { success: true, meta: { changes: 1 } };
          }
        }
        return { success: true, meta: { changes: 0 } };
      }

      return undefined;
    },
  };
}
