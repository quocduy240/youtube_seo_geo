import type {
  D1Database,
  KVNamespace,
  R2Bucket,
} from '@cloudflare/workers-types';
import { buildVideoJsonLd } from '../modules/seo-geo/domain/seo-geo.schema';
import { createArticlePreviewStore } from './preview-article-store';
import { createKnowledgePreviewStore } from './preview-knowledge-store';
import { createResearchPreviewStore } from './preview-research-store';
import { createTranscriptPreviewStore } from './preview-transcript-store';

interface StoredVideoRow {
  id: string;
  channel_id: string | null;
  slug: string;
  title: string;
  seo_title: string;
  meta_description: string | null;
  speaker: string | null;
  category: string | null;
  published_at: string | null;
  duration_iso: string | null;
  youtube_url: string;
  embed_url: string;
  thumbnail_url: string | null;
  tldr_summary: string | null;
  entities_json: string | null;
  timeline_json: string | null;
  key_takeaways_json: string | null;
  faq_json: string | null;
  keywords: string | null;
  schema_json_ld: string | null;
  r2_raw_key: string | null;
  r2_transcript_key: string | null;
  transcript_source?: string | null;
  needs_enrich?: number;
  created_at: string;
  updated_at: string;
}

interface StoredChannelRow {
  id: string;
  handle: string;
  name: string;
  url: string;
  auto_sync: number;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

interface StoredJobRow {
  id: string;
  input_type: string;
  target_url: string;
  status: string;
  total_videos: number;
  processed_videos: number;
  failed_videos: number;
  error_log: string | null;
  created_at: string;
  updated_at: string;
}

function normalizeVietnamese(text: string): string {
  return text
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function createSeedVideos(siteUrl: string): StoredVideoRow[] {
  const seeds = [
    {
      id: 'ytSEO202601',
      channel_id: 'UC_YTSEOGEP_DEMO_00001',
      slug: 'kien-truc-cloudflare-d1-r2-kv-cho-he-thong-seo-geo',
      title: 'Kiến trúc Cloudflare Workers, D1, R2 và KV cho hệ thống tri thức SEO/GEO 2026',
      seo_title: 'Kiến trúc Cloudflare D1, R2, KV cho hệ thống SEO & GEO',
      meta_description:
        'Hướng dẫn thiết kế Modular Monolith trên Cloudflare Workers kết hợp D1 FTS5, R2 Object Storage và KV Edge Cache tối ưu AI Search.',
      speaker: 'Kỹ sư Quốc Duy',
      category: 'Cloudflare Edge',
      published_at: '2026-11-18T08:00:00Z',
      duration_iso: 'PT24M15S',
      tldr_summary:
        'Hệ thống tách dữ liệu nhẹ vào Cloudflare D1 kèm chỉ mục FTS5 và lưu JSON/transcript nặng trên R2 để giữ tốc độ biên dưới 50ms. Lớp KV cache kết hợp /llms.txt giúp AI Search trích dẫn chính xác.',
      entities: ['Cloudflare Workers', 'Cloudflare D1', 'Cloudflare R2', 'Cloudflare KV', 'FTS5', 'GEO'],
      timeline: [
        { time: '00:00', topic: 'Tổng quan mô hình Modular Monolith trên Cloudflare' },
        { time: '06:40', topic: 'Thiết kế bảng D1 và tìm kiếm toàn văn tiếng Việt FTS5' },
        { time: '14:15', topic: 'Tách payload nặng sang R2 và cache phản hồi trên KV' },
        { time: '19:30', topic: 'Tự động sinh /llms.txt và JSON-LD cho AI Search' },
      ],
      keyTakeaways: [
        'Giữ phản hồi bootstrap công khai dưới 50 KB bằng cách trả danh sách tóm tắt.',
        'Dùng tokenizer unicode61 remove_diacritics 2 cho FTS5 tìm kiếm tiếng Việt không dấu.',
        'Đánh phiên bản khóa KV (v1 -> v2) mỗi khi thay đổi cấu trúc payload.',
      ],
      faq: [
        {
          q: 'Vì sao nên lưu transcript YouTube trên R2 thay vì D1?',
          a: 'Transcript dài hàng chục KB sẽ làm phình kích thước bảng D1 và tốn lượt đọc; lưu trên R2 chỉ giữ khóa tham chiếu r2_transcript_key trong D1 giúp truy vấn nhanh và tiết kiệm.',
        },
        {
          q: 'Endpoint /llms.txt mang lại lợi ích gì cho GEO?',
          a: 'Các công cụ tìm kiếm AI như Perplexity, ChatGPT Search và Gemini ưu tiên đọc bản đồ tri thức Markdown súc tích có liên kết chuẩn hóa để trích dẫn nguồn chính xác hơn.',
        },
      ],
      keywords: ['cloudflare d1', 'cloudflare r2', 'seo geo', 'llms.txt', 'fts5 tiếng việt'],
    },
    {
      id: 'ytSEO202602',
      channel_id: 'UC_YTSEOGEP_DEMO_00001',
      slug: 'toi-uu-schema-videoobject-va-faqpage-cho-google-rich-results',
      title: 'Tối ưu Schema.org VideoObject, Clip Timeline và FAQPage tăng CTR tìm kiếm',
      seo_title: 'Tối ưu Schema VideoObject & FAQPage cho Google & AI',
      meta_description:
        'Cách kết hợp JSON-LD VideoObject, mốc thời gian Clip và FAQPage để video YouTube xuất hiện nổi bật trên Google Search và AI Overviews.',
      speaker: 'Minh Khôi SEO',
      category: 'Technical SEO',
      published_at: '2026-11-26T09:30:00Z',
      duration_iso: 'PT18M42S',
      tldr_summary:
        'Đóng gói đồng thời VideoObject, hasPart Clip và FAQPage trong cùng một @graph giúp công cụ tìm kiếm hiểu rõ từng chương nội dung. Cấu trúc này tăng tỷ lệ nhấp và khả năng hiển thị trích đoạn hỏi đáp.',
      entities: ['Schema.org', 'VideoObject', 'FAQPage', 'JSON-LD', 'Google Rich Results'],
      timeline: [
        { time: '00:00', topic: 'Tại sao JSON-LD chuẩn hóa quan trọng trong kỷ nguyên GEO' },
        { time: '05:20', topic: 'Ánh xạ Timeline thành Clip startOffset chuẩn Schema.org' },
        { time: '11:45', topic: 'Viết bộ câu hỏi FAQ súc tích phục vụ trích dẫn AI' },
      ],
      keyTakeaways: [
        'Giới hạn SEO Title tối đa 65 ký tự và Meta Description tối đa 160 ký tự.',
        'Chuyển đổi mốc thời gian MM:SS sang startOffset tính bằng giây cho Clip.',
        'Luôn đồng bộ nội dung FAQ hiển thị trên trang với JSON-LD FAQPage.',
      ],
      faq: [
        {
          q: 'Nên đưa bao nhiêu câu hỏi vào FAQPage cho mỗi video?',
          a: 'Tối ưu từ 3 đến 6 câu hỏi trọng tâm phản ánh đúng ý định tìm kiếm của người xem và bám sát nội dung thực tế trong video.',
        },
      ],
      keywords: ['videoobject', 'faqpage', 'json-ld', 'technical seo', 'rich results'],
    },
    {
      id: 'ytSEO202603',
      channel_id: 'UC_YTSEOGEP_DEMO_00002',
      slug: 'thien-dinh-buoi-sang-va-nhip-sinh-hoc-giac-ngu-sau',
      title: 'Thiền định 10 phút buổi sáng: Cân bằng nhịp sinh học và cải thiện giấc ngủ sâu',
      seo_title: 'Thiền định 10 phút buổi sáng giúp cân bằng giấc ngủ',
      meta_description:
        'Phân tích khoa học về tác động của thiền định hơi thở 10 phút mỗi sáng đến nồng độ cortisol, sự tập trung và chất lượng giấc ngủ.',
      speaker: 'BS. Nguyễn Lan Anh',
      category: 'Sức khỏe & Đời sống',
      published_at: '2026-12-04T06:00:00Z',
      duration_iso: 'PT15M10S',
      tldr_summary:
        'Duy trì 10 phút thiền quan sát hơi thở ngay sau khi thức dậy giúp ổn định cortisol buổi sáng và giảm căng thẳng thần kinh giao cảm. Thực hành đều đặn 21 ngày cải thiện rõ rệt độ sâu giấc ngủ ban đêm.',
      entities: ['Thiền định', 'Cortisol', 'Nhịp sinh học', 'Hệ thần kinh phó giao cảm', 'Giấc ngủ sâu'],
      timeline: [
        { time: '00:00', topic: 'Cơ chế cortisol buổi sáng và stress mạn tính' },
        { time: '04:30', topic: 'Kỹ thuật hít thở 4-4-6 dành cho người mới bắt đầu' },
        { time: '10:15', topic: 'Lộ trình 21 ngày theo dõi chất lượng giấc ngủ' },
      ],
      keyTakeaways: [
        'Tập trung hít sâu bằng cơ hoành trong 10 phút trước khi mở điện thoại.',
        'Kết hợp ánh sáng tự nhiên buổi sáng để đồng bộ đồng hồ sinh học.',
      ],
      faq: [
        {
          q: 'Người hay mất tập trung có thể thực hành thiền định buổi sáng không?',
          a: 'Có. Bạn chỉ cần bắt đầu từ 5 phút đếm nhịp thở 4-4-6 và nhẹ nhàng quay lại hơi thở mỗi khi suy nghĩ phân tán.',
        },
      ],
      keywords: ['thiền định buổi sáng', 'giảm stress', 'giấc ngủ sâu', 'sức khỏe tinh thần'],
    },
    {
      id: 'ytSEO202604',
      channel_id: 'UC_YTSEOGEP_DEMO_00002',
      slug: 'strategy-pattern-xuat-du-lieu-da-dinh-dang-rag-d1-kv',
      title: 'Áp dụng Strategy Pattern xây dựng Export Engine xuất D1 SQL, KV Bulk và AI JSONL',
      seo_title: 'Strategy Pattern cho Export Engine: D1 SQL, KV & JSONL',
      meta_description:
        'Thiết kế module Export linh hoạt theo Clean Architecture cho phép mở rộng định dạng SQL, KV Bulk, Markdown, CSV và JSONL không sửa mã cũ.',
      speaker: 'Kỹ sư Quốc Duy',
      category: 'Clean Architecture',
      published_at: '2026-12-12T10:15:00Z',
      duration_iso: 'PT21M05S',
      tldr_summary:
        'Strategy Pattern tách biệt hoàn toàn từng bộ định dạng xuất dữ liệu phía sau một ExportStrategy interface duy nhất. Đội ngũ kỹ thuật có thể nạp thẳng dữ liệu sang D1, KV Bulk, CMS Markdown hoặc kho RAG Vector DB.',
      entities: ['Strategy Pattern', 'Clean Architecture', 'RAG', 'JSONL', 'KV Bulk', 'D1 SQL'],
      timeline: [
        { time: '00:00', topic: 'Bài toán mở rộng định dạng xuất dữ liệu trong Modular Monolith' },
        { time: '07:10', topic: 'Thiết kế ExportStrategy Registry và RunExportUseCase' },
        { time: '14:50', topic: 'Chuẩn hóa định dạng d1_sql, kv_bulk và ai_jsonl cho RAG' },
      ],
      keyTakeaways: [
        'Tuân thủ nguyên tắc Open/Closed: thêm định dạng mới chỉ cần đăng ký Strategy mới.',
        'Xuất D1 SQL chuẩn hóa, không chứa chú thích nội tuyến và không dùng CTE.',
      ],
      faq: [
        {
          q: 'Định dạng ai_jsonl dùng để làm gì?',
          a: 'Tệp JSONL đóng gói cặp prompt/completion kèm metadata giúp nạp trực tiếp vào pipeline RAG, Vector DB hoặc huấn luyện tinh chỉnh mô hình.',
        },
      ],
      keywords: ['strategy pattern', 'export engine', 'clean architecture', 'ai jsonl', 'kv bulk'],
    },
  ];

  return seeds.map((item) => {
    const youtubeUrl = `https://www.youtube.com/watch?v=${item.id}`;
    const embedUrl = `https://www.youtube.com/embed/${item.id}`;
    const schemaJsonLd = buildVideoJsonLd(
      {
        videoId: item.id,
        slug: item.slug,
        title: item.title,
        seoTitle: item.seo_title,
        metaDescription: item.meta_description,
        thumbnailUrl: null,
        publishedAt: item.published_at,
        durationIso: item.duration_iso,
        youtubeUrl,
        embedUrl,
        speaker: item.speaker,
        timeline: item.timeline,
        faq: item.faq,
      },
      siteUrl,
    );

    return {
      id: item.id,
      channel_id: item.channel_id,
      slug: item.slug,
      title: item.title,
      seo_title: item.seo_title,
      meta_description: item.meta_description,
      speaker: item.speaker,
      category: item.category,
      published_at: item.published_at,
      duration_iso: item.duration_iso,
      youtube_url: youtubeUrl,
      embed_url: embedUrl,
      thumbnail_url: null,
      tldr_summary: item.tldr_summary,
      entities_json: JSON.stringify(item.entities),
      timeline_json: JSON.stringify(item.timeline),
      key_takeaways_json: JSON.stringify(item.keyTakeaways),
      faq_json: JSON.stringify(item.faq),
      keywords: item.keywords.join(', '),
      schema_json_ld: JSON.stringify(schemaJsonLd),
      r2_raw_key: `raw/${item.channel_id}/${item.id}.json`,
      r2_transcript_key: `transcripts/${item.id}.txt`,
      transcript_source: 'auto',
      needs_enrich: 0,
      created_at: item.published_at,
      updated_at: item.published_at,
    };
  });
}

/**
 * In-memory Cloudflare D1 + KV + R2 simulation strictly for local AI Studio preview
 * and automated integration tests (never bundled into Cloudflare Workers runtime).
 */
export function createLocalCloudflareBindings(options?: {
  siteUrl?: string;
  seed?: boolean;
  startEmptySchema?: boolean;
}): {
  DB: D1Database;
  KV: KVNamespace;
  R2: R2Bucket;
} {
  const siteUrl = options?.siteUrl ?? 'http://localhost:3000';
  const videos = new Map<string, StoredVideoRow>();
  const channels = new Map<string, StoredChannelRow>();
  const jobs = new Map<string, StoredJobRow>();
  const kvStore = new Map<string, string>();
  const r2Store = new Map<string, { data: Uint8Array; contentType: string; etag: string }>();
  const existingTables = new Set<string>(
    options?.startEmptySchema
      ? []
      : [
          'channels',
          'ingest_jobs',
          'videos',
          'videos_fts',
          'entities',
          'knowledge_atoms',
          'content_entity_links',
          'satellite_briefs',
          'satellite_targets',
          'transcript_versions',
          'transcript_segments',
          'segments_fts',
          'atom_evidence',
          'rejected_claims',
          'article_revisions',
          'research_documents',
        ],
  );

  const assertTableExists = (tableName: string) => {
    if (!existingTables.has(tableName)) {
      throw new Error(`D1_ERROR: no such table: ${tableName}: SQLITE_ERROR`);
    }
  };

  const knowledgeStore = createKnowledgePreviewStore({
    siteUrl,
    seed: options?.seed !== false && !options?.startEmptySchema,
    assertTableExists,
  });
  const transcriptStore = createTranscriptPreviewStore({ assertTableExists });
  const articleStore = createArticlePreviewStore({ assertTableExists });
  const researchStore = createResearchPreviewStore({ assertTableExists });

  if (options?.seed !== false && !options?.startEmptySchema) {
    const now = '2026-12-18T02:00:00Z';
    channels.set('UC_YTSEOGEP_DEMO_00001', {
      id: 'UC_YTSEOGEP_DEMO_00001',
      handle: '@cloudflare-edge-vn',
      name: 'Cloudflare Edge & SEO Engineering',
      url: 'https://www.youtube.com/@cloudflare-edge-vn',
      auto_sync: 1,
      last_synced_at: now,
      created_at: '2026-11-01T00:00:00Z',
      updated_at: now,
    });
    channels.set('UC_YTSEOGEP_DEMO_00002', {
      id: 'UC_YTSEOGEP_DEMO_00002',
      handle: '@tri-thuc-so-vn',
      name: 'Kho Tri Thức & Sức Khỏe',
      url: 'https://www.youtube.com/@tri-thuc-so-vn',
      auto_sync: 1,
      last_synced_at: now,
      created_at: '2026-11-10T00:00:00Z',
      updated_at: now,
    });
    jobs.set('job_seed_sync_01', {
      id: 'job_seed_sync_01',
      input_type: 'channel',
      target_url: 'https://www.youtube.com/@cloudflare-edge-vn',
      status: 'completed',
      total_videos: 4,
      processed_videos: 4,
      failed_videos: 0,
      error_log: null,
      created_at: now,
      updated_at: now,
    });
    for (const v of createSeedVideos(siteUrl)) {
      videos.set(v.id, v);
    }
  }

  function filterVideos(sql: string, params: unknown[]): StoredVideoRow[] {
    let list = Array.from(videos.values());
    let paramIndex = 0;

    if (sql.includes('videos_fts MATCH ?')) {
      assertTableExists('videos_fts');
      const rawMatch = String(params[paramIndex++] ?? '');
      const tokens = rawMatch
        .replace(/["*]/g, ' ')
        .split(/\s+/)
        .map((t) => normalizeVietnamese(t.trim()))
        .filter(Boolean);
      if (tokens.length > 0) {
        list = list.filter((row) => {
          const haystack = normalizeVietnamese(
            [
              row.title,
              row.seo_title,
              row.tldr_summary ?? '',
              row.keywords ?? '',
              row.speaker ?? '',
              row.category ?? '',
            ].join(' '),
          );
          return tokens.every((tok) => haystack.includes(tok));
        });
      }
    }

    const inMatch = sql.match(/id IN \(([^)]+)\)/);
    if (inMatch) {
      const count = inMatch[1].split(',').length;
      const idSet = new Set(
        params.slice(paramIndex, paramIndex + count).map((x) => String(x)),
      );
      paramIndex += count;
      list = list.filter((row) => idSet.has(row.id));
    }

    if (sql.includes('channel_id = ?')) {
      const chId = String(params[paramIndex++]);
      list = list.filter((row) => row.channel_id === chId);
    }
    if (sql.includes('speaker = ?')) {
      const sp = String(params[paramIndex++]);
      list = list.filter((row) => row.speaker === sp);
    }
    if (sql.includes('category = ?')) {
      const cat = String(params[paramIndex++]);
      list = list.filter((row) => row.category === cat);
    }

    list.sort((a, b) =>
      String(b.published_at ?? b.created_at).localeCompare(
        String(a.published_at ?? a.created_at),
      ),
    );
    return list;
  }

  const DB = {
    prepare(sql: string) {
      const executeStatement = (params: unknown[]) => ({
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          if (sql.includes('FROM sqlite_master')) {
            const count = params.filter((name) => existingTables.has(String(name))).length;
            return { total: count } as unknown as T;
          }
          if (sql.includes('SELECT COUNT(*) AS total')) {
            assertTableExists('videos');
            const matched = filterVideos(sql, params);
            return { total: matched.length } as unknown as T;
          }
          if (sql.includes('FROM videos WHERE id = ?')) {
            assertTableExists('videos');
            return (videos.get(String(params[0])) ?? null) as unknown as T | null;
          }
          if (sql.includes('FROM videos WHERE slug = ?')) {
            assertTableExists('videos');
            const slug = String(params[0]);
            const found =
              Array.from(videos.values()).find((v) => v.slug === slug) ?? null;
            return found as unknown as T | null;
          }
          if (sql.includes('FROM ingest_jobs WHERE id = ?')) {
            assertTableExists('ingest_jobs');
            return (jobs.get(String(params[0])) ?? null) as unknown as T | null;
          }
          if (sql.includes('FROM channels WHERE id = ?')) {
            assertTableExists('channels');
            return (channels.get(String(params[0])) ?? null) as unknown as T | null;
          }
          const rsFirst = researchStore.first(sql, params);
          if (rsFirst !== undefined) {
            return rsFirst as unknown as T | null;
          }
          const kgFirst = knowledgeStore.first(sql, params);
          if (kgFirst !== undefined) {
            return kgFirst as unknown as T | null;
          }
          const trFirst = transcriptStore.first(sql, params);
          if (trFirst !== undefined) {
            return trFirst as unknown as T | null;
          }
          const artFirst = articleStore.first(sql, params);
          if (artFirst !== undefined) {
            return artFirst as unknown as T | null;
          }
          return null;
        },

        async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
          if (sql.includes('SELECT COUNT(*) AS total') && sql.includes('FROM videos')) {
            assertTableExists('videos');
            const matched = filterVideos(sql, params);
            return { results: [{ total: matched.length }] as unknown as T[] };
          }
          if (sql.includes('FROM videos')) {
            assertTableExists('videos');
            if (sql.includes('WHERE needs_enrich = 1')) {
              const limit = Number(params[0] ?? 5);
              const pending = Array.from(videos.values())
                .filter((row) => Number(row.needs_enrich ?? 0) === 1)
                .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
                .slice(0, limit);
              return { results: pending as unknown as T[] };
            }
            const hasOffset = sql.includes('LIMIT ? OFFSET ?');
            const filterParams = hasOffset
              ? params.slice(0, -2)
              : sql.includes('LIMIT ?')
                ? params.slice(0, -1)
                : params;
            const matched = filterVideos(sql, filterParams);
            if (hasOffset) {
              const limit = Number(params[params.length - 2] ?? 20);
              const offset = Number(params[params.length - 1] ?? 0);
              return { results: matched.slice(offset, offset + limit) as unknown as T[] };
            }
            if (sql.includes('LIMIT ?')) {
              const limit = Number(params[params.length - 1] ?? 500);
              return { results: matched.slice(0, limit) as unknown as T[] };
            }
            return { results: matched as unknown as T[] };
          }
          if (sql.includes('FROM channels')) {
            assertTableExists('channels');
            let list = Array.from(channels.values());
            if (sql.includes('auto_sync = 1')) {
              list = list.filter((c) => c.auto_sync === 1);
            }
            return { results: list as unknown as T[] };
          }
          if (sql.includes('FROM ingest_jobs')) {
            assertTableExists('ingest_jobs');
            const limit = Number(params[0] ?? 20);
            const list = Array.from(jobs.values())
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .slice(0, limit);
            return { results: list as unknown as T[] };
          }
          const rsAll = researchStore.all(sql, params);
          if (rsAll !== undefined) {
            return { results: rsAll as unknown as T[] };
          }
          const kgAll = knowledgeStore.all(sql, params);
          if (kgAll !== undefined) {
            return { results: kgAll as unknown as T[] };
          }
          const trAll = transcriptStore.all(sql, params);
          if (trAll !== undefined) {
            return { results: trAll as unknown as T[] };
          }
          const artAll = articleStore.all(sql, params);
          if (artAll !== undefined) {
            return { results: artAll as unknown as T[] };
          }
          return { results: [] };
        },

        async run() {
          const trimmedSql = sql.trim();
          const createTableMatch = trimmedSql.match(
            /^CREATE\s+(?:VIRTUAL\s+)?TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/i,
          );
          if (createTableMatch) {
            existingTables.add(createTableMatch[1]);
            return { success: true, meta: { changes: 0 } };
          }
          if (/^CREATE\s+(?:INDEX|TRIGGER)\s+IF\s+NOT\s+EXISTS/i.test(trimmedSql)) {
            return { success: true, meta: { changes: 0 } };
          }
          if (/^ALTER\s+TABLE\s+/i.test(trimmedSql)) {
            return { success: true, meta: { changes: 0 } };
          }
          if (sql.startsWith('UPDATE videos SET r2_transcript_key = ?')) {
            const target = videos.get(String(params[3]));
            if (target) {
              target.r2_transcript_key = String(params[0]);
              target.transcript_source = String(params[1]);
              target.needs_enrich = 1;
              target.updated_at = String(params[2]);
            }
            return { success: true, meta: { changes: target ? 1 : 0 } };
          }
          if (sql.startsWith('UPDATE videos SET needs_enrich = 0')) {
            const target = videos.get(String(params[1]));
            if (target) {
              target.needs_enrich = 0;
              target.updated_at = String(params[0]);
            }
            return { success: true, meta: { changes: target ? 1 : 0 } };
          }
          if (sql.startsWith('UPDATE videos SET channel_id = COALESCE')) {
            const target = videos.get(String(params[8]));
            if (target) {
              if (params[0] != null) target.channel_id = String(params[0]);
              target.title = String(params[1]);
              if (params[2] != null) target.published_at = String(params[2]);
              if (params[3] != null) target.duration_iso = String(params[3]);
              if (params[4] != null) target.thumbnail_url = String(params[4]);
              if (params[5] != null) target.r2_raw_key = String(params[5]);
              if (params[6] != null) target.r2_transcript_key = String(params[6]);
              target.updated_at = String(params[7]);
            }
            return { success: true, meta: { changes: target ? 1 : 0 } };
          }
          if (sql.startsWith('INSERT INTO videos')) {
            assertTableExists('videos');
            const prev = videos.get(String(params[0]));
            const row: StoredVideoRow = {
              id: String(params[0]),
              channel_id: (params[1] as string | null) ?? null,
              slug: String(params[2]),
              title: String(params[3]),
              seo_title: String(params[4]),
              meta_description: (params[5] as string | null) ?? null,
              speaker: (params[6] as string | null) ?? null,
              category: (params[7] as string | null) ?? null,
              published_at: (params[8] as string | null) ?? null,
              duration_iso: (params[9] as string | null) ?? null,
              youtube_url: String(params[10]),
              embed_url: String(params[11]),
              thumbnail_url: (params[12] as string | null) ?? null,
              tldr_summary: (params[13] as string | null) ?? null,
              entities_json: (params[14] as string | null) ?? null,
              timeline_json: (params[15] as string | null) ?? null,
              key_takeaways_json: (params[16] as string | null) ?? null,
              faq_json: (params[17] as string | null) ?? null,
              keywords: (params[18] as string | null) ?? null,
              schema_json_ld: (params[19] as string | null) ?? null,
              r2_raw_key: (params[20] as string | null) ?? null,
              r2_transcript_key: (params[21] as string | null) ?? null,
              transcript_source: prev?.transcript_source ?? 'auto',
              needs_enrich: prev?.needs_enrich ?? 0,
              created_at: prev?.created_at ?? String(params[22]),
              updated_at: String(params[23]),
            };
            videos.set(row.id, row);
            return { success: true, meta: { changes: 1 } };
          }

          if (sql.startsWith('DELETE FROM videos WHERE id = ?')) {
            const deleted = videos.delete(String(params[0]));
            return { success: true, meta: { changes: deleted ? 1 : 0 } };
          }

          if (sql.startsWith('INSERT INTO channels')) {
            const id = String(params[0]);
            const prev = channels.get(id);
            channels.set(id, {
              id,
              handle: String(params[1]),
              name: String(params[2]),
              url: String(params[3]),
              auto_sync: Number(params[4] ?? 1),
              last_synced_at: prev?.last_synced_at ?? null,
              created_at: prev?.created_at ?? String(params[5]),
              updated_at: String(params[6]),
            });
            return { success: true, meta: { changes: 1 } };
          }

          if (sql.startsWith('UPDATE channels SET last_synced_at')) {
            const existing = channels.get(String(params[2]));
            if (existing) {
              existing.last_synced_at = String(params[0]);
              existing.updated_at = String(params[1]);
            }
            return { success: true, meta: { changes: existing ? 1 : 0 } };
          }

          if (sql.startsWith('INSERT INTO ingest_jobs')) {
            const id = String(params[0]);
            jobs.set(id, {
              id,
              input_type: String(params[1]),
              target_url: String(params[2]),
              status: String(params[3]),
              total_videos: Number(params[4] ?? 0),
              processed_videos: 0,
              failed_videos: 0,
              error_log: null,
              created_at: String(params[5]),
              updated_at: String(params[6]),
            });
            return { success: true, meta: { changes: 1 } };
          }

          if (sql.startsWith('UPDATE ingest_jobs SET processed_videos')) {
            const id = String(params[10]);
            const job = jobs.get(id);
            if (job) {
              job.processed_videos += Number(params[0] ?? 0);
              job.failed_videos += Number(params[1] ?? 0);
              const note = params[2] as string | null;
              if (note) {
                job.error_log = job.error_log ? `${job.error_log}\n${note}` : note;
              }
              if (job.processed_videos + job.failed_videos >= job.total_videos) {
                job.status =
                  job.processed_videos === 0 && job.failed_videos > 0
                    ? 'failed'
                    : 'completed';
              } else {
                job.status = 'processing';
              }
              job.updated_at = String(params[9]);
            }
            return { success: true, meta: { changes: job ? 1 : 0 } };
          }

          if (sql.startsWith('UPDATE ingest_jobs SET status')) {
            const job = jobs.get(String(params[3]));
            if (job) {
              job.status = String(params[0]);
              if (params[1]) job.error_log = String(params[1]);
              job.updated_at = String(params[2]);
            }
            return { success: true, meta: { changes: job ? 1 : 0 } };
          }

          const rsRun = researchStore.run(sql, params);
          if (rsRun !== undefined) {
            return rsRun;
          }
          const kgRun = knowledgeStore.run(sql, params);
          if (kgRun !== undefined) {
            return kgRun;
          }
          const trRun = transcriptStore.run(sql, params);
          if (trRun !== undefined) {
            return trRun;
          }
          const artRun = articleStore.run(sql, params);
          if (artRun !== undefined) {
            return artRun;
          }

          return { success: true, meta: { changes: 0 } };
        },
      });

      return {
        __sql: sql,
        bind: (...params: unknown[]) => ({
          __sql: sql,
          ...executeStatement(params),
        }),
        first: <T = Record<string, unknown>>() => executeStatement([]).first<T>(),
        all: <T = Record<string, unknown>>() => executeStatement([]).all<T>(),
        run: () => executeStatement([]).run(),
      };
    },
    async batch(
      statements: Array<{
        __sql?: string;
        all: () => Promise<{ results: unknown[] }>;
        first?: () => Promise<unknown>;
        run?: () => Promise<{ success: boolean; meta: { changes: number } }>;
      }>,
    ) {
      const output: Array<{ results: unknown[]; success?: boolean }> = [];
      for (const stmt of statements) {
        const trimmed = (stmt.__sql ?? '').trim().toUpperCase();
        if (
          (trimmed.startsWith('INSERT') ||
            trimmed.startsWith('UPDATE') ||
            trimmed.startsWith('DELETE') ||
            trimmed.startsWith('CREATE') ||
            trimmed.startsWith('ALTER')) &&
          typeof stmt.run === 'function'
        ) {
          const ran = await stmt.run();
          output.push({ results: [], success: ran.success });
        } else {
          const res = await stmt.all();
          if (res.results.length === 0 && typeof stmt.first === 'function') {
            const single = await stmt.first();
            output.push({ results: single ? [single] : [] });
          } else {
            output.push(res);
          }
        }
      }
      return output;
    },
  } as unknown as D1Database;

  const KV = {
    async get(key: string, type?: 'text' | 'json') {
      const value = kvStore.get(key) ?? null;
      if (value === null) return null;
      if (type === 'json') {
        try {
          return JSON.parse(value);
        } catch {
          return null;
        }
      }
      return value;
    },
    async put(key: string, value: string) {
      kvStore.set(key, value);
    },
    async delete(key: string) {
      kvStore.delete(key);
    },
  } as unknown as KVNamespace;

  const R2 = {
    async put(
      key: string,
      value: string | ArrayBuffer | Uint8Array,
      opts?: { httpMetadata?: { contentType?: string } },
    ) {
      let bytes: Uint8Array;
      if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof Uint8Array) {
        bytes = value;
      } else {
        bytes = new Uint8Array(value);
      }
      r2Store.set(key, {
        data: bytes,
        contentType: opts?.httpMetadata?.contentType ?? 'application/octet-stream',
        etag: `"${key.length}-${bytes.byteLength}"`,
      });
      return null;
    },
    async get(key: string) {
      const entry = r2Store.get(key);
      if (!entry) return null;
      return {
        body: new Uint8Array(entry.data),
        size: entry.data.byteLength,
        httpEtag: entry.etag,
        writeHttpMetadata(headers: Headers) {
          headers.set('Content-Type', entry.contentType);
        },
        async text() {
          return new TextDecoder().decode(entry.data);
        },
        async arrayBuffer() {
          return entry.data.slice().buffer;
        },
      };
    },
  } as unknown as R2Bucket;

  return { DB, KV, R2 };
}
