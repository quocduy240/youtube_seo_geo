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
  source_type?: string;
  source_id?: string | null;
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
  status: string;
  reviewed_at: string | null;
  reviewer_email: string | null;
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

export interface StoredTargetRow {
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

export function buildKnowledgePreviewSeeds(siteUrl: string): {
  entities: StoredEntityRow[];
  atoms: StoredKnowledgeAtomRow[];
  links: StoredLinkRow[];
  briefs: StoredBriefRow[];
  targets: StoredTargetRow[];
} {
  const now = '2026-12-18T02:30:00Z';
  const entities: StoredEntityRow[] = [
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

  const atoms: StoredKnowledgeAtomRow[] = [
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
      status: 'approved',
      reviewed_at: now,
      reviewer_email: 'quocduy240@gmail.com',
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
      status: 'approved',
      reviewed_at: now,
      reviewer_email: 'quocduy240@gmail.com',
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
      status: 'draft',
      reviewed_at: null,
      reviewer_email: null,
      created_at: now,
      updated_at: now,
    },
  ];

  const links: StoredLinkRow[] = [
    {
      id: 'lnk_seed_1',
      atom_id: 'atom_quy-trinh-nau-canh-duong-sinh',
      entity_id: 'ent_canh-duong-sinh',
      relation_type: 'explains',
      confidence: 0.96,
      created_at: now,
    },
    {
      id: 'lnk_seed_2',
      atom_id: 'atom_can-bang-am-duong-bua-an',
      entity_id: 'ent_gao-lut-muoi-me',
      relation_type: 'recommends',
      confidence: 0.94,
      created_at: now,
    },
    {
      id: 'lnk_seed_3',
      atom_id: 'atom_thoi-quen-buoi-sang-tra-binh-minh',
      entity_id: 'ent_tra-binh-minh',
      relation_type: 'explains',
      confidence: 0.95,
      created_at: now,
    },
  ];

  const schema = buildGeoSchemaGraph({
    siteUrl,
    entities: [],
    atoms: [],
    brief: null,
  });

  const briefs: StoredBriefRow[] = [
    {
      id: 'brief_thuc-duong-can-bang',
      slug: 'huong-dan-thuc-duong-can-bang-cho-nguoi-moi',
      title: 'Hướng dẫn Thực dưỡng Cân bằng cho Người mới bắt đầu (Chuẩn GEO)',
      target_keyword: 'thực dưỡng cân bằng cho người mới',
      intent_cluster: 'thuc_duong',
      bluf_summary:
        'Lộ trình 3 bước tiếp cận thực dưỡng khoa học gồm Canh Dưỡng Sinh, Gạo Lứt Muối Mè và Trà Bình Minh giúp cải thiện lối sống và nhịp tiêu hóa bền vững.',
      atom_ids_json: JSON.stringify(atoms.map((a) => a.id)),
      entity_ids_json: JSON.stringify(entities.map((e) => e.id)),
      svg_template: 'yin_yang_balance',
      markdown_content: `# Hướng dẫn Thực dưỡng Cân bằng\n\n${STANDARD_HEALTH_DISCLAIMER}`,
      schema_jsonld: JSON.stringify(schema),
      status: 'ready',
      created_at: now,
      updated_at: now,
    },
  ];

  const targets: StoredTargetRow[] = [
    {
      id: 'tgt_thucduongphuctho-net',
      site_name: 'Thực Dưỡng Phúc Thọ',
      domain: 'thucduongphuctho.net',
      tone_profile: 'giao-duc-am-ap',
      default_cta: 'Tư vấn thực đơn thực dưỡng cá nhân hóa qua Zalo',
      webhook_url: null,
      active: 1,
      created_at: now,
      updated_at: now,
    },
  ];

  return { entities, atoms, links, briefs, targets };
}
