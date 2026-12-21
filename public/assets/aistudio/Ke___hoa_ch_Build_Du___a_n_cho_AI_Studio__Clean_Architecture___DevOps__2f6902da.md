# PROJECT BUILD PLAN: YT-SEO & GEO CLOUDFLARE ENGINE

*(Fullstack · DevOps · Clean Architecture · Modular Monolith · AI-Native Codebase)*

> **Mục tiêu:** Xây dựng nền tảng Fullstack thu thập, phân tích và đóng gói tri thức từ YouTube (kênh, `/streams`, playlist, video lẻ) thành dữ liệu có cấu trúc chuẩn **SEO & GEO (Generative Engine Optimization)** trên hạ tầng **Cloudflare**. Thiết kế theo **Clean Architecture** & **Modular Monolith** để dễ nâng cấp, dễ tích hợp và **tối ưu cho AI đọc/bảo trì (AI-Friendly Codebase)**.
>
> **Bảo mật:** Khóa cứng phân quyền quản trị duy nhất cho **`quocduy240@gmail.com`** (kết hợp Cloudflare Access Zero Trust & API Middleware).

---

## 1. NGUYÊN TẮC KIẾN TRÚC & AI-FRIENDLY CODEBASE

1. **Modular Monolith (Đóng gói theo Bounded Context):**
   * Toàn bộ backend nằm trong 1 Cloudflare Worker duy nhất (deploy nhanh, chi phí 0đ–thấp, zero latency nội bộ) nhưng tách biệt rõ ràng thành các **module độc lập** (`auth`, `ingest`, `knowledge`, `seo-geo`, `export`, `analytics`).
   * Giao tiếp giữa các module chỉ thông qua **Public Interface / Use Cases**, tuyệt đối không import chéo tầng `infrastructure`.
2. **Clean Architecture (4 Tầng rõ rệt trong mỗi module):**
   * `domain/` — Entities, Value Objects, Repository Interfaces (thuần TypeScript, không phụ thuộc Cloudflare SDK).
   * `application/` — Use Cases / Services (điều phối logic nghiệp vụ).
   * `infrastructure/` — Triển khai cụ thể cho D1, R2, KV, Queues, YouTube API, Gemini API.
   * `presentation/` — Hono HTTP Routes, Zod Validators, Queue Consumers.
3. **AI-Readable Code Standards:**
   * **TypeScript Strict Mode** + **Zod Schema** làm Single Source of Truth cho cả runtime validation lẫn type inference.
   * Mỗi file một trách nhiệm (Single Responsibility), kèm **JSDoc** ngắn gọn mô tả Input/Output/Side-effect để AI agent (AI Studio, Cursor, Copilot) hiểu ngay ngữ cảnh mà không cần đọc toàn bộ repo.
   * Đặt tên nhất quán theo pattern: `<entity>.<layer>.ts` (VD: `video.entity.ts`, `ingest-channel.usecase.ts`, `d1-video.repo.ts`).

---

## 2. KIẾN TRÚC HẠ TẦNG CLOUDFLARE TOÀN DIỆN

| Thành phần Cloudflare | Vai trò trong hệ thống |
| :--- | :--- |
| **Cloudflare Pages / Workers Assets** | Host Frontend React + Vite + Tailwind (SPA) tốc độ biên. |
| **Cloudflare Workers (Hono)** | API Gateway + Modular Monolith Backend + Cron Trigger. |
| **Cloudflare D1 (SQLite + FTS5)** | Database quan hệ, tìm kiếm toàn văn tiếng Việt, metadata chuẩn SEO/GEO. |
| **Cloudflare R2 (Object Storage)** | Lưu dữ liệu nặng/bất biến: `raw/{channel}/{video}.json`, `transcripts/{video}.txt`, `exports/{job}.zip`. |
| **Cloudflare KV (Edge Cache)** | Cache phản hồi cực nhanh: `video:seo:{slug}`, `geo:llms-txt`, `job:status:{id}`. |
| **Cloudflare Queues** | Xử lý ngầm (Async Pipeline) từng Video ID độc lập, tự động retry khi lỗi API/rate limit. |
| **Cloudflare Cron Triggers** | Chạy định kỳ mỗi ngày (02:00 UTC) quét RSS kênh đã đăng ký để tự động đồng bộ video mới. |
| **Cloudflare Zero Trust / Access** | Bảo vệ lớp ngoài cùng cho domain admin, chỉ cho phép `quocduy240@gmail.com`. |

---

## 3. CẤU TRÚC THƯ MỤC MONOREPO (MODULAR MONOLITH)

