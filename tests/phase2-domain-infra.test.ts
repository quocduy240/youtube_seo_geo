import test from 'node:test';
import assert from 'node:assert/strict';
import type { D1Database, KVNamespace, R2Bucket } from '@cloudflare/workers-types';
import {
  clearJwksCache,
  resolveAuthenticatedAdmin,
} from '../src/core/auth.middleware';
import { ForbiddenError, RateLimitError, UnauthorizedError } from '../src/core/errors';
import { redactSensitiveMeta } from '../src/core/logger';
import { parseYouTubeUrl } from '../src/modules/ingest/infrastructure/youtube-url.parser';
import {
  YouTubeFetcher,
  parseTimedTextXml,
  parseYouTubeRssXml,
} from '../src/modules/ingest/infrastructure/youtube.fetcher';
import { R2RawStorageRepository } from '../src/modules/ingest/infrastructure/r2-raw.repo';
import {
  D1VideoRepository,
  sanitizeFts5Query,
} from '../src/modules/knowledge/infrastructure/d1-video.repo';
import { KVVideoCache } from '../src/modules/knowledge/infrastructure/kv-video.cache';
import {
  buildVideoJsonLd,
  clampMetaDescription,
  clampSeoTitle,
  parseTimestampToSeconds,
  toVietnameseSeoSlug,
} from '../src/modules/seo-geo/domain/seo-geo.schema';
import { GeminiSeoGeoClient } from '../src/modules/seo-geo/infrastructure/gemini-seo.client';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createSignedRs256Jwt(payload: Record<string, unknown>, kid = 'test-kid') {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );

  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
  };
  publicJwk.kid = kid;
  publicJwk.alg = 'RS256';

  const encoder = new TextEncoder();
  const headerSeg = toBase64Url(encoder.encode(JSON.stringify({ alg: 'RS256', kid })));
  const payloadSeg = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signingInput = encoder.encode(`${headerSeg}.${payloadSeg}`);
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keyPair.privateKey,
    signingInput,
  );
  const sigSeg = toBase64Url(new Uint8Array(signature));
  return { token: `${headerSeg}.${payloadSeg}.${sigSeg}`, publicJwk };
}

function createMockKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

function createMockR2(): R2Bucket {
  const store = new Map<string, string>();
  return {
    put: async (key: string, value: string) => {
      store.set(key, value);
      return null;
    },
    get: async (key: string) => {
      const value = store.get(key);
      if (value === undefined) return null;
      return { text: async () => value };
    },
  } as unknown as R2Bucket;
}

test('parseYouTubeUrl parses channels, /streams, playlists, videos and blocks SSRF hosts', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/@bacsi.health/streams'), {
    inputType: 'channel',
    channelHandle: '@bacsi.health',
    isStreamsTab: true,
    canonicalUrl: 'https://www.youtube.com/@bacsi.health/streams',
  });

  assert.deepEqual(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), {
    inputType: 'single',
    videoId: 'dQw4w9WgXcQ',
    canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });

  assert.deepEqual(
    parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890abcdef'),
    {
      inputType: 'playlist',
      playlistId: 'PL1234567890abcdef',
      canonicalUrl: 'https://www.youtube.com/playlist?list=PL1234567890abcdef',
    },
  );

  assert.throws(() => parseYouTubeUrl('http://169.254.169.254/latest/meta-data'));
  assert.throws(() => parseYouTubeUrl('http://localhost:3000/watch?v=dQw4w9WgXcQ'));
  assert.throws(() => parseYouTubeUrl('https://evil.example.com/watch?v=dQw4w9WgXcQ'));
  assert.throws(() => parseYouTubeUrl('javascript:alert(1)'));
});

