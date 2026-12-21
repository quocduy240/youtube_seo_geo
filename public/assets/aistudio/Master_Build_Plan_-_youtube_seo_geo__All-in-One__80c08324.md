# MASTER BUILD PLAN: `youtube_seo_geo` (ALL-IN-ONE FOR GOOGLE AI STUDIO)

> **Repo:** `https://github.com/quocduy240/youtube_seo_geo.git` **Kiến trúc:** Fullstack · DevOps · Clean Architecture · Modular Monolith **Hạ tầng:** Cloudflare Workers (Hono) + D1 (SQLite/FTS5) + R2 + KV + Queues + Cron Triggers + Pages **Quản trị viên duy nhất:** `quocduy240@gmail.com` **Mục tiêu:** Biến `youtube_seo_geo` thành **Master Knowledge Hub** chuẩn SEO/GEO & Deterministic SVG, bóc tách video/livestream YouTube (VD: `@clb100`) thành `entities` và `knowledge_atoms` để xuất nguyên liệu sạch cho các **webapp vệ tinh** (giáo dục sức khỏe, thực dưỡng, dược thảo, canh dưỡng sinh, trợ phương phòng bệnh chủ động).

---

## 0. QUY TẮC BẮT BUỘC CHO GOOGLE AI STUDIO (SYSTEM RULES)

1. **Tạo đúng cây thư mục & file đầy đủ:** Không viết tắt, không dùng `// ... rest of code`.
2. **Zero-LLM Runtime:** Các route công khai và truy xuất dữ liệu chạy 100% mã thuần xác định. AI (`GEMINI_API_KEY`) chỉ được gọi trong **Queue Consumer / Cron Triggers** hoặc route quản trị có giới hạn hạn mức (`AI_DAILY_LIMIT`).
3. **Cloudflare D1 SQL thuần sạch 100%:**
   * Tuyệt đối **KHÔNG** dùng chú thích `--` trong file `.sql`.
   * Tuyệt đối **KHÔNG** dùng CTE (`WITH ... AS (...)`).
   * Luôn dùng `env.DB.prepare(sql).bind(...params)`.
4. **Rào chắn YMYL & E-E-A-T:** Mọi nội dung/export về sức khỏe phải tự động lọc bỏ khẳng định chữa bệnh tuyệt đối và gắn `STANDARD_HEALTH_DISCLAIMER`.
5. **Ngưỡng Refactor Gate:** `.tsx <= 600 dòng`, Worker Route `.ts <= 500 dòng`, Utility/Repository `.ts <= 400 dòng`.
6. **Bảo mật:** Khóa quyền quản trị/ingest/export duy nhất cho `quocduy240@gmail.com`. Không lộ `GEMINI_API_KEY`, `ADMIN_TOKEN`, `SESSION_SECRET` xuống frontend.

---

## 1. CÂY THƯ MỤC DỰ ÁN CHUẨN (CLEAN ARCHITECTURE + MODULAR MONOLITH)

