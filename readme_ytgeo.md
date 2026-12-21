# `ytseogep` — YouTube & Deep Research to Cloudflare SEO/GEO Master Knowledge Hub (`readme_ytgeo.md`)

> **Audience:** Senior Engineers & AI Coding Agents (Claude, Gemini, GPT).  
> **Purpose:** Single-source-of-truth architectural map, data schema, API contract, security model, and Cloudflare operational runbook for the entire repository. Read this file first before modifying any code.

---

## 1. Executive Summary & Live Infrastructure

`ytseogep` (repo `youtube_seo_geo`) is a **Clean Architecture + Modular Monolith** full-stack web application deployed on **Cloudflare Workers + Static Assets** at **`https://ytgeo.duyvo.win/`**.

It combines five tightly integrated workflows on native Cloudflare edge infrastructure:
1. **YouTube Knowledge Ingestion:** Ingests YouTube videos/channels/playlists, archives raw payloads & transcripts in **Cloudflare R2**, and indexes Vietnamese FTS5 metadata (`videos_fts`, `segments_fts`) in **Cloudflare D1**.
2. **Deep Research Upload & SEO/GEO Topic Extractor:** Accepts private `.md` / `.markdown` / `.txt` research reports (`<= 500 KB`, SHA-256 deduplicated), stores them privately in R2 (`research/{id}/source.md`), chunks deterministically by H1–H3 (`<= 5,800` chars), extracts draft Entities/Knowledge Atoms/Satellite Briefs in resumable batches (3 chunks default, max 5) with verbatim 6-word quote verification (`verifiedQuote`), and reveals briefs publicly only when an admin approves the corresponding atom.
3. **Master Knowledge Graph, SVG & OpenGraph:** Manages `entities`, `knowledge_atoms`, `content_entity_links`, `satellite_briefs`, `satellite_targets`, `atom_evidence`, and `rejected_claims`; renders **4 deterministic Zero-LLM SVG infographics** and **R2-cached `1200×630` OpenGraph PNGs**.
4. **Article Studio & Edge SSR (`/bai/:slug`):** Assembles 0-token evidence-backed long-form articles from approved atoms with append-only `article_revisions`, inline editing + R2 image uploads, optional budgeted 1-click AI upgrade (Cron disabled by default), human approval, and public Edge-SSR serving at `/bai/:slug` + automatic `/sitemap.xml` inclusion.
5. **GEO, AI Search & Multi-Format Satellite Distribution:** Exposes Zero-LLM `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`, `/video/:slug`, `/bai/:slug`, `/api/v1/knowledge/schema`, `/api/v1/knowledge/llms`, Strategy Pattern exports, HMAC-SHA256 webhooks, and Cloudflare Workers Service Binding RPC (`KnowledgeHubService`).

### Live Provisioned Cloudflare Bindings (`wrangler.jsonc` — DO NOT OVERWRITE)

