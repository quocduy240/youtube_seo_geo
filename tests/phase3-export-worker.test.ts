import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_VERSION } from '../src/core/config';
import {
  D1_CORE_DDL_STATEMENTS,
  D1_FTS_DDL_STATEMENTS,
} from '../src/core/d1-schema';
import type { Env } from '../src/core/types';
import { RunExportUseCase } from '../src/modules/export/application/run-export.usecase';
import { D1VideoRepository } from '../src/modules/knowledge/infrastructure/d1-video.repo';
import { createWorkerApp } from '../src/worker/app';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

function createTestEnv(options?: { startEmptySchema?: boolean }): Env {
  const bindings = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: !options?.startEmptySchema,
    startEmptySchema: options?.startEmptySchema,
  });
  return {
    DB: bindings.DB,
    KV: bindings.KV,
    R2: bindings.R2,
    ADMIN_TOKEN: 'super-secret-admin-token',
    ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
    ENVIRONMENT: 'production',
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
  };
}

test('Strategy Pattern Export Engine produces valid outputs across all 7 formats', async () => {
  const env = createTestEnv();
  const useCase = new RunExportUseCase({
    videoRepo: new D1VideoRepository(env.DB),
    siteUrl: 'https://ytgeo.duyvo.win',
  });

  const sql = await useCase.execute({ format: 'd1_sql' });
  assert.equal(sql.recordCount, 4);
  assert.equal(sql.content.includes('--'), false);
  assert.equal(/\bWITH\b/i.test(sql.content), false);
  assert.match(sql.content, /INSERT OR REPLACE INTO videos/);

  const kvBulk = await useCase.execute({ format: 'kv_bulk' });
  const parsedKv = JSON.parse(kvBulk.content) as Array<{ key: string; value: string }>;
  assert.equal(parsedKv.length, 4);
  assert.match(parsedKv[0].key, new RegExp(`^${CACHE_VERSION}:video:seo:`));

  const llms = await useCase.execute({ format: 'geo_llms_txt', includeFullContent: true });
  assert.match(llms.content, /# YT-SEO & GEO Knowledge Engine/);
  assert.match(llms.content, /https:\/\/ytgeo\.duyvo\.win/);
  assert.match(llms.content, /FAQ:/);

  const jsonl = await useCase.execute({ format: 'ai_jsonl' });
  const lines = jsonl.content.trim().split('\n');
  assert.ok(lines.length >= 4);
  assert.ok(JSON.parse(lines[0]).prompt);

  const md = await useCase.execute({ format: 'blog_md' });
  assert.match(md.content, /^---\ntitle:/);

  const csv = await useCase.execute({
    format: 'analytics_csv',
    fields: ['id', 'slug', 'seoTitle'],
  });
  assert.match(csv.content, /^id,slug,seoTitle\n/);

  const json = await useCase.execute({ format: 'json' });
  assert.equal((JSON.parse(json.content) as unknown[]).length, 4);
});

test('Cloudflare Edge optimizations: /api/v1/bootstrap (<50KB + 304 ETag), /video/:slug SSR, /robots.txt, security headers, and KV IP rate-limit', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const bootRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/bootstrap'),
    env,
  );
  assert.equal(bootRes.status, 200);
  const bootEtag = bootRes.headers.get('ETag');
  assert.ok(bootEtag && bootEtag.startsWith('W/"'));
  assert.match(bootRes.headers.get('Cache-Control') ?? '', /s-maxage=180/);
  assert.equal(bootRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(bootRes.headers.get('Strict-Transport-Security') ?? '', /max-age=31536000/);

  const bootText = await bootRes.text();
  assert.ok(Buffer.byteLength(bootText, 'utf8') < 50 * 1024);
  const bootJson = JSON.parse(bootText) as {
    ok: boolean;
    data: { videos: Array<{ slug: string }>; totalVideos: number; siteUrl: string };
  };
  assert.equal(bootJson.ok, true);
  assert.equal(bootJson.data.totalVideos, 4);
  assert.equal(bootJson.data.siteUrl, 'https://ytgeo.duyvo.win');

  const boot304 = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/bootstrap', {
      headers: { 'If-None-Match': bootEtag },
    }),
    env,
  );
  assert.equal(boot304.status, 304);

  const robotsRes = await app.fetch(new Request('https://ytgeo.duyvo.win/robots.txt'), env);
  assert.equal(robotsRes.status, 200);
  const robotsTxt = await robotsRes.text();
  assert.match(robotsTxt, /GPTBot/);
  assert.match(robotsTxt, /PerplexityBot/);
  assert.match(robotsTxt, /Sitemap: https:\/\/ytgeo\.duyvo\.win\/sitemap\.xml/);

  const slug = bootJson.data.videos[0].slug;
  const ssrRes = await app.fetch(
    new Request(`https://ytgeo.duyvo.win/video/${slug}`),
    env,
  );
  assert.equal(ssrRes.status, 200);
  assert.match(ssrRes.headers.get('Content-Type') ?? '', /text\/html/);
  const ssrEtag = ssrRes.headers.get('ETag');
  assert.ok(ssrEtag);
  const ssrHtml = await ssrRes.text();
  assert.match(ssrHtml, /application\/ld\+json/);
  assert.match(ssrHtml, /VideoObject/);
  assert.match(ssrHtml, new RegExp(`https://ytgeo\\.duyvo\\.win/video/${slug}`));

  const ssr304 = await app.fetch(
    new Request(`https://ytgeo.duyvo.win/video/${slug}`, {
      headers: { 'If-None-Match': ssrEtag },
    }),
    env,
  );
  assert.equal(ssr304.status, 304);

  for (let i = 0; i < 20; i += 1) {
    const attempt = await app.fetch(
      new Request('https://ytgeo.duyvo.win/api/auth/verify', {
        method: 'POST',
        headers: {
          'CF-Connecting-IP': '203.0.113.55',
          Authorization: 'Bearer wrong-token',
        },
      }),
      env,
    );
    assert.equal(attempt.status, 401);
  }
  const throttled = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/auth/verify', {
      method: 'POST',
      headers: {
        'CF-Connecting-IP': '203.0.113.55',
        Authorization: 'Bearer wrong-token',
      },
    }),
    env,
  );
  assert.equal(throttled.status, 429);
});

