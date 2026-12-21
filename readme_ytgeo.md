# `ytseogep` — YouTube-to-Cloudflare SEO/GEO Master Knowledge Hub (`readme_ytgeo.md`)

> **Audience:** Senior Engineers & AI Coding Agents (Claude, Gemini, GPT).  
> **Purpose:** Single-source-of-truth architectural map, data schema, API contract, security model, and operational runbook for the entire repository. Read this file first before modifying any code.

---

## 1. Executive Summary & Live Infrastructure

`ytseogep` (also referred to as `youtube_seo_geo`) is a **Clean Architecture + Modular Monolith** full-stack web application deployed on **Cloudflare Workers + Static Assets** at **`https://ytgeo.duyvo.win/`**.

It ingests YouTube videos/channels/playlists, archives raw payloads & transcripts in **Cloudflare R2**, indexes searchable Vietnamese metadata + a **Knowledge Graph** (`entities`, `knowledge_atoms`, `content_entity_links`, `satellite_briefs`) in **Cloudflare D1 (SQLite + FTS5)**, caches hot reads in **Cloudflare KV & PoP Edge Cache (`caches.default`)**, renders **4 deterministic Zero-LLM SVG infographics**, exposes **GEO/AI-Search endpoints** (`/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`, `/video/:slug` Edge-SSR, `/api/v1/knowledge/schema`, `/api/v1/knowledge/llms`), and exports multi-format datasets for satellite websites via the **Strategy Pattern**.

### Live Provisioned Cloudflare Bindings (`wrangler.jsonc` — DO NOT OVERWRITE)

