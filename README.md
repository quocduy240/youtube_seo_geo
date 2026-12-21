# YT-SEO Engine (`ytseogep`) — Master Knowledge Hub on Cloudflare Edge

Production domain: **https://ytgeo.duyvo.win/**

Modular Monolith + Clean Architecture platform running on **Cloudflare Workers + Static Assets (`./dist`), D1 (FTS5 + Knowledge Graph), KV, R2, Queues, and Cron Triggers**.

## Core Capabilities
- **YouTube Knowledge Library**: D1 full-text Vietnamese search (`FTS5 unicode61 remove_diacritics 2`), R2 raw/transcript archival, Edge-SSR `/video/:slug`, `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, and `/robots.txt`.
- **Knowledge Graph & YMYL Guardrails**: `entities`, `knowledge_atoms`, `content_entity_links`, `satellite_briefs` tables in Cloudflare D1 with deterministic E-E-A-T / YMYL claim sanitization and mandatory health disclaimers.
- **Deterministic SVG Renderer (Zero-LLM)**: 4 XSS-safe XML-escaped SVG infographic templates (`yin_yang_balance`, `habit_loop`, `remedy_protocol`, `comparison_matrix`) served via `/api/v1/svg/:templateId`.
- **Strategy Pattern Export Engine**:
  - Video exports: `json`, `d1_sql`, `kv_bulk`, `geo_llms_txt`, `ai_jsonl`, `blog_md`, `analytics_csv`
  - Satellite Knowledge Graph exports: `sql_d1` (pure D1 SQL without `--` or `WITH`), `kv_bulk` (`v2:` keys), `satellite_md` (YAML frontmatter + BLUF + SVG embed + Schema.org `@graph` + YMYL disclaimer).
- **Single-Admin Security**: Locked strictly to `quocduy240@gmail.com` via Cloudflare Access header/JWT or constant-time `Authorization: Bearer <ADMIN_TOKEN>`.

## Cloudflare Deployment Commands

```bash
# 1. Verify TypeScript, tests, and production bundle
npm run lint
npm test
npm run build

# 2. Apply Cloudflare D1 migrations to live ytseogep-db
npx wrangler d1 migrations apply ytseogep-db --remote

# 3. Configure production secrets (one-time)
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put GEMINI_API_KEY

# 4. Deploy Worker + Static Assets
npm run deploy
```