test('YouTube RSS and timedtext XML parsers extract video IDs and clean Vietnamese captions', () => {
  const rss = `
    <feed>
      <author><name>Kênh Sức Khỏe &amp; Đời Sống</name></author>
      <entry><yt:channelId>UC1234567890123456789012</yt:channelId><yt:videoId>abcDEF12345</yt:videoId></entry>
      <entry><yt:videoId>xyz98765432</yt:videoId></entry>
    </feed>
  `;
  const parsedRss = parseYouTubeRssXml(rss);
  assert.equal(parsedRss.channelId, 'UC1234567890123456789012');
  assert.equal(parsedRss.channelName, 'Kênh Sức Khỏe & Đời Sống');
  assert.deepEqual(parsedRss.videoIds, ['abcDEF12345', 'xyz98765432']);

  const captionXml =
    '<transcript><text start="0">Xin chào &amp; cảm ơn</text><text start="4">Bài học <b>số 1</b></text></transcript>';
  assert.equal(parseTimedTextXml(captionXml), 'Xin chào & cảm ơn\nBài học số 1');
});

test('YouTubeFetcher fetches video details via oEmbed fallback cleanly', async () => {
  const fetcher = new YouTubeFetcher({
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oembed')) {
        return new Response(
          JSON.stringify({
            title: 'Hướng dẫn thiền định buổi sáng',
            author_name: 'Chuyên gia A',
            thumbnail_url: 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg',
          }),
          { status: 200 },
        );
      }
      return new Response('<html></html>', { status: 200 });
    }) as typeof fetch,
  });

  const video = await fetcher.fetchVideoDetails('abcDEF12345');
  assert.equal(video.videoId, 'abcDEF12345');
  assert.equal(video.title, 'Hướng dẫn thiền định buổi sáng');
  assert.equal(video.channelName, 'Chuyên gia A');
  assert.equal(video.source, 'youtube_oembed');
});

test('resolveAuthenticatedAdmin enforces RS256 CF Access JWT in production and email lock', async () => {
  clearJwksCache();
  const teamDomain = 'https://myteam.cloudflareaccess.com';
  const aud = 'test-aud-tag';
  const nowSec = Math.floor(Date.now() / 1000);

  const { token: validJwt, publicJwk } = await createSignedRs256Jwt({
    email: 'quocduy240@gmail.com',
    aud: [aud],
    iss: teamDomain,
    exp: nowSec + 300,
  });

  const prodReq = new Request('https://api.example.com/api/ingest', {
    headers: { 'Cf-Access-Jwt-Assertion': validJwt },
  });
  const verified = await resolveAuthenticatedAdmin(
    prodReq,
    {
      ENVIRONMENT: 'production',
      ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
      CF_ACCESS_TEAM_DOMAIN: teamDomain,
      CF_ACCESS_AUD: aud,
    },
    { jwksOverride: [publicJwk] },
  );
  assert.equal(verified.email, 'quocduy240@gmail.com');
  assert.equal(verified.source, 'cf-access-jwt');

  const spoofedProdReq = new Request('https://api.example.com/api/ingest', {
    headers: { 'X-Dev-Admin-Email': 'quocduy240@gmail.com' },
  });
  await assert.rejects(
    () =>
      resolveAuthenticatedAdmin(spoofedProdReq, {
        ENVIRONMENT: 'production',
        ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
      }),
    UnauthorizedError,
  );

  const { token: otherUserJwt, publicJwk: otherJwk } = await createSignedRs256Jwt({
    email: 'intruder@gmail.com',
    aud: [aud],
    iss: teamDomain,
    exp: nowSec + 300,
  });
  const forbiddenReq = new Request('https://api.example.com/api/ingest', {
    headers: { 'Cf-Access-Jwt-Assertion': otherUserJwt },
  });
  await assert.rejects(
    () =>
      resolveAuthenticatedAdmin(
        forbiddenReq,
        {
          ENVIRONMENT: 'production',
          ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
          CF_ACCESS_TEAM_DOMAIN: teamDomain,
          CF_ACCESS_AUD: aud,
        },
        { jwksOverride: [otherJwk] },
      ),
    ForbiddenError,
  );

  const devReq = new Request('http://localhost:3000/api/ingest', {
    headers: { 'X-Dev-Admin-Email': 'quocduy240@gmail.com' },
  });
  const devAdmin = await resolveAuthenticatedAdmin(devReq, {
    ENVIRONMENT: 'development',
    ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
  });
  assert.equal(devAdmin.email, 'quocduy240@gmail.com');
  assert.equal(devAdmin.source, 'dev-header');
});

