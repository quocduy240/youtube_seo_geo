import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CACHE_VERSION,
  DEFAULT_ADMIN_EMAIL,
  assertCloudflareBindings,
  buildKvKey,
  buildR2Key,
  isAuthorizedAdminEmail,
  parseRuntimeConfig,
  sanitizeStorageSegment,
} from '../src/core/config';

test('parseRuntimeConfig validates valid Env and applies defaults', () => {
  const config = parseRuntimeConfig({
    GEMINI_API_KEY: 'test-key-value',
    ALLOWED_ADMIN_EMAIL: 'QUOCDUY240@GMAIL.COM ',
    ENVIRONMENT: 'production',
    PUBLIC_SITE_URL: 'https://knowledge.example.com/',
    AI_DAILY_LIMIT: '150',
    AI_HOURLY_LIMIT: '20',
  });

  assert.equal(config.allowedAdminEmail, DEFAULT_ADMIN_EMAIL);
  assert.equal(config.publicSiteUrl, 'https://knowledge.example.com');
  assert.equal(config.aiDailyLimit, 150);
  assert.equal(config.aiHourlyLimit, 20);
  assert.equal(config.isProduction, true);
});

test('parseRuntimeConfig rejects missing GEMINI_API_KEY', () => {
  assert.throws(() => {
    parseRuntimeConfig({
      ALLOWED_ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    });
  });
});

test('isAuthorizedAdminEmail locks access strictly to whitelisted admin email', () => {
  assert.equal(isAuthorizedAdminEmail('quocduy240@gmail.com'), true);
  assert.equal(isAuthorizedAdminEmail('  QuocDuy240@gmail.com  '), true);
  assert.equal(isAuthorizedAdminEmail('other@gmail.com'), false);
  assert.equal(isAuthorizedAdminEmail(''), false);
  assert.equal(isAuthorizedAdminEmail(null), false);
  assert.equal(isAuthorizedAdminEmail(undefined), false);
});

test('assertCloudflareBindings reports missing D1, KV, R2, and Queue bindings', () => {
  assert.throws(
    () => assertCloudflareBindings({}),
    /Missing required Cloudflare bindings: DB \(D1Database\), CACHE_KV \(KVNamespace\), STORAGE_R2 \(R2Bucket\), INGEST_QUEUE \(Queue\)/,
  );
});

test('KV and R2 key builders sanitize path traversal and include cache version', () => {
  assert.equal(
    buildKvKey.videoSeo('loi-ich-thien-dinh'),
    `${CACHE_VERSION}:video:seo:loi-ich-thien-dinh`,
  );
  assert.equal(buildKvKey.llmsTxt(false), `${CACHE_VERSION}:geo:llms-txt`);
  assert.equal(buildKvKey.llmsTxt(true), `${CACHE_VERSION}:geo:llms-full-txt`);
  assert.equal(
    buildR2Key.rawVideo('../channel/abc', 'vid..123'),
    'raw/channel-abc/vid-123.json',
  );
  assert.equal(buildR2Key.transcript('abc_123'), 'transcripts/abc_123.txt');
  assert.throws(() => sanitizeStorageSegment('///'));
});

test('migrations/0001_initial_schema.sql follows strict D1 SQL hygiene and FTS5 setup', () => {
  const migrationPath = path.resolve(process.cwd(), 'migrations/0001_initial_schema.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.equal(sql.includes('--'), false, 'Migration SQL must not contain -- comments');
  assert.equal(/\bWITH\b/i.test(sql), false, 'Migration SQL must not contain WITH CTEs');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS channels/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS ingest_jobs/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS videos/i);
  assert.match(sql, /CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5/i);
  assert.match(sql, /tokenize='unicode61 remove_diacritics 2'/i);
  assert.match(sql, /trg_videos_fts_ai/i);
  assert.match(sql, /trg_videos_fts_ad/i);
  assert.match(sql, /trg_videos_fts_au/i);
});