| Resource | Binding | Live Value / ID |
| :--- | :--- | :--- |
| Worker Name | — | `ytseogep` |
| Official Domain | `PUBLIC_SITE_URL` | `https://ytgeo.duyvo.win` |
| Worker Entrypoint | `main` | `src/worker.ts` (mirrored by `src/index.ts`) |
| Placement | `placement` | `{ "mode": "smart" }` |
| Static Assets | `ASSETS` | `./dist` (`not_found_handling: "single-page-application"`) |
| D1 Database | `DB` | `ytseogep-db` (`950d3dab-6480-4bd6-872d-691fb071619b`) |
| KV Namespace | `KV` | `f710677bd02b4264a60328e713cd0f8c` (key prefix **`v5:`**) |
| R2 Bucket | `R2` | `ytseogep-r2` |
| Cron Trigger | `scheduled()` | `0 2 * * *` (Daily 02:00 UTC auto-sync & `needs_enrich` queue) |
| Locked Admin Account | `ALLOWED_ADMIN_EMAIL` / `ADMIN_EMAIL` | `quocduy240@gmail.com` |
| Secrets (`wrangler secret put`) | `ADMIN_TOKEN`, `WEBHOOK_SIGNING_SECRET`, `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `CF_ACCESS_AUD` | Never commit or expose to `VITE_*` |

> **Important:** Do **not** overwrite live binding IDs in `wrangler.jsonc`, do **not** create a duplicate `wrangler.toml`, and do **not** modify `package.json` dependencies without regenerating and committing `bun.lock` (Cloudflare CI runs `bun install --frozen-lockfile`).

---

## 2. Non-Negotiable Engineering & Security Guardrails

1. **Zero-LLM Public & Core Runtime:** All public read APIs, FTS5 search, Edge-SSR HTML (`/video/:slug`, `/bai/:slug`), `/llms.txt`, `/sitemap.xml`, SVG/OG rendering, YMYL sanitization, evidence verification, and Strategy Pattern exports run **100% deterministically (Zero-LLM)**. Gemini AI (`@google/genai` Interactions API, `model: 'gemini-helium'`, `store: false`) runs strictly in admin-authenticated routes or scheduled enrichment with KV quota enforcement (`AI_DAILY_LIMIT`, `AI_HOURLY_LIMIT`, `ARTICLE_AI_DAILY_TOKEN_CAP`).
2. **Pure Cloudflare D1 SQL:**
   - **Zero `--` comments** in `migrations/*.sql`, `schema.sql`, `src/core/d1-schema.ts`, and exported SQL (`SqlD1KnowledgeStrategy` / `D1SqlExportStrategy`).
   - **Zero `WITH ... AS (...)` CTEs** anywhere in SQL.
   - Always use parameterized `db.prepare(sql).bind(...params)` (never string interpolation or multi-statement `db.exec()` at runtime).
3. **Pure Web Standards in Worker Runtime:** Files imported by `src/worker.ts` / `src/index.ts` must **never** import Node.js built-ins (`fs`, `path`, `os`, `crypto`, `http`). Use Web Crypto (`crypto.subtle`), `fetch`, `URL`, `Response`, `Headers`.
4. **Strict R2 Public Allowlist & Private Storage Isolation:**
   - Public `GET/HEAD /api/files/:key` **ONLY** serves keys matching the strict allowlist prefixes `uploads/`, `exports/`, and `og/` (checked **before** Edge Cache lookup).
   - Private prefixes — **`research/`** (Deep Research reports), **`backups/`** (D1 snapshots containing drafts), **`raw/`**, and **`transcripts/`** — always return `404` on `/api/files/*`.
   - Backups are downloaded strictly via admin-authenticated `GET /api/v1/cloud/backup/:snapshotId` (`Cache-Control: no-store`).
5. **Single-Admin Security Lock (`quocduy240@gmail.com`):**
   - Every mutating route (`POST`, `PUT`, `PATCH`, `DELETE`), export route, upload route, backup download, and Deep Research route requires `requireAdminAuth` (`src/core/auth.middleware.ts`).
   - Production authentication accepts ONLY:
     1. Constant-time `Authorization: Bearer <ADMIN_TOKEN>` matching `env.ADMIN_TOKEN`, OR
     2. Cryptographically verified **Cloudflare Access RS256 JWT** (`Cf-Access-Jwt-Assertion` header or `CF_Authorization` cookie) verified against `CF_ACCESS_TEAM_DOMAIN` JWKS + `CF_ACCESS_AUD` AND matching `quocduy240@gmail.com`.
   - Raw `cf-access-authenticated-user-email` headers are **never** trusted in production.
   - Frontend stores Admin Bearer tokens strictly in JS memory (`src/frontend/api.ts`), never in `localStorage`.
6. **Draft Isolation & YMYL Health Compliance:**
   - All public surfaces (`/api/v1/atoms`, `/api/v1/briefs`, `/api/v1/knowledge/schema`, `/api/v1/knowledge/llms`, `warmCloudflareKvCache`, `KnowledgeHubCore` RPC) filter out `draft` atoms and `draft` briefs directly in D1 SQL (`publicOnly: true`).
   - `src/modules/knowledge/domain/ymylGuard.ts` normalizes Unicode to **NFC** and neutralizes forbidden medical certainty claims; `RiskClassifier` blocks high-risk claims from approval; `STANDARD_HEALTH_DISCLAIMER` is attached to all GEO briefs and health outputs.
   - Deep Research extraction never overwrites existing `entities` rows (since `entities` are public) and strips any `evidenceQuote` shorter than 6 words or not verbatim inside the exact source chunk.
7. **Refactor Gate (File Size Limits):**
   - React components (`.tsx`): `<= 600 lines`
   - Worker route/controller modules (`.ts`): `<= 500 lines`
   - Utilities, domain logic, repositories (`.ts`): `<= 400 lines`
   - Heavy workspace tabs (`KnowledgeGraphView`, `ArticleStudioView`, `ResearchStudioView`, `IngestStudioView`, `ExportStudioView`, `GeoEndpointsView`, `VideoDetailDrawer`, `AdminAuthModal`) remain lazy-loaded via `React.lazy`.

---

## 3. Repository Directory Map

```text
/
├── .github/workflows/deploy.yml       # CI/CD: SQL purity gate -> lint -> test -> build -> D1 migrate -> Wrangler deploy
├── migrations/
│   ├── 0001_initial_schema.sql        # channels, ingest_jobs, videos, videos_fts (FTS5 Vietnamese), triggers
│   ├── 0002_knowledge_graph_geo.sql   # entities, knowledge_atoms, content_entity_links, satellite_briefs
│   ├── 0003_compiler_targets_and_review.sql # satellite_targets, atom review metadata, videos needs_enrich
│   ├── 0004_transcript_ledger.sql     # transcript_versions, transcript_segments, segments_fts
│   ├── 0005_evidence_ledger.sql       # atom_evidence, rejected_claims, atom risk/hash/version columns
│   ├── 0006_article_revisions.sql     # append-only article_revisions table + indexes
│   └── 0007_deep_research_source.sql  # research_documents table + knowledge_atoms(source_type, source_id)
├── schema.sql                         # Combined idempotent full D1 schema (mirrors 0001 -> 0007)
├── wrangler.jsonc                     # Live Cloudflare Worker, Assets, D1, KV, R2, Smart Placement, Cron config
├── vite.config.ts                     # Vite 8 + React 19 + Tailwind 4 + strips internal dist/assets/aistudio
├── server.ts                          # Local AI Studio preview Express server (port 3000) mounting Worker + Vite
├── src/
│   ├── index.ts & worker.ts           # Worker entrypoint, fetch/scheduled/queue handlers, KnowledgeHubService RPC
│   ├── core/
│   │   ├── auth.middleware.ts         # RS256 CF Access JWT verifier + constant-time Bearer ADMIN_TOKEN + Hono guard
│   │   ├── config.ts                  # Env validation, KV/R2 resolvers, CACHE_VERSION ('v5'), STANDARD_HEALTH_DISCLAIMER
│   │   ├── d1-schema.ts               # Runtime self-healing D1 bootstrapper (mirrors 0001 -> 0007)
│   │   ├── edge-cache.ts              # Cloudflare caches.default + SHA-256 Weak ETag + 304 + edge purge
│   │   ├── edge-security.ts           # Edge security headers + KV IP sliding-window rate limiter
│   │   ├── errors.ts                  # Typed AppError hierarchy
│   │   ├── geoTypes.ts                # Knowledge Graph domain types (including atom sourceType/sourceId)
│   │   └── types.ts                   # Env bindings, VideoRecord, ExportFormat
│   ├── domain/                        # article/ArticleAuditor, services/(EvidenceVerifier, RiskClassifier, TranscriptNormalizer)
│   ├── infrastructure/
│   │   ├── article/                   # D1ArticleRepository, articleAssembly, articleSsrRenderer, composeArticle
│   │   └── transcript/                # D1TranscriptLedgerRepository
│   ├── modules/
│   │   ├── ingest/                    # YouTube URL parser, fetcher, R2 archive, D1 job/channel repos, queueConsumer
│   │   ├── knowledge/                 # D1VideoRepository, KnowledgeRepository, KnowledgeCompilerRepository, KVVideoCache,
│   │   │                              # GeminiAtomExtractor, geoSchemaBuilder, cloud-sync.service, ymylGuard
│   │   ├── research/                  # Deep Research Upload & SEO/GEO Topic Extractor
│   │   │   ├── domain/markdownChunker.ts       # Deterministic H1-H3 chunker (<= 5,800 chars, code-fence safe)
│   │   │   ├── domain/research.types.ts        # ResearchDocument, ResearchProgress, typed 404/409/503 errors
│   │   │   ├── infrastructure/researchRepository.ts # Parameterized D1 repo + 10-min stale lock claim
│   │   │   └── application/extract-research.usecase.ts # Batch extraction, verifiedQuote (>= 6 words), draft persistence
│   │   ├── seo-geo/                   # Schema VideoObject/FAQPage, /llms.txt, /sitemap.xml, /video/:slug SSR
│   │   ├── svg-renderer/              # 4 deterministic XSS-safe SVG templates + deterministic 1200x630 OG PNG encoder
│   │   └── export/                    # 7 Video export strategies + 4 Satellite export strategies (sql_d1, kv_bulk, satellite_md, video_script_json)
│   ├── worker/
│   │   ├── app.ts                     # Hono Composition Root + runScheduledMaintenance Cron
│   │   ├── knowledge-hub.rpc.ts       # Pure KnowledgeHubCore backing Cloudflare Service Binding RPC
│   │   ├── routes/                    # public, svg, evidence-ledger, knowledge-graph, knowledge-compiler, research, cloud-sync, article, admin
│   │   └── preview-*.ts               # Local Node.js in-memory D1/KV/R2 simulators (never bundled in Workers production)
│   └── frontend/
│       ├── api.ts                     # Typed API client (in-memory admin token only)
│       └── components/                # KnowledgeLibraryView, KnowledgeGraphView, ArticleStudioView, ResearchStudioView,
│                                      # IngestStudioView, ExportStudioView, GeoEndpointsView, VideoDetailDrawer, AdminAuthModal
└── tests/                             # Automated Node.js unit & integration tests (`npm test` -> `tsx --test tests/*.test.ts`)
```

---

## 4. Cloudflare D1 Database Schema (Migrations `0001` → `0007`)

All DDL is pure D1 SQL (zero `--`, zero `WITH`) mirrored across `migrations/0001..0007`, `schema.sql`, and `src/core/d1-schema.ts`:

1. **`channels`** — YouTube channels tracked for daily Cron RSS sync.
2. **`ingest_jobs`** — Ingestion job progress and error logs.
3. **`videos` + `videos_fts`** — Indexed YouTube metadata + accent-insensitive Vietnamese FTS5 search.
4. **`entities`** — Canonical Knowledge Graph entities (public).
5. **`knowledge_atoms`** — Atomic BLUF knowledge units with YMYL review status (`draft` / `approved` / `archived`), `risk_level`, `content_hash`, `transcript_version_id`, and **`source_type` (`'video' | 'research'`) + `source_id`** (`0007`).
6. **`content_entity_links`** — Many-to-many semantic edges between atoms and entities.
7. **`satellite_briefs`** — SEO/GEO satellite briefs (`draft` hidden on all public endpoints; `ready` / `published` served publicly).
8. **`satellite_targets`** — Configured satellite domains & signed webhook targets (`0003`).
9. **`transcript_versions`, `transcript_segments`, `segments_fts`** — Versioned millisecond transcript ledger with Vietnamese `đ → d` FTS5 search (`0004`).
10. **`atom_evidence`, `rejected_claims`** — Verbatim evidence bindings & YMYL rejection audit log (`0005`).
11. **`article_revisions`** — Append-only long-form Article Studio revisions (`0006`).
12. **`research_documents`** — Uploaded Deep Research reports (`id`, `title`, `filename`, `r2_key`, `content_hash` UNIQUE, `char_count`, `chunk_count`, `next_chunk`, `atom_count`, `unverified_quotes`, `status`, `last_error`, `uploaded_by`) (`0007`).

---

## 5. Complete HTTP API Surface & Cloudflare RPC

### A. Public Read, SSR, GEO, SVG & OpenGraph Routes (Zero-LLM, Edge-Cached + Weak ETag)

| Method & Path | Content-Type | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | `application/json` | Service health & binding availability (`db`, `kv`, `r2`, `geminiConfigured`) |
| `GET /api/auth/status` | `application/json` | Indicates whether `ADMIN_TOKEN` / CF Access is initialized |
| `GET /api/v1/bootstrap` | `application/json` | Single-request SPA bootstrap payload (`< 50 KB`, KV `v5:` + Edge cached) |
| `GET /api/videos`, `GET /api/videos/:slug` | `application/json` | Paginated FTS5 search (IP rate-limited on `?q=`) & video detail |
| `GET /video/:slug` | `text/html` | Edge-SSR SEO landing page with `VideoObject` + `FAQPage` JSON-LD |
| `GET /bai/:slug` | `text/html` | Edge-SSR Article Studio page (serves `publishable` articles only; drafts return `404` `no-store`) |
| `GET /llms.txt` & `/llms-full.txt` | `text/plain` | AI Search knowledge directory (compact & detailed, KV `v5:`) |
| `GET /sitemap.xml` & `/robots.txt` | `application/xml` / `text/plain` | Dynamic sitemap combining `/video/:slug` + publishable `/bai/:slug` + crawler rules |
| `GET /api/files/:key` (`HEAD`) | Dynamic | Strict allowlist R2 proxy (`uploads/`, `exports/`, `og/` ONLY); blocks `research/`, `backups/`, `raw/`, `transcripts/` with `404` |
| `GET /api/v1/entities` | `application/json` | Lists canonical Knowledge Graph entities |
| `GET /api/v1/atoms` | `application/json` | Lists approved Knowledge Atoms (`?includeDraft=1` requires valid admin auth) |
| `GET /api/v1/briefs` | `application/json` | Lists non-draft Satellite Briefs via SQL `WHERE status != 'draft'` (`?includeDraft=1` requires admin) |
| `GET /api/v1/knowledge/schema` | `application/json` | Combined Schema.org `@graph` (L1 Edge + L2 KV `v5:`, approved atoms & non-draft briefs only) |
| `GET /api/v1/knowledge/llms` | `text/plain` | Knowledge Graph GEO summary (`?full=1`) with mandatory `STANDARD_HEALTH_DISCLAIMER` (L1 Edge + L2 KV `v5:`) |
| `GET /api/v1/knowledge/gap-matrix` | `application/json` | Zero-LLM Content Gap Heatmap (`Entity × 4 Awareness Stages`, L1 Edge + L2 KV `v5:`) |
| `GET /api/v1/knowledge/coverage` | `application/json` | Zero-LLM 4-layer GEO Coverage Score (L1 Edge + L2 KV `v5:`) |
| `GET /api/v1/svg/templates`, `GET /api/v1/svg/:templateId` | `application/json` / `image/svg+xml` | 4 deterministic XSS-safe Unicode-NFC SVG infographics (`yin_yang_balance`, `habit_loop`, `remedy_protocol`, `comparison_matrix`) |
| `GET /api/v1/og/:templateId.png` | `image/png` | Deterministic `1200×630` OpenGraph PNG cached in R2 (`og/{templateId}-{hash}.png`) |
| `GET /api/v1/segments/search`, `GET /api/v1/videos/:id/segments` | `application/json` | Vietnamese `đ → d` accent-insensitive transcript segment search & ordered millisecond segments |

### B. Admin-Only Routes (Locked to `quocduy240@gmail.com` via `requireAdminAuth`)

| Method & Path | Purpose |
| :--- | :--- |
| `POST /api/auth/verify` | Verifies Admin Bearer token or CF Access JWT (KV IP rate-limited) |
| `GET /api/v1/research` | Lists uploaded Deep Research documents and chunk extraction progress (`Cache-Control: no-store`) |
| `POST /api/v1/research/upload` | Uploads `.md`/`.markdown`/`.txt` (`<= 500 KB`, JSON or multipart `file`), deduplicates via SHA-256 (`200` reused / `201` created), stores in R2 `research/{id}/source.md` |
| `POST /api/v1/research/:id/extract` | Extracts up to 3 chunks (max 5) via Gemini (`AI_DAILY_LIMIT` quota, `503` without key, `409` if locked), verifies quotes verbatim (`>= 6` words), saves draft atoms & draft briefs with YMYL disclaimer, purges KV + Edge caches |
| `POST /api/ingest`, `POST/PUT/DELETE /api/videos*`, `POST /api/videos/:id/enrich` | YouTube ingestion, manual CRUD, and quota-gated Gemini SEO enrichment |
| `POST /api/v1/videos/:id/transcript` | Manual transcript upload (`.srt`/`.vtt`/`.txt`, `<= 5 MB`) to R2 + transcript ledger |
| `PATCH /api/v1/atoms/:id/status` | YMYL review (`draft` / `approved` / `archived`, blocks high-risk claims); for `sourceType === 'research'`, automatically syncs matching brief (`approved` → `ready`, otherwise `draft`) and purges `/api/v1/briefs` + GEO caches |
| `POST /api/v1/entities`, `POST /api/v1/atoms`, `POST /api/v1/entities/merge`, `POST /api/v1/knowledge/extract` | Knowledge Graph CRUD, atomic entity merge via `db.batch()`, and atom extraction |
| `GET/POST /api/v1/targets`, `DELETE /api/v1/targets/:id`, `POST /api/v1/briefs/:id/push` | Satellite targets & HMAC-SHA256 signed HTTPS webhook delivery |
| `POST /api/export`, `POST /api/v1/export/satellite`, `POST /api/upload` | 7 Video exports, 4 Satellite exports (`sql_d1` with `source_type/source_id`, `kv_bulk`, `satellite_md`, `video_script_json`), and R2 media upload |
| `POST /api/v1/evidence/verify` | Deterministic verbatim evidence verification + YMYL risk classifier |
| `POST /api/v1/cloud/warmup`, `POST /api/v1/cloud/backup`, `GET /api/v1/cloud/backup/:snapshotId`, `POST /api/v1/cloud/import` | Live KV `v5:` warmup (including `/bai/:slug` sitemap), R2 D1 backup snapshot, authenticated backup download, and idempotent bulk import |
| `GET/POST/PUT /api/v1/articles*` | Article Studio assembly, inline editor, HTML/MD export, budgeted 1-click AI upgrade, and approval |

### C. Cloudflare Workers Service Binding RPC (`KnowledgeHubService`)
Exported from `src/worker.ts` (`extends WorkerEntrypoint<Env>`) for internal zero-latency RPC from satellite Workers:
- `getApprovedBriefs(targetSite, limit?)` *(SQL `publicOnly: true`)*
- `getEntityGraph(entitySlug)` *(SQL `publicOnly: true`)*
- `getGeoLlmsSummary()` *(SQL `publicOnly: true`)*

---

## 6. Security Hardening & Cloudflare Production Operations

### Mandatory Secret Hygiene
- `.env.example` contains **placeholders only** — never commit real tokens or keys.
- Rotate `ADMIN_TOKEN` via `npx wrangler secret put ADMIN_TOKEN` if any previously committed token was ever used in production.
- Configure `WEBHOOK_SIGNING_SECRET` separately from `ADMIN_TOKEN` when using satellite webhook pushes.

### Cloudflare Deployment Commands (Run Migration BEFORE Deploy)
```bash
# 1. Verify SQL purity (zero -- comments, zero WITH CTEs)
! grep -nE -- '--|\bWITH\b' migrations/*.sql schema.sql

# 2. Type-check, full test suite, and static assets build
npm run lint && npm test && npm run build

# 3. Apply D1 migrations (0001 -> 0007) to remote ytseogep-db FIRST
npx wrangler d1 migrations apply ytseogep-db --remote

# 4. Provision / rotate production secrets as needed
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put WEBHOOK_SIGNING_SECRET
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put YOUTUBE_API_KEY   # optional
npx wrangler secret put CF_ACCESS_AUD     # optional when Cloudflare Access is enabled

# 5. Deploy Worker + Static Assets to https://ytgeo.duyvo.win/
npm run cf:deploy
```

> **Post-deploy cache note:** KV cache keys are bumped to `v5:`, isolating KV automatically. If Cloudflare CDN previously cached any `/api/files/backups/*` or `/api/v1/briefs` response at the zone level, run a one-time **Purge Everything** in Cloudflare Dashboard after deploying this security hardening release.

---

## 7. Guidance for AI Agents Modifying This Repo

1. **Before adding a new export format:** Implement `ExportStrategy` (`src/modules/export/domain/export.strategy.ts`) or `KnowledgeExportStrategy` (`src/modules/export/exportStrategy.ts`) and register it in the registry.
2. **Before changing any D1 table:** Add a sequential migration (`migrations/0008_*.sql`, zero `--`, zero `WITH`), mirror the DDL in `schema.sql` and `src/core/d1-schema.ts`, and update `src/worker/preview-*.ts` so local preview & tests stay in sync.
3. **Before changing any KV-cached payload shape:** Bump `CACHE_VERSION` in `src/core/config.ts` (`v5` → `v6`).
4. **Before modifying dependencies:** Keep `package.json` and `bun.lock` synchronized (`bun install`) so Cloudflare CI (`bun install --frozen-lockfile`) succeeds.
5. **Before finishing any change:** Run `npm run lint && npm test && npm run build` and verify zero `--`/`WITH` in SQL, file line counts within Refactor Gate, and zero Node.js built-ins in `wrangler deploy --dry-run`.