test('SEO/GEO domain utilities generate Vietnamese slugs, enforce length limits, and build JSON-LD', () => {
  assert.equal(
    toVietnameseSeoSlug('Đông Y & Sức Khỏe Đường Ruột 2026!'),
    'dong-y-suc-khoe-duong-ruot-2026',
  );
  assert.ok(clampSeoTitle('A '.repeat(50)).length <= 65);
  assert.ok(clampMetaDescription('Word '.repeat(50)).length <= 160);
  assert.equal(parseTimestampToSeconds('02:35'), 155);
  assert.equal(parseTimestampToSeconds('1:05:10'), 3910);

  const jsonLd = buildVideoJsonLd(
    {
      videoId: 'abcDEF12345',
      slug: 'suc-khoe-duong-ruot',
      title: 'Sức khỏe đường ruột',
      seoTitle: 'Sức khỏe đường ruột chuẩn khoa học',
      metaDescription: 'Hướng dẫn chăm sóc hệ vi sinh đường ruột.',
      thumbnailUrl: 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg',
      publishedAt: '2026-01-10T00:00:00Z',
      durationIso: 'PT15M20S',
      youtubeUrl: 'https://www.youtube.com/watch?v=abcDEF12345',
      embedUrl: 'https://www.youtube.com/embed/abcDEF12345',
      speaker: 'BS Nguyễn Văn A',
      timeline: [{ time: '01:30', topic: 'Hệ vi sinh là gì' }],
      faq: [{ q: 'Nên ăn gì tốt cho đường ruột?', a: 'Bổ sung chất xơ hòa tan và thực phẩm lên men.' }],
    },
    'https://knowledge.example.com',
  );

  assert.equal(jsonLd['@context'], 'https://schema.org');
  const graph = jsonLd['@graph'] as Array<Record<string, unknown>>;
  assert.equal(graph.length, 2);
  assert.equal(graph[0]['@type'], 'VideoObject');
  assert.equal(graph[1]['@type'], 'FAQPage');
});

test('D1VideoRepository sanitizes FTS5 queries and emits clean parameterized SQL', async () => {
  assert.equal(sanitizeFts5Query('sức khỏe "đường" OR ruột*'), '"sức"* "khỏe"* "đường"* "ruột"*');
  assert.equal(sanitizeFts5Query('AND OR NOT ""'), '');

  const executedQueries: Array<{ sql: string; params: unknown[] }> = [];
  const mockDb = {
    prepare: (sql: string) => ({
      bind: (...params: unknown[]) => {
        executedQueries.push({ sql, params });
        return {
          first: async () => ({ total: 0 }),
          all: async () => ({ results: [] }),
          run: async () => ({ meta: { changes: 1 } }),
        };
      },
    }),
  } as unknown as D1Database;

  const repo = new D1VideoRepository(mockDb);
  await repo.searchSummaries({ query: 'thiền định', category: 'Sức khỏe', page: 1, limit: 10 });

  assert.equal(executedQueries.length, 2);
  for (const q of executedQueries) {
    assert.equal(q.sql.includes('--'), false);
    assert.equal(/\bWITH\b/i.test(q.sql), false);
    assert.match(q.sql, /videos_fts MATCH \?/);
    assert.equal(q.params[0], '"thiền"* "định"*');
  }
});