| Resource | Binding | Live Value / ID |
| :--- | :--- | :--- |
| Worker Name | — | `ytseogep` |
| Official Domain | `PUBLIC_SITE_URL` | `https://ytgeo.duyvo.win` |
| Worker Entrypoint | `main` | `src/worker.ts` (mirrored by `src/index.ts`) |
| Placement | `placement` | `{ "mode": "smart" }` |
| Static Assets | `ASSETS` | `./dist` (`not_found_handling: "single-page-application"`) |
| D1 Database | `DB` | `ytseogep-db` (`950d3dab-6480-4bd6-872d-691fb071619b`) |
| KV Namespace | `KV` | `f710677bd02b4264a60328e713cd0f8c` |
| R2 Bucket | `R2` | `ytseogep-r2` |
| Cron Trigger | `scheduled()` | `0 2 * * *` (Daily 02:00 UTC auto-sync) |
| Locked Admin Account | `ALLOWED_ADMIN_EMAIL` / `ADMIN_EMAIL` | `quocduy240@gmail.com` |
| Secrets (`wrangler secret put`) | `ADMIN_TOKEN`, `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `CF_ACCESS_AUD` | Never commit or expose to `VITE_*` |

> **Important:** Do **not** create a duplicate `wrangler.toml` with placeholder IDs; Wrangler prioritizes `wrangler.jsonc`. Do **not** remove React/Vite/Express from `package.json`, as local preview runs on port `3000` via `server.ts`.

---

## 2. Non-Negotiable Engineering Guardrails

1. **Zero-LLM Public & Core Runtime:** All public read APIs, FTS5 search, Edge-SSR HTML, `/llms.txt`, SVG infographic rendering, YMYL sanitization, and Strategy Pattern exports run **100% deterministically (Zero-LLM)**. Gemini AI (`@google/genai` Interactions API, `model: 'gemini-helium'`, `store: false`) is strictly restricted to admin-triggered enrichment/extraction routes or Queue consumers, enforced by KV daily/hourly quotas (`AI_DAILY_LIMIT`, `AI_HOURLY_LIMIT`).
2. **Pure Cloudflare D1 SQL:**
   - **Zero `--` comments** in `migrations/*.sql`, `schema.sql`, `src/core/d1-schema.ts`, and exported SQL (`SqlD1KnowledgeStrategy` / `D1SqlExportStrategy`).
   - **Zero `WITH ... AS (...)` CTEs** anywhere in SQL.
   - Always use parameterized `db.prepare(sql).bind(...params)` (never string interpolation or multi-statement `db.exec()` at runtime).
3. **Pure Web Standards in Worker Runtime:** Files imported by `src/worker.ts` / `src/index.ts` must **never** import Node.js built-ins (`fs`, `path`, `os`, `crypto`, `http`). Use Web Crypto (`crypto.subtle`), `fetch`, `URL`, `Response`, `Headers`.
4. **Refactor Gate (File Size Limits):**
   - React components (`.tsx`): `<= 600 lines`
   - Worker route/controller modules (`.ts`): `<= 500 lines`
   - Utilities, domain logic, repositories (`.ts`): `<= 400 lines`
   - Heavy post-initial-load UI tabs (`KnowledgeGraphView`, `IngestStudioView`, `ExportStudioView`, `GeoEndpointsView`, `VideoDetailDrawer`, `AdminAuthModal`) must remain lazy-loaded via `React.lazy`.
5. **Single-Admin Security Lock (`quocduy240@gmail.com`):**
   - Every mutating route (`POST`, `PUT`, `DELETE`) and all export/upload routes require authentication via `requireAdminAuth` (`src/core/auth.middleware.ts`) or `requireAdmin` (`src/middleware/adminAuth.ts`, which delegates to `resolveAuthenticatedAdmin`).
   - Production authentication accepts ONLY:
     1. Constant-time `Authorization: Bearer <ADMIN_TOKEN>` matching `env.ADMIN_TOKEN`, OR
     2. Cryptographically verified **Cloudflare Access RS256 JWT** (`Cf-Access-Jwt-Assertion` header or `CF_Authorization` cookie) verified against `CF_ACCESS_TEAM_DOMAIN` JWKS + `CF_ACCESS_AUD` AND matching `quocduy240@gmail.com`.
   - Raw `cf-access-authenticated-user-email` headers are **never** trusted in production.
6. **YMYL & E-E-A-T Health Compliance:**
   - `src/modules/knowledge/domain/ymylGuard.ts` normalizes text to Unicode **NFC** and uses Unicode-aware boundaries (`(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])` with `/giu`) to neutralize forbidden medical certainty claims (e.g., `chữa khỏi 100%`, `chữa khỏi ung thư`, `đặc trị tận gốc`, `đặc trị`, `thần dược`, `thay thế thuốc chữa bệnh`).
   - All GEO Knowledge outputs and Satellite Briefs automatically append `STANDARD_HEALTH_DISCLAIMER` (`src/core/config.ts`).

---

## 3. Repository Directory Map

```text
/
├── .github/workflows/deploy.yml       # CI/CD: SQL purity gate -> lint -> test -> build -> D1 migrate -> Wrangler deploy
├── migrations/
│   ├── 0001_initial_schema.sql        # channels, ingest_jobs, videos, indexes, videos_fts (FTS5 Vietnamese), triggers
│   └── 0002_knowledge_graph_geo.sql   # entities, knowledge_atoms, content_entity_links, satellite_briefs + indexes
├── schema.sql                         # Combined idempotent full D1 schema (mirrors 0001 + 0002)
├── wrangler.jsonc                     # Live Cloudflare Worker, Assets, D1, KV, R2, Smart Placement, Cron config
├── vite.config.ts                     # Vite 8 + React 19 + Tailwind 4 + manualChunks + strips internal dist/assets/aistudio
├── server.ts                          # Local AI Studio preview Express server (port 3000) mounting Worker + Vite middleware
├── src/
│   ├── index.ts                       # Unified Master Knowledge Hub entrypoint (re-exports src/worker.ts)
│   ├── worker.ts                      # Hono Composition Root + fetch / scheduled / queue handlers + auto D1 schema bootstrap
│   ├── core/
│   │   ├── auth.middleware.ts         # RS256 Cloudflare Access JWT verifier + constant-time Bearer ADMIN_TOKEN + Hono guard
│   │   ├── config.ts                  # Env validation, binding resolvers (KV/R2), versioned KV keys (v2), STANDARD_HEALTH_DISCLAIMER
│   │   ├── d1-schema.ts               # Runtime self-healing D1 schema initializer (prevents "no such table" on fresh DBs)
│   │   ├── edge-cache.ts              # Cloudflare PoP caches.default helper + SHA-256 Weak ETag + 304 Not Modified + purge
│   │   ├── edge-security.ts           # Edge security headers (HSTS, CSP-safe headers, nosniff) + KV IP sliding-window rate limiter
│   │   ├── errors.ts                  # Typed AppError hierarchy (ValidationError, UnauthorizedError, ForbiddenError, RateLimitError)
│   │   ├── geoTypes.ts                # Knowledge Graph domain types (EntityRecord, KnowledgeAtom, ContentEntityLink, SatelliteBriefRecord)
│   │   ├── logger.ts                  # Structured JSON logger with recursive secret redaction
│   │   └── types.ts                   # Core Env bindings, VideoRecord, VideoSummary, IngestQueueMessage, ExportFormat
│   ├── middleware/
│   │   └── adminAuth.ts               # Strict single-admin Hono middleware delegating to resolveAuthenticatedAdmin
│   ├── modules/
│   │   ├── ingest/
│   │   │   ├── application/ingest-video.usecase.ts    # Orchestrates YouTube fetch -> R2 archive -> SEO/GEO -> D1 -> KV invalidation
│   │   │   ├── domain/ingest.types.ts & youtube-url.parser.ts # SSRF-safe YouTube URL parser (channel, /streams, playlist, video)
│   │   │   ├── infrastructure/d1-job.repo.ts          # D1ChannelRepository & D1IngestJobRepository
│   │   │   ├── infrastructure/r2-raw.repo.ts          # R2RawStorageRepository (raw/, transcripts/, exports/)
│   │   │   ├── infrastructure/youtube.fetcher.ts      # YouTube Data API v3 + RSS + oEmbed + timedtext XML fallback
│   │   │   └── queueConsumer.ts                       # Cloudflare Queue consumer (ingest + Knowledge Atom extraction + D1 upsert)
│   │   ├── knowledge/
│   │   │   ├── domain/video.repository.ts             # Repository & Cache ports
│   │   │   ├── domain/ymylGuard.ts                    # Unicode NFC YMYL claim detector/sanitizer + Vietnamese slugifier
│   │   │   ├── application/geoSchemaBuilder.ts        # Schema.org @graph (Article/MedicalWebPage + VideoObject + FAQPage + DefinedTerm) & llms formatter
│   │   │   └── infrastructure/
│   │   │       ├── d1-video.repo.ts                   # D1VideoRepository with db.batch() + sanitized Vietnamese FTS5 search
│   │   │       ├── kv-video.cache.ts                  # Versioned KV cache (v2) for bootstrap, video detail, llms.txt, sitemap, job status
│   │   │       ├── knowledgeRowMappers.ts             # D1 row -> domain mappers for Knowledge Graph tables
│   │   │       ├── knowledgeRepository.ts             # Parameterized D1 CRUD for entities, knowledge_atoms, links, satellite_briefs
│   │   │       └── geminiAtomExtractor.ts             # @google/genai Interactions API ('gemini-helium') extractor + KV quota + deterministic fallback
│   │   ├── seo-geo/
│   │   │   ├── domain/seo-geo.schema.ts               # Vietnamese slug, title/meta clamp, VideoObject + Clip + FAQPage JSON-LD builder
│   │   │   ├── application/geo-generator.usecase.ts   # /llms.txt, /llms-full.txt, /sitemap.xml generators
│   │   │   ├── application/video-ssr.renderer.ts      # Edge-SSR HTML /video/:slug + /robots.txt generator
│   │   │   └── infrastructure/gemini-seo.client.ts    # @google/genai Interactions API SEO enricher + KV rate quota
│   │   ├── svg-renderer/
│   │   │   └── templates.ts                           # 4 deterministic XSS-safe Unicode-NFC SVG infographic templates (Zero-LLM)
│   │   └── export/
│   │       ├── domain/export.strategy.ts & strategies/* # 7 Video export strategies (json, d1_sql, kv_bulk, geo_llms_txt, ai_jsonl, blog_md, analytics_csv)
│   │       ├── application/run-export.usecase.ts      # Video export orchestrator + optional R2 archival
│   │       ├── exportStrategy.ts                      # Satellite KnowledgeExportStrategy interface + KnowledgeExportRegistry
│   │       ├── sqlD1Strategy.ts                       # Pure D1 SQL satellite exporter (zero --, zero WITH)
│   │       ├── kvBulkStrategy.ts                      # Cloudflare KV Bulk v2 JSON exporter
│   │       └── satelliteBriefMdStrategy.ts            # Markdown GEO brief exporter (YAML frontmatter + BLUF + SVG + JSON-LD + YMYL)
│   ├── worker/
│   │   ├── routes/public.routes.ts                    # /api/health, /api/v1/bootstrap, /api/videos*, /video/:slug, /llms*.txt, /sitemap.xml, /robots.txt, /api/files/*
│   │   ├── routes/knowledge-graph.routes.ts           # /api/v1/entities, /atoms, /briefs, /knowledge/schema, /knowledge/llms, /svg/*, /knowledge/extract, /export/satellite
│   │   ├── routes/admin.routes.ts & admin.*.ts        # /api/auth/verify, /api/ingest, CRUD /api/videos, /api/videos/:id/enrich, /api/export, /api/upload
│   │   ├── preview-store.ts                           # Local Node.js in-memory D1/KV/R2 simulator (never bundled in Workers production)
│   │   └── preview-knowledge-store.ts                 # Local preview Knowledge Graph simulator + Vietnamese macrobiotic seed data
│   └── frontend/
│       ├── api.ts                                     # Typed fetch client (stores Admin token strictly in JS memory, never localStorage)
│       └── components/                                # KnowledgeLibraryView, KnowledgeGraphView, IngestStudioView, ExportStudioView, GeoEndpointsView, VideoDetailDrawer, AdminAuthModal
├── src/App.tsx                                        # Main SPA shell with lazy-loaded workspace tabs
└── tests/                                             # 25+ automated Node.js unit & integration tests (node:test via tsx)
```

---

## 4. Cloudflare D1 Database Schema (8 Core Tables + FTS5)

All DDL lives identically in `migrations/0001_initial_schema.sql`, `migrations/0002_knowledge_graph_geo.sql`, `schema.sql`, and `src/core/d1-schema.ts` (which auto-bootstraps missing tables on cold start):

1. **`channels`** — YouTube channels tracked for daily Cron RSS sync (`id`, `handle`, `name`, `url`, `auto_sync`, `last_synced_at`).
2. **`ingest_jobs`** — Background/sync ingestion job progress (`id`, `input_type`, `target_url`, `status`, `total_videos`, `processed_videos`, `failed_videos`, `error_log`).
3. **`videos`** — Indexed YouTube video knowledge records (`id`, `channel_id`, `slug`, `title`, `seo_title`, `meta_description`, `speaker`, `category`, `published_at`, `duration_iso`, `youtube_url`, `embed_url`, `thumbnail_url`, `tldr_summary`, `entities_json`, `timeline_json`, `key_takeaways_json`, `faq_json`, `keywords`, `schema_json_ld`, `r2_raw_key`, `r2_transcript_key`).
4. **`videos_fts`** — `FTS5` virtual table (`tokenize='unicode61 remove_diacritics 2'`) kept synchronized with `videos` via `trg_videos_fts_ai`, `trg_videos_fts_ad`, `trg_videos_fts_au` for accent-insensitive Vietnamese search.
5. **`entities`** — Canonical Knowledge Graph entities (`id`, `slug`, `canonical_name`, `entity_type`, `aliases_json`, `summary`, `attributes_json`).
6. **`knowledge_atoms`** — Atomic BLUF knowledge units extracted from videos (`id`, `video_id`, `slug`, `title`, `intent_cluster`, `awareness_stage`, `bluf_answer`, `actionable_steps_json`, `evidence_quote`, `start_sec`, `end_sec`, `speaker`, `ymyl_disclaimer_required`, `svg_template`, `svg_data_json`, `status`, `reviewed_at`, `reviewer_email`).
7. **`content_entity_links`** — Many-to-many semantic graph edges linking atoms to entities (`id`, `atom_id`, `entity_id`, `relation_type`, `confidence`, `UNIQUE(atom_id, entity_id, relation_type)`).
8. **`satellite_briefs`** — Ready-to-publish SEO/GEO briefs targeting satellite domains (`id`, `slug`, `title`, `target_keyword`, `intent_cluster`, `bluf_summary`, `atom_ids_json`, `entity_ids_json`, `svg_template`, `markdown_content`, `schema_jsonld`, `status`).
9. **`satellite_targets`** *(Phase 5)* — Satellite site routing & webhook push configuration (`id`, `site_name`, `domain`, `tone_profile`, `default_cta`, `webhook_url`, `active`).
10. **`transcript_versions` & `transcript_segments` + `segments_fts`** *(Migration `0004`)* — Versioned idempotent transcript ledger (`UNIQUE(video_id, content_hash)`) preserving exact millisecond `start_ms`/`end_ms` timestamps and Vietnamese `đ -> d` normalized `search_text` for deep-link (`&t=Xs`) full-text search.
11. **`atom_evidence` & `rejected_claims`** *(Migration `0005`)* — Evidence-bound citation table linking approved atoms to verified `transcript_segments` + audit table for rejected/YMYL-blocked claims, plus `risk_level`, `content_hash`, and `transcript_version_id` on `knowledge_atoms`.

---

## 5. Complete HTTP API Surface & Cloudflare RPC

### A. Public Read, SSR, GEO, SVG & OpenGraph Routes (Zero-LLM, Edge-Cached + Weak ETag)

| Method & Path | Content-Type | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | `application/json` | Service health & binding availability (`db`, `kv`, `r2`, `geminiConfigured`) |
| `GET /api/auth/status` | `application/json` | Indicates whether `ADMIN_TOKEN` / CF Access is initialized |
| `GET /api/v1/bootstrap` | `application/json` | Single-request initial SPA payload (< 50 KB summary projection, KV `v3:` + Edge cached) |
| `GET /api/videos` | `application/json` | Paginated summary search (`?q=&category=&speaker=&page=&limit=`, FTS5 + KV IP rate limit on `?q=`) |
| `GET /api/videos/:slug` | `application/json` | Full `VideoRecord` detail (KV `v3:` + Edge cached) |
| `GET /video/:slug` | `text/html` | Edge-SSR SEO landing page with embedded `VideoObject` + `FAQPage` JSON-LD |
| `GET /llms.txt` & `/llms-full.txt` | `text/plain` | AI Search knowledge directory (compact & detailed) |
| `GET /sitemap.xml` & `/robots.txt` | `application/xml` / `text/plain` | Dynamic video sitemap & crawler directives (allows GPTBot, ClaudeBot, PerplexityBot, Google-Extended) |
| `GET /api/files/:key` (`HEAD`) | Dynamic | Regex-validated R2 object proxy with `ETag`, `Accept-Ranges: bytes`, `Content-Length`, and immutable caching for `uploads/` |
| `GET /api/v1/entities` | `application/json` | Lists canonical Knowledge Graph entities (`?type=&limit=`) |
| `GET /api/v1/atoms` | `application/json` | Lists atomic knowledge units (`?videoId=&intent=&status=&limit=`) |
| `GET /api/v1/briefs` | `application/json` | Lists satellite GEO briefs (`?limit=`) |
| `GET /api/v1/knowledge/schema` | `application/json` | Combined Schema.org `@graph` (`Article` + `MedicalWebPage`, `VideoObject`, `FAQPage`, `DefinedTerm`) — L1 Edge + L2 KV `v3:` cached, defaults to `status = 'approved'` (admin `?includeDraft=1` supported) |
| `GET /api/v1/knowledge/llms` | `text/plain` | Knowledge Graph GEO summary (`?full=1`) with mandatory `STANDARD_HEALTH_DISCLAIMER` — L1 Edge + L2 KV `v3:` cached, defaults to `status = 'approved'` |
| `GET /api/v1/knowledge/gap-matrix` | `application/json` | Zero-LLM Content Gap Heatmap (`Entity × 4 Awareness Stages`) computed via pure SQL `GROUP BY` — L1 Edge + L2 KV `v3:` cached |
| `GET /api/v1/knowledge/coverage` | `application/json` | Zero-LLM 4-layer GEO Coverage Score (`Transcript`, `Approved Atom`, `Entity Link`, `SVG/OG`) — L1 Edge + L2 KV `v3:` cached |
| `GET /api/v1/svg/templates` | `application/json` | Metadata for all 4 deterministic SVG infographic templates |
| `GET /api/v1/svg/:templateId` | `image/svg+xml` | Deterministic XSS-safe Unicode-NFC SVG (`yin_yang_balance`, `habit_loop`, `remedy_protocol`, `comparison_matrix`) with `ETag`, `304`, `Cache-Control`, `X-Content-Type-Options: nosniff` |
| `GET /api/v1/og/:templateId.png` | `image/png` | Deterministic `1200×630` OpenGraph PNG cached in R2 (`og/{templateId}-{hash}.png`) with `ETag`, `304`, `Cache-Control` |
| `GET /api/v1/segments/search?q=` | `application/json` | Public Edge-cached Vietnamese `đ → d` accent-insensitive transcript segment search returning exact `startMs`/`endMs` and YouTube `&t=<sec>s` deep links |
| `GET /api/v1/videos/:id/segments` | `application/json` | Public Edge-cached active transcript version and ordered millisecond segments for a video |

### B. Admin-Only Routes (Locked to `quocduy240@gmail.com` via `requireAdminAuth`)

| Method & Path | Purpose |
| :--- | :--- |
| `POST /api/auth/verify` | Verifies Admin Bearer token or CF Access JWT (IP rate-limited via KV) |
| `POST /api/ingest` | Ingests YouTube channel/playlist/single URL (`enrichWithAi` optional, quota-gated) |
| `POST /api/videos`, `PUT /api/videos/:id`, `DELETE /api/videos/:id` | Manual video knowledge CRUD + automatic KV/Edge cache invalidation |
| `POST /api/videos/:id/enrich` | Runs Gemini SEO/GEO structured enrichment for one video (KV daily/hourly quota enforced) |
| `POST /api/videos/:id/transcript` | Manual transcript upload (`.srt`/`.vtt`/`.txt`, `<= 5 MB`, NFC) stored in R2 `transcripts/{id}.txt` and flagged `needs_enrich = 1` |
| `PATCH /api/v1/atoms/:id/status` | YMYL editorial review transition (`draft` → `approved` → `archived`) recording `reviewer_email` & `reviewed_at` |
| `POST /api/v1/entities/merge` | Atomic entity deduplication via `db.batch()` (migrates `content_entity_links`, `satellite_briefs`, merges aliases, deletes source) |
| `GET/POST /api/v1/targets`, `DELETE /api/v1/targets/:id` | Satellite targets CRUD with SSRF-safe HTTPS webhook URL validation |
| `POST /api/v1/briefs/:id/push` | Pushes a Satellite Brief to a configured HTTPS webhook signed with `X-YTGEO-Signature` (Web Crypto HMAC-SHA256) |
| `POST /api/export` | Video Export Engine (`json`, `d1_sql`, `kv_bulk`, `geo_llms_txt`, `ai_jsonl`, `blog_md`, `analytics_csv`) + optional R2 archival |
| `POST /api/upload` | Validated file upload to R2 (`<= 10 MB`, allowlisted extensions) |
| `POST /api/v1/entities` | Upsert canonical entity (YMYL-sanitized) |
| `POST /api/v1/atoms` | Upsert Knowledge Atom + link entities (YMYL-sanitized) |
| `POST /api/v1/knowledge/extract` | Extracts Entities & Knowledge Atoms from video text (deterministic by default; optional `useAi: true` via `@google/genai` with `AI_DAILY_LIMIT`) |
| `POST /api/v1/export/satellite` | Satellite Export Engine (`satellite_md` with auto internal links, `sql_d1`, `kv_bulk` `v3:`, `video_script_json` 60s short video script) |
| `POST /api/v1/evidence/verify` | Deterministic `EvidenceVerifier` (`>= 6` words verbatim against transcript segments + negation-cut detection) + `RiskClassifier` (`blocked` / `high` / `normal`) |
| `POST /api/v1/cloud/warmup` | Reads live Cloudflare D1 and pre-warms all global KV `v4:` caches (`bootstrap`, `llms.txt`, `sitemap.xml`, `kg:*`, top 10 videos) + purges stale Edge Cache |
| `POST /api/v1/cloud/backup` | Snapshots all 7 D1 tables directly to R2 `backups/snapshot-*.json` (downloaded via authenticated `GET /api/v1/cloud/backup/:snapshotId`; public `/api/files/*` strictly allows `uploads/`, `exports/`, `og/` only) |
| `POST /api/v1/cloud/import` | Idempotent bulk migration of real JSON datasets/backups into D1 + R2 (`raw/`, `transcripts/`) with automatic KV `v4:` warmup |
| `GET /api/v1/articles`, `GET /api/v1/articles/:slug` | Lists and inspects append-only `article_revisions` with deterministic SEO/GEO & evidence audit reports |
| `POST /api/v1/articles/from-video/:videoId`, `PUT /api/v1/articles/:slug`, `POST /api/v1/articles/import` | 0-token article assembly from approved atoms, inline editing with R2 image uploads (`/api/upload`), and re-verified `.html`/`.json` package import |
| `GET /api/v1/articles/:slug/export?format=html\|md`, `POST /api/v1/articles/:slug/upgrade`, `POST /api/v1/articles/:slug/approve` | Exports standalone HTML/JSON-LD or 0-token AI Studio `.md` brief, budgeted 1-click AI upgrade (`dryRun=1` + KV cache + daily token cap), and optimistic-revision human approval |
| `GET /bai/:slug` *(Public Edge SSR)* | Serves `publishable` articles only with Edge Cache + ETag and auto-includes them in `/sitemap.xml` (drafts/unpublishable return `404` with `Cache-Control: no-store`) |

### C. Cloudflare Workers Service Binding RPC (`KnowledgeHubService`)
Exported from `src/worker.ts` (`extends WorkerEntrypoint<Env>`) for zero-latency internal RPC from satellite Workers on the same Cloudflare account:
- `getApprovedBriefs(targetSite, limit?)`
- `getEntityGraph(entitySlug)`
- `getGeoLlmsSummary()`

---

## 6. Local Development vs. Production Deployment

### Local Development (AI Studio / Node.js)
- `server.ts` starts an Express server on **port 3000** that mounts the exact same `createWorkerApp()` Hono instance (`src/worker/app.ts`) using in-memory `createLocalCloudflareBindings()` (`src/worker/preview-store.ts`, `preview-knowledge-store.ts`, `preview-transcript-store.ts`, `preview-article-store.ts`) alongside `vite.middlewares`.
- In local preview when `ADMIN_TOKEN` is unset, `server.ts` provides a one-time `/api/auth/setup` route backed by an in-memory scrypt hash so the UI can be tested without hardcoding secrets.
- `vite.config.ts` automatically removes `dist/assets/aistudio/` during `vite build` so internal design specs in `public/assets/aistudio/` are never served on Cloudflare Static Assets.

### Cloudflare Production Commands
```bash
# 1. Type-check (0 errors required)
npm run lint

# 2. Run full automated unit & integration test suite
npm test

# 3. Build frontend static assets into ./dist
npm run build

# 4. Apply D1 migrations (0001 -> 0006) to remote ytseogep-db
npx wrangler d1 migrations apply ytseogep-db --remote

# 5. Provision production secrets (one-time per environment)
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put WEBHOOK_SIGNING_SECRET
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put YOUTUBE_API_KEY   # optional
npx wrangler secret put CF_ACCESS_AUD     # optional when Cloudflare Access is enabled

# 6. Deploy Worker + Static Assets + Remote D1 Migrations to https://ytgeo.duyvo.win/
npm run cf:deploy

# Optional: Develop directly against live remote Cloudflare D1/KV/R2 bindings
npm run cf:dev:remote
```

### CI/CD Pipeline (`.github/workflows/deploy.yml`)
On push to `main`, GitHub Actions runs:
1. Pure SQL hygiene gate (`grep` verifies zero `--` and zero `WITH` across `migrations/*.sql` and `schema.sql`)
2. `npm run lint` (`tsc --noEmit`)
3. `npm test` (`tsx --test tests/*.test.ts`)
4. `npm run build`
5. `npx wrangler d1 migrations apply ytseogep-db --remote`
6. `npx wrangler deploy` (requires `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` repository secrets)

---

## 7. Guidance for AI Agents Modifying This Repo

1. **Before adding a new export format:** Implement `ExportStrategy` (`src/modules/export/domain/export.strategy.ts`) for video exports or `KnowledgeExportStrategy` (`src/modules/export/exportStrategy.ts`) for Knowledge Graph satellite exports, then register it in the corresponding registry.
2. **Before changing any D1 table:** Add a new sequential migration in `migrations/0004_*.sql` (no `--`, no `WITH`), mirror the DDL in `schema.sql` and `src/core/d1-schema.ts`, and update `src/worker/preview-store.ts` / `preview-knowledge-store.ts` so tests and local preview stay in sync.
3. **Before touching KV cache structures:** Bump `CACHE_VERSION` in `src/core/config.ts` (`v3` -> `v4`) to prevent stale payload deserialization at the edge.
4. **Before finishing any change:** Always run `npm run lint && npm test && npm run build` and verify zero `--`/`WITH` in SQL files and zero Node.js built-ins inside Worker runtime imports.
