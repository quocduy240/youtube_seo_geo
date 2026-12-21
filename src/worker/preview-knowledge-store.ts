import { STANDARD_HEALTH_DISCLAIMER } from '../core/config';
import { buildGeoSchemaGraph } from '../modules/knowledge/application/geoSchemaBuilder';

export interface StoredEntityRow {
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

export interface StoredKnowledgeAtomRow {
  id: string;
  video_id: string;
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
  created_at: string;
  updated_at: string;
}

export interface StoredLinkRow {
  id: string;
  atom_id: string;
  entity_id: string;
  relation_type: string;
  confidence: number;
  created_at: string;
}

export interface StoredBriefRow {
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

export interface KnowledgePreviewStore {
  first(sql: string, params: unknown[]): unknown | null | undefined;
  all(sql: string, params: unknown[]): unknown[] | undefined;
  run(sql: string, params: unknown[]): { success: boolean; meta: { changes: number } } | undefined;
}

/**
 * In-memory D1 handler for Knowledge Graph tables (`entities`, `knowledge_atoms`,
 * `content_entity_links`, `satellite_briefs`) used exclusively in local preview & unit tests.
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

  if (options.seed) {
    const now = '2026-12-18T02:30:00Z';
    const seedEntities: StoredEntityRow[] = [
      {
        id: 'ent_canh-duong-sinh',
        slug: 'canh-duong-sinh',
        canonical_name: 'Canh Dưỡng Sinh',
        entity_type: 'ingredient',
        aliases_json: JSON.stringify(['Súp rau củ ngũ sắc', 'Canh rau củ thực dưỡng']),
        summary:
          'Thức uống thảo mộc nấu từ 5 loại rau củ tự nhiên (củ cải trắng, lá củ cải, cà rốt, ngưu bàng, nấm đông cô) hỗ trợ kiềm hóa và cân bằng tiêu hóa.',
        attributes_json: JSON.stringify({ category: 'thuc_duong', serving: 'dùng ấm trước bữa ăn' }),
        created_at: now,
        updated_at: now,
      },
      {
        id: 'ent_gao-lut-muoi-me',
        slug: 'gao-lut-muoi-me',
        canonical_name: 'Gạo Lứt Muối Mè',
        entity_type: 'method',
        aliases_json: JSON.stringify(['Cơm lứt muối vừng', 'Thực dưỡng cân bằng']),
        summary:
          'Bữa ăn nền tảng giàu chất xơ hòa tan, vitamin nhóm B và khoáng chất tự nhiên giúp ổn định năng lượng và hỗ trợ nhịp tiêu hóa bền vững.',
        attributes_json: JSON.stringify({ chewingNote: 'nhai kỹ 50-80 lần' }),
        created_at: now,
        updated_at: now,
      },
      {
        id: 'ent_tra-binh-minh',
        slug: 'tra-binh-minh',
        canonical_name: 'Trà Bình Minh',
        entity_type: 'ingredient',
        aliases_json: JSON.stringify(['Trà sắn dây tương tamari', 'Thức uống buổi sáng']),
        summary:
          'Thức uống ấm buổi sáng kết hợp bột sắn dây, mơ muối lâu năm, nước tương tamari và gừng tươi giúp làm ấm bụng và khởi động hệ tiêu hóa.',
        attributes_json: JSON.stringify({ timing: 'buổi sáng trước bữa điểm tâm' }),
        created_at: now,
        updated_at: now,
      },
    ];

    for (const entity of seedEntities) {
      entities.set(entity.slug, entity);
    }

    const seedAtoms: StoredKnowledgeAtomRow[] = [
      {
        id: 'atom_quy-trinh-nau-canh-duong-sinh',
        video_id: 'ytSEO202603',
        slug: 'quy-trinh-nau-canh-duong-sinh-chuan-ty-le',
        title: 'Cách nấu Canh Dưỡng Sinh giữ trọn dưỡng chất tự nhiên',
        intent_cluster: 'thuc_duong',
        awareness_stage: 'action',
        bluf_answer:
          'Nấu 5 loại rau củ hữu cơ nguyên vỏ trong nồi thủy tinh hoặc gốm sứ, đun nhỏ lửa 60 phút không mở nắp và không nêm gia vị hóa học để bảo toàn vi chất tự nhiên.',
        actionable_steps_json: JSON.stringify([
          'Rửa sạch củ cải trắng, lá củ cải, cà rốt, ngưu bàng và nấm đông cô, giữ nguyên vỏ.',
          'Cho nước tinh khiết gấp 3 lần lượng rau củ vào nồi thủy tinh hoặc nồi đất.',
          'Đun sôi rồi hạ lửa nhỏ liu riu trong 60 phút, không dùng nồi nhôm.',
          'Chắt lấy nước trong dùng ấm trước bữa ăn 15 phút.',
        ]),
        evidence_quote:
          'Giữ nguyên vỏ rau củ sạch và dùng nồi thủy tinh giúp hạn chế oxy hóa dưỡng chất trong quá trình nấu chậm.',
        start_sec: 120,
        end_sec: 340,
        speaker: 'BS. Nguyễn Lan Anh',
        ymyl_disclaimer_required: 1,
        svg_template: 'remedy_protocol',
        svg_data_json: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'atom_can-bang-am-duong-bua-an',
        video_id: 'ytSEO202603',
        slug: 'nguyen-ly-can-bang-am-duong-trong-bua-an-hang-ngay',
        title: 'Nguyên lý Cân bằng Âm Dương trong Bữa ăn Thực dưỡng',
        intent_cluster: 'dinh_duong',
        awareness_stage: 'education',
        bluf_answer:
          'Bữa ăn thực dưỡng hiện đại hướng tới sự hài hòa giữa nhóm thực phẩm tính Dương (ngũ cốc nguyên cám, củ rễ) và tính Âm (rau xanh, canh thảo mộc) tùy theo thể trạng và thời tiết.',
        actionable_steps_json: JSON.stringify([
          'Lấy ngũ cốc nguyên cám như gạo lứt làm trục năng lượng trung tâm (50-60%).',
          'Kết hợp 25-30% rau củ theo mùa chế biến đa dạng hấp, luộc, xào nhẹ.',
          'Nhai kỹ từng miếng giúp men tiêu hóa nước bọt hoạt động tối ưu.',
        ]),
        evidence_quote:
          'Thực dưỡng không phải ăn kiêng cực đoan mà là nghệ thuật điều chỉnh thực phẩm thuận theo tự nhiên và thể trạng.',
        start_sec: 345,
        end_sec: 590,
        speaker: 'BS. Nguyễn Lan Anh',
        ymyl_disclaimer_required: 1,
        svg_template: 'yin_yang_balance',
        svg_data_json: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'atom_thoi-quen-buoi-sang-tra-binh-minh',
        video_id: 'ytSEO202603',
        slug: 'vong-lap-thoi-quen-buoi-sang-voi-tra-binh-minh',
        title: 'Xây dựng Vòng lặp Thói quen Sáng cùng Trà Bình Minh & Hít thở',
        intent_cluster: 'loi_song',
        awareness_stage: 'consideration',
        bluf_answer:
          'Kết hợp 10 phút hít thở sâu sau khi thức dậy cùng một ly Trà Bình Minh ấm giúp làm ấm đường ruột, ổn định nhịp sinh học và duy trì năng lượng tỉnh táo buổi sáng.',
        actionable_steps_json: JSON.stringify([
          'Thức dậy lúc 5h30 và thực hành hít thở cơ hoành 10 phút.',
          'Khuấy bột sắn dây với nước lọc rồi nấu chín trong trên lửa nhỏ cùng mơ muối và gừng.',
          'Uống từng ngụm nhỏ khi còn ấm, sau 20 phút mới dùng bữa sáng.',
        ]),
        evidence_quote:
          'Sự đều đặn mỗi buổi sáng quan trọng hơn cường độ nhất thời khi xây dựng nền tảng sức khỏe chủ động.',
        start_sec: 600,
        end_sec: 840,
        speaker: 'BS. Nguyễn Lan Anh',
        ymyl_disclaimer_required: 1,
        svg_template: 'habit_loop',
        svg_data_json: null,
        created_at: now,
        updated_at: now,
      },
    ];

    for (const atom of seedAtoms) {
      atoms.set(atom.slug, atom);
    }

    links.set('lnk_seed_1', {
      id: 'lnk_seed_1',
      atom_id: 'atom_quy-trinh-nau-canh-duong-sinh',
      entity_id: 'ent_canh-duong-sinh',
      relation_type: 'explains',
      confidence: 0.96,
      created_at: now,
    });
    links.set('lnk_seed_2', {
      id: 'lnk_seed_2',
      atom_id: 'atom_can-bang-am-duong-bua-an',
      entity_id: 'ent_gao-lut-muoi-me',
      relation_type: 'recommends',
      confidence: 0.94,
      created_at: now,
    });
    links.set('lnk_seed_3', {
      id: 'lnk_seed_3',
      atom_id: 'atom_thoi-quen-buoi-sang-tra-binh-minh',
      entity_id: 'ent_tra-binh-minh',
      relation_type: 'explains',
      confidence: 0.95,
      created_at: now,
    });

    const schema = buildGeoSchemaGraph({
      siteUrl: options.siteUrl,
      entities: [],
      atoms: [],
      brief: null,
    });
    briefs.set('huong-dan-thuc-duong-can-bang-cho-nguoi-moi', {
      id: 'brief_thuc-duong-can-bang',
      slug: 'huong-dan-thuc-duong-can-bang-cho-nguoi-moi',
      title: 'Hướng dẫn Thực dưỡng Cân bằng cho Người mới bắt đầu (Chuẩn GEO)',
      target_keyword: 'thực dưỡng cân bằng cho người mới',
      intent_cluster: 'thuc_duong',
      bluf_summary:
        'Lộ trình 3 bước tiếp cận thực dưỡng khoa học gồm Canh Dưỡng Sinh, Gạo Lứt Muối Mè và Trà Bình Minh giúp cải thiện lối sống và nhịp tiêu hóa bền vững.',
      atom_ids_json: JSON.stringify(seedAtoms.map((a) => a.id)),
      entity_ids_json: JSON.stringify(seedEntities.map((e) => e.id)),
      svg_template: 'yin_yang_balance',
      markdown_content: `# Hướng dẫn Thực dưỡng Cân bằng\n\n${STANDARD_HEALTH_DISCLAIMER}`,
      schema_jsonld: JSON.stringify(schema),
      status: 'ready',
      created_at: now,
      updated_at: now,
    });
  }

  return {
    first(sql: string, params: unknown[]) {
      if (sql.includes('FROM entities WHERE slug = ?')) {
        options.assertTableExists('entities');
        return entities.get(String(params[0])) ?? null;
      }
      return undefined;
    },

    all(sql: string, params: unknown[]) {
      if (sql.includes('FROM entities')) {
        options.assertTableExists('entities');
        let list = Array.from(entities.values());
        if (sql.includes('WHERE entity_type = ?')) {
          list = list.filter((item) => item.entity_type === String(params[0]));
          const limit = Number(params[1] ?? 50);
          return list.slice(0, limit);
        }
        const limit = Number(params[0] ?? 50);
        return list.slice(0, limit);
      }

      if (sql.includes('FROM knowledge_atoms')) {
        options.assertTableExists('knowledge_atoms');
        let list = Array.from(atoms.values());
        if (sql.includes('WHERE video_id = ?')) {
          list = list.filter((item) => item.video_id === String(params[0]));
          return list.slice(0, Number(params[1] ?? 50));
        }
        if (sql.includes('WHERE intent_cluster = ?')) {
          list = list.filter((item) => item.intent_cluster === String(params[0]));
          return list.slice(0, Number(params[1] ?? 50));
        }
        return list.slice(0, Number(params[0] ?? 50));
      }

      if (sql.includes('FROM content_entity_links')) {
        options.assertTableExists('content_entity_links');
        return Array.from(links.values()).slice(0, Number(params[0] ?? 200));
      }

      if (sql.includes('FROM satellite_briefs')) {
        options.assertTableExists('satellite_briefs');
        return Array.from(briefs.values()).slice(0, Number(params[0] ?? 50));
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

      if (sql.startsWith('INSERT INTO knowledge_atoms')) {
        options.assertTableExists('knowledge_atoms');
        const slug = String(params[2]);
        const prev = atoms.get(slug);
        atoms.set(slug, {
          id: prev?.id ?? String(params[0]),
          video_id: String(params[1]),
          slug,
          title: String(params[3]),
          intent_cluster: String(params[4]),
          awareness_stage: String(params[5]),
          bluf_answer: String(params[6]),
          actionable_steps_json: String(params[7]),
          evidence_quote: String(params[8]),
          start_sec: Number(params[9] ?? 0),
          end_sec: Number(params[10] ?? 0),
          speaker: String(params[11]),
          ymyl_disclaimer_required: Number(params[12] ?? 1),
          svg_template: (params[13] as string | null) ?? null,
          svg_data_json: (params[14] as string | null) ?? null,
          created_at: prev?.created_at ?? String(params[15]),
          updated_at: String(params[16]),
        });
        return { success: true, meta: { changes: 1 } };
      }

      if (sql.startsWith('INSERT INTO content_entity_links')) {
        options.assertTableExists('content_entity_links');
        const compositeKey = `${String(params[1])}:${String(params[2])}:${String(params[3])}`;
        links.set(compositeKey, {
          id: String(params[0]),
          atom_id: String(params[1]),
          entity_id: String(params[2]),
          relation_type: String(params[3]),
          confidence: Number(params[4] ?? 0.9),
          created_at: String(params[5]),
        });
        return { success: true, meta: { changes: 1 } };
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

      return undefined;
    },
  };
}