test('Worker auto-bootstraps empty Cloudflare D1 schema without D1_ERROR no such table: videos', async () => {
  const app = createWorkerApp();
  const env = createTestEnv({ startEmptySchema: true });

  const [videosRes, channelsRes, jobsRes, llmsRes] = await Promise.all([
    app.fetch(new Request('https://ytgeo.duyvo.win/api/videos'), env),
    app.fetch(new Request('https://ytgeo.duyvo.win/api/channels'), env),
    app.fetch(new Request('https://ytgeo.duyvo.win/api/jobs'), env),
    app.fetch(new Request('https://ytgeo.duyvo.win/llms.txt'), env),
  ]);

  assert.equal(videosRes.status, 200);
  assert.equal(channelsRes.status, 200);
  assert.equal(jobsRes.status, 200);
  assert.equal(llmsRes.status, 200);

  const videosBody = (await videosRes.json()) as { ok: boolean; data: unknown[] };
  assert.equal(videosBody.ok, true);
  assert.deepEqual(videosBody.data, []);

  const createRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/videos', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer super-secret-admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Video đầu tiên trên ytgeo.duyvo.win',
        youtubeUrl: 'https://www.youtube.com/watch?v=firstVid123',
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);
});

test('Worker HTTP API enforces Bearer ADMIN_TOKEN, FTS5 search, GEO endpoints, CRUD, and R2 upload', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const searchRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/videos?q=thien+dinh'),
    env,
  );
  assert.equal(searchRes.status, 200);
  const searchBody = (await searchRes.json()) as {
    ok: boolean;
    data: Array<{ slug: string }>;
  };
  assert.equal(searchBody.ok, true);
  assert.equal(searchBody.data.length, 1);
  assert.match(searchBody.data[0].slug, /thien-dinh/);

  const llmsRes = await app.fetch(new Request('https://ytgeo.duyvo.win/llms.txt'), env);
  assert.equal(llmsRes.status, 200);
  const llmsText = await llmsRes.text();
  assert.match(llmsText, /Indexed Knowledge Entries/);
  assert.match(llmsText, /https:\/\/ytgeo\.duyvo\.win/);

  const sitemapRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/sitemap.xml'),
    env,
  );
  assert.equal(sitemapRes.status, 200);
  const sitemapXml = await sitemapRes.text();
  assert.match(sitemapXml, /<video:video>/);
  assert.match(sitemapXml, /https:\/\/ytgeo\.duyvo\.win/);

  const unauthCreate = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/videos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Test unauth',
        youtubeUrl: 'https://www.youtube.com/watch?v=abcDEF12345',
      }),
    }),
    env,
  );
  assert.equal(unauthCreate.status, 401);

  const authHeaders = {
    Authorization: 'Bearer super-secret-admin-token',
    'Content-Type': 'application/json',
  };

  const verifyRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/auth/verify', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-admin-token' },
    }),
    env,
  );
  assert.equal(verifyRes.status, 200);

  const createRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/videos', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'Hướng dẫn triển khai Cloudflare R2 thực chiến',
        youtubeUrl: 'https://www.youtube.com/watch?v=r2Demo12345',
        speaker: 'Quốc Duy',
        category: 'Cloudflare Edge',
        keywords: ['r2', 'cloudflare'],
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { data: { id: string; slug: string } };
  assert.equal(created.data.id, 'r2Demo12345');

  const form = new FormData();
  form.append('file', new File(['hello-r2-content'], 'cover.txt', { type: 'text/plain' }));
  const uploadRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-admin-token' },
      body: form,
    }),
    env,
  );
  assert.equal(uploadRes.status, 201);
  const uploaded = (await uploadRes.json()) as { data: { url: string } };

  const fileRes = await app.fetch(
    new Request(`https://ytgeo.duyvo.win${uploaded.data.url}`),
    env,
  );
  assert.equal(fileRes.status, 200);
  const fileEtag = fileRes.headers.get('ETag') ?? '';
  assert.match(fileRes.headers.get('Cache-Control') ?? '', /immutable/);
  assert.equal(await fileRes.text(), 'hello-r2-content');

  const headRes = await app.fetch(
    new Request(`https://ytgeo.duyvo.win${uploaded.data.url}`, { method: 'HEAD' }),
    env,
  );
  assert.equal(headRes.status, 200);

  const file304 = await app.fetch(
    new Request(`https://ytgeo.duyvo.win${uploaded.data.url}`, {
      headers: { 'If-None-Match': fileEtag },
    }),
    env,
  );
  assert.equal(file304.status, 304);

  const deleteRes = await app.fetch(
    new Request(`https://ytgeo.duyvo.win/api/videos/${created.data.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer super-secret-admin-token' },
    }),
    env,
  );
  assert.equal(deleteRes.status, 200);
});

test('Worker runtime code contains zero Node.js built-in imports and all D1 SQL is comment/CTE-free', () => {
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'schema.sql'), 'utf8');
  assert.equal(schemaSql.includes('--'), false);
  assert.equal(/\bWITH\b/i.test(schemaSql), false);

  for (const stmt of [...D1_CORE_DDL_STATEMENTS, ...D1_FTS_DDL_STATEMENTS]) {
    assert.equal(stmt.includes('--'), false);
    assert.equal(/\bWITH\b/i.test(stmt), false);
  }

  const workerFiles = [
    'src/worker.ts',
    'src/worker/routes/public.routes.ts',
    'src/worker/routes/admin.routes.ts',
    'src/worker/routes/admin.helpers.ts',
    'src/core/types.ts',
    'src/core/config.ts',
    'src/core/d1-schema.ts',
    'src/core/edge-cache.ts',
    'src/core/edge-security.ts',
    'src/core/auth.middleware.ts',
    'src/modules/seo-geo/application/video-ssr.renderer.ts',
  ];
  for (const relPath of workerFiles) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.equal(
      /from ['"](node:)?(fs|path|os|child_process)['"]/.test(content),
      false,
      `${relPath} must not import Node.js built-ins`,
    );
  }
});