```text
yt-seo-geo-engine/
├── .github/
│   └── workflows/
│       ├── ci.yml                 # Lint, Typecheck, Unit Test (Vitest)
│       └── deploy.yml             # Auto-migrate D1 & Deploy Worker + Pages
├── wrangler.toml                  # IaC: D1, R2, KV, Queues, Cron Triggers
├── package.json
├── tsconfig.json
├── migrations/
│   └── 0001_initial_schema.sql    # Migration versioned cho Cloudflare D1
├── src/
│   ├── index.ts                   # Composition Root (Hono + Queue + Cron)
│   ├── shared/                    # Kernel dùng chung
│   │   ├── env.ts                 # Env Bindings & Zod validation
│   │   ├── errors.ts              # DomainError, HttpError chuẩn hóa
│   │   ├── logger.ts              # Structured JSON Logger cho Cloudflare Logs
│   │   └── auth.middleware.ts     # Whitelist quocduy240@gmail.com
│   └── modules/
│       ├── ingest/                # [Module 1] Cào YouTube & Queue Pipeline
│       │   ├── domain/
│       │   ├── application/
│       │   ├── infrastructure/    # YouTube RSS/API client, R2 raw writer
│       │   └── presentation/      # POST /api/ingest, GET /api/jobs/:id, Queue Consumer
│       ├── knowledge/             # [Module 2] Kho tri thức Video/Channel
│       │   ├── domain/            # VideoEntity, ChannelEntity, VideoRepository interface
│       │   ├── application/       # SearchVideos, GetVideoBySlug, UpdateVideo
│       │   ├── infrastructure/    # D1VideoRepository (FTS5), KVVideoCache
│       │   └── presentation/      # GET /api/videos, GET /api/videos/:slug
│       ├── seo-geo/               # [Module 3] AI Enrichment, JSON-LD & GEO
│       │   ├── domain/            # SeoSchema, GeoSummary, FaqItem
│       │   ├── application/       # EnrichVideoWithAI, GenerateLlmsTxt, GenerateArticle
│       │   ├── infrastructure/    # GeminiClient (Structured Output)
│       │   └── presentation/      # GET /llms.txt, GET /sitemap.xml, POST /api/videos/:id/article
│       └── export/                # [Module 4] Multi-Purpose Export Engine (Strategy Pattern)
│           ├── domain/            # ExportStrategy interface
│           ├── application/       # RunExportUseCase
│           ├── infrastructure/    # Strategies: SqlD1, KvBulk, JsonLd, Markdown, Csv, AiFineTuneJsonl
│           └── presentation/      # POST /api/export
├── web/                           # Frontend Dashboard (React + Vite + Tailwind)
│   ├── src/
│   │   ├── features/              # Feature-based UI (ingest, library, export, infra)
│   │   ├── shared/                # API client, UI components
│   │   └── App.jsx
│   └── package.json
└── tests/                         # Vitest unit & integration tests
```

---

## 4. THIẾT KẾ DỮ LIỆU CHUẨN SEO & GEO (`migrations/0001_initial_schema.sql`)

```sql
-- 1. Kênh YouTube nguồn (hỗ trợ Cron tự động sync)
CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    handle TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    auto_sync INTEGER DEFAULT 1,
    last_synced_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tiến trình chạy ngầm (Background Jobs)
CREATE TABLE IF NOT EXISTS ingest_jobs (
    id TEXT PRIMARY KEY,
    input_type TEXT NOT NULL,          -- 'channel' | 'playlist' | 'single' | 'batch'
    target_url TEXT NOT NULL,
    status TEXT DEFAULT 'pending',     -- 'pending' | 'processing' | 'completed' | 'failed'
    total_videos INTEGER DEFAULT 0,
    processed_videos INTEGER DEFAULT 0,
    failed_videos INTEGER DEFAULT 0,
    error_log TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 3. Bảng Video chuẩn SEO & GEO
CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,               -- YouTube Video ID
    channel_id TEXT,
    slug TEXT UNIQUE NOT NULL,         -- URL không dấu chuẩn SEO
    title TEXT NOT NULL,               -- Tiêu đề gốc
    seo_title TEXT NOT NULL,           -- <= 65 ký tự
    meta_description TEXT,             -- <= 160 ký tự
    speaker TEXT,
    category TEXT,
    published_at TEXT,
    duration_iso TEXT,
    youtube_url TEXT NOT NULL,
    embed_url TEXT NOT NULL,
    thumbnail_url TEXT,
    -- Dữ liệu thân thiện cho AI / GEO
    tldr_summary TEXT,                 -- Tóm tắt 2 câu súc tích cho AI trích dẫn
    entities_json TEXT,                -- JSON mảng thực thể (bệnh lý, thực phẩm, khái niệm)
    timeline_json TEXT,                -- JSON mảng [{time, topic}]
    key_takeaways_json TEXT,           -- JSON mảng string[]
    faq_json TEXT,                     -- JSON mảng [{q, a}] chuẩn FAQPage
    keywords TEXT,
    schema_json_ld TEXT,               -- JSON-LD VideoObject + FAQPage
    -- Tham chiếu lưu trữ R2
    r2_raw_key TEXT,
    r2_transcript_key TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Chỉ mục tăng tốc truy vấn
CREATE INDEX IF NOT EXISTS idx_videos_slug ON videos(slug);
CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos(channel_id);
CREATE INDEX IF NOT EXISTS idx_videos_speaker ON videos(speaker);
CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category);

-- Bảng tìm kiếm toàn văn (FTS5)
CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
    id UNINDEXED,
    title,
    seo_title,
    tldr_summary,
    keywords,
    content='videos',
    content_rowid='rowid'
);
```