```text
youtube_seo_geo/
├── .github/
│   └── workflows/
│       └── deploy.yml                       # CI/CD tự động check SQL, migrate D1 & deploy Cloudflare
├── migrations/
│   ├── 0001_initial_schema.sql              # Bảng channels, ingest_jobs, videos, videos_fts
│   └── 0002_knowledge_graph_geo.sql         # Bảng entities, knowledge_atoms, content_entity_links, satellite_briefs
├── src/
│   ├── index.ts                             # Entrypoint Hono API + Queue Consumer + Cron Handler
│   ├── core/
│   │   ├── config.ts                        # Hằng số ADMIN_EMAIL, DISCLAIMER, AI_DAILY_LIMIT
│   │   ├── types.ts                         # Cloudflare Env bindings
│   │   └── geoTypes.ts                      # Domain Types: EntityRecord, KnowledgeAtom, SatelliteBriefPayload
│   ├── middleware/
│   │   └── adminAuth.ts                     # Khóa quyền duy nhất quocduy240@gmail.com (CF Access / Bearer)
│   └── modules/
│       ├── knowledge/
│       │   ├── domain/
│       │   │   └── ymylGuard.ts             # Lọc khẳng định chữa bệnh 100%, slugify tiếng Việt
│       │   ├── application/
│       │   │   └── geoSchemaBuilder.ts      # Sinh JSON-LD @graph & /llms.txt, /llms-full.txt
│       │   └── infrastructure/
│       │       ├── knowledgeRepository.ts   # CRUD D1 thuần cho entities, atoms, links
│       │       └── geminiAtomExtractor.ts   # Gọi Gemini 2.5 Flash structured JSON trong Queue
│       ├── ingest/
│       │   └── queueConsumer.ts             # Xử lý từng video ngầm (YouTube -> R2 -> Gemini -> D1 -> KV)
│       ├── svg-renderer/
│       │   └── templates.ts                 # Render 4 mẫu SVG tất định (chống XSS, escape XML)
│       └── export/
│           ├── exportStrategy.ts            # Strategy Pattern interface
│           ├── sqlD1Strategy.ts             # Xuất SQL seed (không --, không WITH)
│           ├── kvBulkStrategy.ts            # Xuất JSON bulk cho wrangler kv bulk put
│           └── satelliteBriefMdStrategy.ts  # Xuất Markdown hoàn chỉnh cho AI trên web vệ tinh
├── wrangler.toml
├── package.json
├── tsconfig.json
└── README.md
```

---

## 2. CẤU HÌNH HẠ TẦNG & DEVOPS

### `wrangler.toml`

```toml
name = "youtube-seo-geo"
main = "src/index.ts"
compatibility_date = "2026-01-01"
compatibility_flags = ["nodejs_compat"]

[vars]
ADMIN_EMAIL = "quocduy240@gmail.com"
AI_DAILY_LIMIT = "200"

[[d1_databases]]
binding = "DB"
database_name = "yt_seo_db"
database_id = "<YOUR_D1_DATABASE_ID>"
migrations_dir = "migrations"

[[kv_namespaces]]
binding = "CACHE_KV"
id = "<YOUR_KV_NAMESPACE_ID>"

[[r2_buckets]]
binding = "STORAGE_R2"
bucket_name = "yt-seo-storage"

[[queues.producers]]
binding = "INGEST_QUEUE"
queue = "youtube-ingest-queue"

[[queues.consumers]]
queue = "youtube-ingest-queue"
max_batch_size = 5
max_batch_timeout = 10

[triggers]
crons = ["0 3 * * 1"]
```

### `package.json`