test('R2RawStorageRepository and KVVideoCache persist and invalidate records', async () => {
  const r2 = new R2RawStorageRepository(createMockR2());
  const rawKey = await r2.saveRawVideo('UC123', 'abcDEF12345', {
    videoId: 'abcDEF12345',
    channelId: 'UC123',
    channelName: 'Test',
    title: 'Test Video',
    description: 'Desc',
    publishedAt: null,
    durationIso: null,
    youtubeUrl: 'https://www.youtube.com/watch?v=abcDEF12345',
    embedUrl: 'https://www.youtube.com/embed/abcDEF12345',
    thumbnailUrl: null,
    tags: [],
    transcriptText: null,
    source: 'youtube_oembed',
    fetchedAt: new Date().toISOString(),
  });
  const loaded = await r2.getRawVideo(rawKey);
  assert.equal(loaded?.videoId, 'abcDEF12345');

  const cache = new KVVideoCache(createMockKv());
  await cache.setLlmsTxt('# Knowledge Base', false);
  assert.equal(await cache.getLlmsTxt(false), '# Knowledge Base');
  await cache.invalidateGeoCaches();
  assert.equal(await cache.getLlmsTxt(false), null);
});

test('GeminiSeoGeoClient validates structured output and enforces KV AI quota limits', async () => {
  const kv = createMockKv();
  const client = new GeminiSeoGeoClient({
    apiKey: 'mock-server-key',
    kv,
    hourlyLimit: 1,
    dailyLimit: 5,
    siteUrl: 'https://knowledge.example.com',
    interactionRunner: async () =>
      JSON.stringify({
        slug: 'Lợi ích Thiền Định Sáng',
        seoTitle: 'Lợi ích của thiền định buổi sáng giúp giảm căng thẳng hiệu quả',
        metaDescription: 'Khám phá lợi ích khoa học của thiền định 10 phút mỗi sáng.',
        speaker: 'BS Minh',
        category: 'Sức khỏe tinh thần',
        tldrSummary:
          'Thiền định 10 phút mỗi sáng giúp giảm cortisol và cải thiện sự tập trung. Thực hành đều đặn hỗ trợ giấc ngủ sâu hơn.',
        entities: ['Thiền định', 'Cortisol', 'Giấc ngủ'],
        timeline: [{ time: '00:30', topic: 'Cơ chế giảm căng thẳng' }],
        keyTakeaways: ['Bắt đầu với 5-10 phút mỗi sáng'],
        faq: [
          {
            q: 'Nên thiền bao lâu mỗi ngày?',
            a: 'Người mới nên duy trì 10 phút mỗi sáng để hình thành thói quen bền vững.',
          },
        ],
        keywords: ['thiền định buổi sáng', 'giảm stress'],
      }),
  });

  const sampleRaw = {
    videoId: 'abcDEF12345',
    channelId: 'UC123',
    channelName: 'BS Minh',
    title: 'Lợi ích thiền định buổi sáng',
    description: 'Chi tiết lợi ích thiền định.',
    publishedAt: '2026-01-15T00:00:00Z',
    durationIso: 'PT10M00S',
    youtubeUrl: 'https://www.youtube.com/watch?v=abcDEF12345',
    embedUrl: 'https://www.youtube.com/embed/abcDEF12345',
    thumbnailUrl: 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg',
    tags: ['thien'],
    transcriptText: 'Xin chào các bạn...',
    source: 'youtube_api' as const,
    fetchedAt: new Date().toISOString(),
  };

  const enriched = await client.enrichVideo(sampleRaw);
  assert.equal(enriched.slug, 'loi-ich-thien-dinh-sang');
  assert.ok(enriched.seoTitle.length <= 65);
  assert.equal(enriched.schemaJsonLd['@context'], 'https://schema.org');

  await assert.rejects(() => client.enrichVideo(sampleRaw), RateLimitError);
});

test('redactSensitiveMeta redacts secrets recursively before logging', () => {
  const redacted = redactSensitiveMeta({
    videoId: 'abc123',
    apiKey: 'secret-1',
    nested: { authorization: 'Bearer xyz', safe: 'ok' },
  });
  assert.deepEqual(redacted, {
    videoId: 'abc123',
    apiKey: '[REDACTED]',
    nested: { authorization: '[REDACTED]', safe: 'ok' },
  });
});