---

## 5. MULTI-PURPOSE EXPORT ENGINE (STRATEGY PATTERN)

Module `export` hỗ trợ tùy biến linh hoạt cho từng mục đích phân tích/sử dụng bằng **Strategy Pattern** (dễ dàng thêm định dạng mới mà không sửa code cũ):

| Định dạng (`format`) | Mục đích sử dụng | Output |
| :--- | :--- | :--- |
| **`d1_sql`** | Nạp trực tiếp vào Cloudflare D1 | File `.sql` chứa `INSERT OR REPLACE` chuẩn |
| **`kv_bulk`** | Nạp hàng loạt lên Cloudflare KV | File `.json` chuẩn `[{ key, value }]` |
| **`geo_llms_txt`** | Cho AI Search / LLM đọc toàn bộ kho tri thức | File `llms.txt` / `llms-full.txt` chuẩn Markdown |
| **`ai_jsonl`** | Fine-tuning / RAG / Vector DB embedding | File `.jsonl` (`{ prompt, completion, metadata }`) |
| **`blog_md`** | Đăng tải lên WordPress / Webflow / Notion | File `.md` đầy đủ Frontmatter SEO + FAQ + Timeline |
| **`analytics_csv`** | Phân tích Excel / Google Sheets / Looker | File `.csv` chọn lọc cột tùy biến (`fields[]`) |

---

## 6. DEVOPS, CI/CD & CẤU HÌNH `wrangler.toml`

```toml
name = "yt-seo-geo-engine"
main = "src/index.ts"
compatibility_date = "2026-01-01"

[vars]
ALLOWED_ADMIN_EMAIL = "quocduy240@gmail.com"
ENVIRONMENT = "production"

[triggers]
crons = ["0 2 * * *"] # Tự động quét RSS kênh mới lúc 02:00 UTC hàng ngày

[[d1_databases]]
binding = "DB"
database_name = "yt_seo_db"
database_id = "<D1_ID>"
migrations_dir = "migrations"

[[kv_namespaces]]
binding = "CACHE_KV"
id = "<KV_ID>"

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
max_retries = 3
```

### Quy trình GitHub Actions CI/CD (`.github/workflows/deploy.yml`)

1. **CI Gate:** `npm ci` → `npm run typecheck` → `npm run lint` → `npm test` (Vitest).
2. **DB Migration:** `npx wrangler d1 migrations apply yt_seo_db --remote`.
3. **Deploy Backend:** `npx wrangler deploy`.
4. **Deploy Frontend:** Build `web/` → `npx wrangler pages deploy web/dist`.

---

## 7. HƯỚNG DẪN PROMPT CHO GOOGLE AI STUDIO

Dán file `.md` này vào AI Studio và dùng lần lượt các lệnh ngắn:

1. *"Dựa vào mục 3 và 4, hãy khởi tạo `src/shared/*`, `migrations/0001_initial_schema.sql` và `src/index.ts` (Composition Root) theo đúng Clean Architecture."*
2. *"Tiếp theo, viết đầy đủ code cho Module `ingest` (RSS + YouTube API + Queue Consumer) và Module `seo-geo` (Gemini Structured Output + `/llms.txt` + `/sitemap.xml`)."*
3. *"Viết Module `export` áp dụng Strategy Pattern hỗ trợ đầy đủ 6 định dạng (`d1_sql`, `kv_bulk`, `geo_llms_txt`, `ai_jsonl`, `blog_md`, `analytics_csv`)."*