```json
{
  "name": "youtube-seo-geo",
  "private": true,
  "version": "2.0.0",
  "type": "module",
  "scripts": {
    "dev": "wrangler dev",
    "lint": "tsc --noEmit",
    "build": "wrangler deploy --dry-run --outdir=dist",
    "deploy": "wrangler deploy",
    "db:migrate:local": "wrangler d1 migrations apply yt_seo_db --local",
    "db:migrate:remote": "wrangler d1 migrations apply yt_seo_db --remote"
  },
  "dependencies": {
    "hono": "^4.7.0",
    "zod": "^3.24.0"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20250101.0",
    "typescript": "^5.7.0",
    "wrangler": "^3.105.0"
  }
}
```

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["@cloudflare/workers-types"]
  },
  "include": ["src/**/*.ts"]
}
```

### `.github/workflows/deploy.yml`

```yaml
name: CI/CD Deploy Cloudflare Workers

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - name: Check SQL purity (no -- and no WITH)
        run: |
          if grep -rnE "(--|^\s*WITH\s+)" migrations/*.sql; then
            echo "ERROR: SQL migration contains '--' or CTE 'WITH'"
            exit 1
          fi
      - run: npm run lint
      - run: npm run build
      - name: Apply D1 Migrations
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: d1 migrations apply yt_seo_db --remote
      - name: Deploy Worker
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: deploy
```

---

## 3. MIGRATIONS CLOUDFLARE D1 (SQL THUẦN)

### `migrations/0001_initial_schema.sql`

```sql
CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT,
    last_synced_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ingest_jobs (
    id TEXT PRIMARY KEY,
    input_type TEXT NOT NULL,
    target_url TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    total_videos INTEGER DEFAULT 0,
    processed_videos INTEGER DEFAULT 0,
    failed_videos INTEGER DEFAULT 0,
    error_log TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    channel_id TEXT,
    slug TEXT UNIQUE NOT NULL,
    original_title TEXT NOT NULL,
    seo_title TEXT NOT NULL,
    meta_description TEXT,
    speaker TEXT,
    category TEXT,
    published_at TEXT,
    duration_iso TEXT,
    youtube_url TEXT NOT NULL,
    embed_url TEXT NOT NULL,
    thumbnail_url TEXT,
    summary TEXT,
    timeline_json TEXT,
    key_takeaways_json TEXT,
    faq_json TEXT,
    schema_json_ld TEXT,
    r2_transcript_key TEXT,
    r2_raw_key TEXT,
    status TEXT DEFAULT 'indexed',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (channel_id) REFERENCES channels(id)
);

CREATE INDEX IF NOT EXISTS idx_videos_slug ON videos(slug);
CREATE INDEX IF NOT EXISTS idx_videos_speaker ON videos(speaker);
CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category);
```

### `migrations/0002_knowledge_graph_geo.sql`

```sql
CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    canonical_name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    bluf_definition TEXT NOT NULL,
    yin_yang_balance TEXT,
    usage_context TEXT,
    safety_note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(entity_type);
CREATE INDEX IF NOT EXISTS idx_entities_slug ON entities(slug);

CREATE TABLE IF NOT EXISTS knowledge_atoms (
    id TEXT PRIMARY KEY,
    video_id TEXT NOT NULL,
    timestamp_start TEXT,
    timestamp_end TEXT,
    intent_cluster TEXT NOT NULL,
    awareness_stage TEXT NOT NULL,
    problem_statement TEXT NOT NULL,
    bluf_answer TEXT NOT NULL,
    core_insight TEXT NOT NULL,
    actionable_steps_json TEXT,
    quote_verbatim TEXT,
    speaker_name TEXT,
    disclaimer_required INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_atoms_video ON knowledge_atoms(video_id);
CREATE INDEX IF NOT EXISTS idx_atoms_intent ON knowledge_atoms(intent_cluster);
CREATE INDEX IF NOT EXISTS idx_atoms_stage ON knowledge_atoms(awareness_stage);

CREATE TABLE IF NOT EXISTS content_entity_links (
    atom_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    relation_type TEXT NOT NULL,
    PRIMARY KEY (atom_id, entity_id, relation_type),
    FOREIGN KEY (atom_id) REFERENCES knowledge_atoms(id) ON DELETE CASCADE,
    FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_links_entity ON content_entity_links(entity_id);
CREATE INDEX IF NOT EXISTS idx_links_relation ON content_entity_links(relation_type);

CREATE TABLE IF NOT EXISTS satellite_briefs (
    id TEXT PRIMARY KEY,
    target_site TEXT NOT NULL,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    primary_entity_id TEXT,
    awareness_stage TEXT NOT NULL,
    atom_ids_json TEXT NOT NULL,
    bluf_summary TEXT NOT NULL,
    seo_meta_json TEXT,
    svg_template_id TEXT,
    r2_markdown_key TEXT,
    status TEXT DEFAULT 'draft',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (primary_entity_id) REFERENCES entities(id)
);

CREATE INDEX IF NOT EXISTS idx_briefs_site ON satellite_briefs(target_site);
CREATE INDEX IF NOT EXISTS idx_briefs_status ON satellite_briefs(status);
```

---

## 4. MÃ NGUỒN CỐT LÕI (CORE & MODULES)

### `src/core/config.ts`

```typescript
export const DEFAULT_ADMIN_EMAIL = 'quocduy240@gmail.com';
export const STANDARD_HEALTH_DISCLAIMER =
  'Nội dung mang tính giáo dục về lối sống thuận tự nhiên và thực dưỡng hiện đại, không thay thế chẩn đoán hay chỉ định điều trị từ bác sĩ chuyên khoa.';
```

### `src/core/types.ts`

```typescript
export interface IngestQueueMessage {
  jobId: string;
  videoId: string;
  channelId?: string;
  title?: string;
  description?: string;
  speakerHint?: string;
}

export interface Env {
  DB: D1Database;
  CACHE_KV: KVNamespace;
  STORAGE_R2: R2Bucket;
  INGEST_QUEUE: Queue<IngestQueueMessage>;
  ADMIN_EMAIL: string;
  AI_DAILY_LIMIT: string;
  GEMINI_API_KEY?: string;
  YOUTUBE_API_KEY?: string;
  ADMIN_TOKEN?: string;
}
```

### `src/core/geoTypes.ts`

```typescript
export type EntityType = 'herb' | 'remedy' | 'condition' | 'habit' | 'speaker';
export type IntentCluster =
  | 'giao-duc-nhan-thuc'
  | 'thay-doi-thoi-quen'
  | 'huong-dan-thuc-hanh'
  | 'dung-tro-phuong';
export type AwarenessStage = 'unaware' | 'problem_aware' | 'solution_aware' | 'product_aware';
export type RelationType =
  | 'explains_cause'
  | 'recommends_remedy'
  | 'warns_against'
  | 'changes_habit';

export interface EntityRecord {
  id: string;
  entity_type: EntityType;
  canonical_name: string;
  slug: string;
  bluf_definition: string;
  yin_yang_balance?: string;
  usage_context?: string;
  safety_note?: string;
}

export interface KnowledgeAtom {
  id: string;
  video_id: string;
  timestamp_start?: string;
  timestamp_end?: string;
  intent_cluster: IntentCluster;
  awareness_stage: AwarenessStage;
  problem_statement: string;
  bluf_answer: string;
  core_insight: string;
  actionable_steps: string[];
  quote_verbatim?: string;
  speaker_name?: string;
  disclaimer_required: boolean;
}
```

### `src/middleware/adminAuth.ts`

```typescript
import type { Context, Next } from 'hono';
import type { Env } from '../core/types';
import { DEFAULT_ADMIN_EMAIL } from '../core/config';

export async function requireAdmin(c: Context<{ Bindings: Env }>, next: Next): Promise<Response | void> {
  const allowedEmail = (c.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).toLowerCase();
  const cfEmail = c.req.header('cf-access-authenticated-user-email')?.toLowerCase();
  const adminEmailHeader = c.req.header('x-admin-email')?.toLowerCase();
  const authHeader = c.req.header('authorization');
  const bearerValid = Boolean(
    c.env.ADMIN_TOKEN && authHeader === `Bearer ${c.env.ADMIN_TOKEN}`
  );

  if (cfEmail === allowedEmail || (bearerValid && adminEmailHeader === allowedEmail)) {
    await next();
    return;
  }

  return c.json({ ok: false, error: 'Unauthorized: Admin access only' }, 401);
}
```

### `src/modules/knowledge/domain/ymylGuard.ts`

```typescript
const FORBIDDEN_CLAIMS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /chữa khỏi\s*100%/gi, replacement: 'hỗ trợ cơ thể lập lại quân bình' },
  { pattern: /chữa dứt điểm/gi, replacement: 'hỗ trợ cải thiện tự nhiên' },
  { pattern: /trị khỏi hoàn toàn/gi, replacement: 'hỗ trợ phòng ngừa và chăm sóc' },
  { pattern: /cam kết hết bệnh/gi, replacement: 'đồng hành cải thiện lối sống' },
  { pattern: /thay thế thuốc tây/gi, replacement: 'tham khảo ý kiến bác sĩ khi kết hợp' },
];

export function sanitizeYmylText(input: string): string {
  let clean = input.trim();
  for (const rule of FORBIDDEN_CLAIMS) {
    clean = clean.replace(rule.pattern, rule.replacement);
  }
  return clean;
}

export function slugifyVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
}
```

### `src/modules/knowledge/infrastructure/knowledgeRepository.ts`

```typescript
import type { EntityRecord, KnowledgeAtom, RelationType } from '../../../core/geoTypes';

export class KnowledgeRepository {
  constructor(private readonly db: D1Database) {}

  async upsertEntity(entity: EntityRecord): Promise<void> {
    const sql =
      'INSERT INTO entities (id, entity_type, canonical_name, slug, bluf_definition, yin_yang_balance, usage_context, safety_note, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ' +
      'ON CONFLICT(id) DO UPDATE SET ' +
      'canonical_name = excluded.canonical_name, bluf_definition = excluded.bluf_definition, ' +
      'yin_yang_balance = excluded.yin_yang_balance, usage_context = excluded.usage_context, ' +
      'safety_note = excluded.safety_note, updated_at = CURRENT_TIMESTAMP';
    await this.db
      .prepare(sql)
      .bind(
        entity.id,
        entity.entity_type,
        entity.canonical_name,
        entity.slug,
        entity.bluf_definition,
        entity.yin_yang_balance ?? null,
        entity.usage_context ?? null,
        entity.safety_note ?? null
      )
      .run();
  }

  async upsertKnowledgeAtom(atom: KnowledgeAtom): Promise<void> {
    const sql =
      'INSERT INTO knowledge_atoms (id, video_id, timestamp_start, timestamp_end, intent_cluster, awareness_stage, problem_statement, bluf_answer, core_insight, actionable_steps_json, quote_verbatim, speaker_name, disclaimer_required) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET ' +
      'intent_cluster = excluded.intent_cluster, awareness_stage = excluded.awareness_stage, ' +
      'problem_statement = excluded.problem_statement, bluf_answer = excluded.bluf_answer, ' +
      'core_insight = excluded.core_insight, actionable_steps_json = excluded.actionable_steps_json, ' +
      'quote_verbatim = excluded.quote_verbatim, speaker_name = excluded.speaker_name';
    await this.db
      .prepare(sql)
      .bind(
        atom.id,
        atom.video_id,
        atom.timestamp_start ?? null,
        atom.timestamp_end ?? null,
        atom.intent_cluster,
        atom.awareness_stage,
        atom.problem_statement,
        atom.bluf_answer,
        atom.core_insight,
        JSON.stringify(atom.actionable_steps),
        atom.quote_verbatim ?? null,
        atom.speaker_name ?? null,
        atom.disclaimer_required ? 1 : 0
      )
      .run();
  }

  async linkAtomEntity(atomId: string, entityId: string, relationType: RelationType): Promise<void> {
    const sql =
      'INSERT OR IGNORE INTO content_entity_links (atom_id, entity_id, relation_type) VALUES (?, ?, ?)';
    await this.db.prepare(sql).bind(atomId, entityId, relationType).run();
  }
}
```

### `src/modules/knowledge/infrastructure/geminiAtomExtractor.ts`

```typescript
import type { EntityRecord, KnowledgeAtom, RelationType } from '../../../core/geoTypes';
import { sanitizeYmylText, slugifyVietnamese } from '../domain/ymylGuard';

export interface ExtractionResult {
  entities: EntityRecord[];
  atoms: KnowledgeAtom[];
  links: Array<{ atom_id: string; entity_id: string; relation_type: RelationType }>;
}

export class GeminiAtomExtractor {
  constructor(private readonly apiKey: string) {}

  async extractFromContent(params: {
    videoId: string;
    title: string;
    transcriptOrDescription: string;
    speakerHint?: string;
  }): Promise<ExtractionResult> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${this.apiKey}`;
    const prompt = [
      'Phân tích video Sức khỏe & Thực dưỡng hiện đại chuẩn GEO. Trả về JSON thuần:',
      '{"entities":[{"canonical_name":"","entity_type":"herb|remedy|condition|habit|speaker","bluf_definition":"","yin_yang_balance":"","safety_note":""}],"atoms":[{"timestamp_start":"00:00","timestamp_end":"05:00","intent_cluster":"giao-duc-nhan-thuc|thay-doi-thoi-quen|huong-dan-thuc-hanh|dung-tro-phuong","awareness_stage":"unaware|problem_aware|solution_aware|product_aware","problem_statement":"","bluf_answer":"","core_insight":"","actionable_steps":[""],"quote_verbatim":""}],"links":[{"atom_index":0,"entity_name":"","relation_type":"explains_cause|recommends_remedy|warns_against|changes_habit"}]}',
      `Tiêu đề: ${params.title}`,
      `Diễn giả: ${params.speakerHint ?? 'Không rõ'}`,
      `Nội dung: ${params.transcriptOrDescription.slice(0, 14000)}`,
    ].join('\n');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API failed: ${res.status}`);

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}') as {
      entities?: Array<Partial<EntityRecord>>;
      atoms?: Array<Partial<KnowledgeAtom>>;
      links?: Array<{ atom_index: number; entity_name: string; relation_type: RelationType }>;
    };

    const entities: EntityRecord[] = (parsed.entities ?? [])
      .filter((e) => Boolean(e.canonical_name))
      .map((e) => {
        const slug = slugifyVietnamese(e.canonical_name as string);
        return {
          id: slug,
          entity_type: e.entity_type ?? 'habit',
          canonical_name: sanitizeYmylText(e.canonical_name as string),
          slug,
          bluf_definition: sanitizeYmylText(e.bluf_definition ?? ''),
          yin_yang_balance: e.yin_yang_balance,
          safety_note: e.safety_note ? sanitizeYmylText(e.safety_note) : undefined,
        };
      });

    const entityIdByName = new Map(entities.map((e) => [e.canonical_name.toLowerCase(), e.id]));
    const atoms: KnowledgeAtom[] = (parsed.atoms ?? []).map((a, idx) => ({
      id: `${params.videoId}-atom-${idx + 1}`,
      video_id: params.videoId,
      timestamp_start: a.timestamp_start,
      timestamp_end: a.timestamp_end,
      intent_cluster: a.intent_cluster ?? 'giao-duc-nhan-thuc',
      awareness_stage: a.awareness_stage ?? 'problem_aware',
      problem_statement: sanitizeYmylText(a.problem_statement ?? ''),
      bluf_answer: sanitizeYmylText(a.bluf_answer ?? ''),
      core_insight: sanitizeYmylText(a.core_insight ?? ''),
      actionable_steps: (a.actionable_steps ?? []).map((s) => sanitizeYmylText(s)),
      quote_verbatim: a.quote_verbatim ? sanitizeYmylText(a.quote_verbatim) : undefined,
      speaker_name: params.speakerHint,
      disclaimer_required: true,
    }));

    const links = (parsed.links ?? [])
      .map((l) => {
        const atom = atoms[l.atom_index];
        const entityId = entityIdByName.get((l.entity_name ?? '').toLowerCase());
        if (!atom || !entityId) return null;
        return { atom_id: atom.id, entity_id: entityId, relation_type: l.relation_type };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return { entities, atoms, links };
  }
}
```

---

## 5. TRIỂN KHAI LÊN CLOUDFLARE (3 LỆNH NHANH)

Sau khi AI Studio sinh xong repo và anh push lên GitHub `quocduy240/youtube_seo_geo`:

```bash
# 1. Tạo tài nguyên Cloudflare (1 lần duy nhất)
npx wrangler d1 create yt_seo_db
npx wrangler kv namespace create CACHE_KV
npx wrangler r2 bucket create yt-seo-storage
npx wrangler queues create youtube-ingest-queue

# 2. Điền database_id và kv id vào wrangler.toml, sau đó cấu hình secrets
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ADMIN_TOKEN

# 3. Apply migration & deploy
npm run db:migrate:remote
npm run deploy
```

---

## 6. PROMPT KÈM THEO KHI IMPORT FILE NÀY VÀO GOOGLE AI STUDIO

> *"Đọc kỹ file `MASTER_BUILD_PLAN_AISTUDIO.md`. Hãy tạo đúng toàn bộ cây thư mục và viết đầy đủ nội dung từng file (`wrangler.toml`, `package.json`, `tsconfig.json`, `.github/workflows/deploy.yml`, `migrations/*.sql`, `src/core/*`, `src/middleware/*`, `src/modules/knowledge/*`, `src/modules/ingest/queueConsumer.ts`, `src/modules/export/*`, `src/modules/svg-renderer/templates.ts`, và `src/index.ts`). Không viết tắt code, tuân thủ SQL thuần D1 (không `--`, không `WITH`), và kết thúc bằng việc kiểm tra `npm run lint` + `npm run build`."*