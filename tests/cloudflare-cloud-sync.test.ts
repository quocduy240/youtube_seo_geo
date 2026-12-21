import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildKvKey } from '../src/core/config';
import type { Env } from '../src/core/types';
import { IngestYouTubeUseCase } from '../src/modules/ingest/application/ingest-video.usecase';
import type {
  DiscoveredChannel,
  RawYouTubeVideo,
  YouTubeFetcherPort,
} from '../src/modules/ingest/domain/ingest.types';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from '../src/modules/ingest/infrastructure/d1-job.repo';
import { R2RawStorageRepository } from '../src/modules/ingest/infrastructure/r2-raw.repo';
import { D1VideoRepository } from '../src/modules/knowledge/infrastructure/d1-video.repo';
import { GeminiAtomExtractor } from '../src/modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeRepository } from '../src/modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../src/modules/knowledge/infrastructure/kv-video.cache';
import { createWorkerApp } from '../src/worker/app';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

const ADMIN_TOKEN = 'cf-cloud-sync-test-secret-2026';

function createTestEnv(options?: { seed?: boolean }): Env {
  const bindings = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: options?.seed ?? true,
  });
  return {
    DB: bindings.DB,
    KV: bindings.KV,
    R2: bindings.R2,
    ADMIN_TOKEN,
    ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
    ENVIRONMENT: 'production',
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
  };
}

test('Cloudflare KV L2 read-through cache serves Knowledge Graph & Compiler routes and invalidates on writes', async () => {
  const env = createTestEnv({ seed: true });
  const app = createWorkerApp();

  const firstSchema = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/schema'),
    env,
  );
  assert.equal(firstSchema.status, 200);
  assert.equal(firstSchema.headers.get('X-KV-Cache'), 'MISS');

  const secondSchema = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/schema'),
    env,
  );
  assert.equal(secondSchema.status, 200);
  assert.equal(secondSchema.headers.get('X-KV-Cache'), 'HIT');

  const firstCoverage = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/coverage'),
    env,
  );
  assert.equal(firstCoverage.status, 200);
  assert.equal(firstCoverage.headers.get('X-KV-Cache'), 'MISS');

  const secondCoverage = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/coverage'),
    env,
  );
  assert.equal(secondCoverage.status, 200);
  assert.equal(secondCoverage.headers.get('X-KV-Cache'), 'HIT');

  const createEntity = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/entities', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        canonicalName: 'Trà Gạo Lứt Rang',
        entityType: 'herb',
        summary: 'Thức uống thực dưỡng giúp làm ấm tỳ vị và hỗ trợ tiêu hóa.',
      }),
    }),
    env,
  );
  assert.equal(createEntity.status, 201);

  const thirdSchema = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/schema'),
    env,
  );
  assert.equal(thirdSchema.status, 200);
  assert.equal(thirdSchema.headers.get('X-KV-Cache'), 'MISS');
});

test('IngestYouTubeUseCase auto-archives raw payload & transcript to R2 and auto-populates D1 Knowledge Graph', async () => {
  const env = createTestEnv({ seed: false });
  const testChannel: DiscoveredChannel = {
    id: 'UC_REAL_CF_0001',
    handle: '@real-health-vn',
    name: 'Thực Dưỡng Chuẩn Khoa Học',
    url: 'https://www.youtube.com/@real-health-vn',
  };
  const fakeFetcher: YouTubeFetcherPort = {
    async resolveChannel() {
      return testChannel;
    },
    async discoverVideoIds() {
      return { channel: testChannel, videoIds: ['dQw4w9WgXcQ'] };
    },
    async fetchVideoDetails(videoId): Promise<RawYouTubeVideo> {
      return {
        videoId,
        channelId: 'UC_REAL_CF_0001',
        channelName: 'Chuyên gia Dinh dưỡng',
        title: 'Cách uống bột sắn dây và trà gạo lứt đúng nhịp sinh học',
        description:
          'Hướng dẫn cách pha bột sắn dây chín kỹ và nhai gạo lứt giúp hỗ trợ tiêu hóa khỏe mạnh mỗi ngày.',
        publishedAt: '2026-12-20T08:00:00Z',
        durationIso: 'PT12M00S',
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        tags: ['bột sắn dây', 'gạo lứt', 'tiêu hóa'],
        transcriptText:
          '00:00 Giới thiệu cách pha bột sắn dây chín trong.\n02:15 Nên uống ấm sau bữa ăn 30 phút để êm dạ dày.',
        source: 'youtube_api',
        fetchedAt: '2026-12-20T09:00:00Z',
      };
    },
  };

  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const useCase = new IngestYouTubeUseCase({
    fetcher: fakeFetcher,
    rawStorage: new R2RawStorageRepository(env.R2),
    jobRepo: new D1IngestJobRepository(env.DB),
    channelRepo: new D1ChannelRepository(env.DB),
    videoRepo: new D1VideoRepository(env.DB),
    cache: new KVVideoCache(env.KV),
    knowledgeRepo,
    atomExtractor: new GeminiAtomExtractor({ kv: env.KV, dailyLimit: 50 }),
    siteUrl: 'https://ytgeo.duyvo.win',
  });

  const result = await useCase.execute({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    maxVideos: 1,
    enrichWithAi: false,
  });

  assert.equal(result.videos.length, 1);
  assert.ok(result.videos[0].r2RawKey);
  assert.ok(result.videos[0].r2TranscriptKey);

  const storedRaw = await env.R2.get(result.videos[0].r2RawKey!);
  assert.ok(storedRaw);
  assert.ok((await storedRaw.text()).includes('dQw4w9WgXcQ'));

  const atoms = await knowledgeRepo.listAtoms({ videoId: 'dQw4w9WgXcQ', status: 'all' });
  const entities = await knowledgeRepo.listEntities({ limit: 20 });
  assert.ok(atoms.length >= 1, 'Expected auto-extracted knowledge atoms');
  assert.ok(entities.length >= 1, 'Expected auto-extracted entities');
});

test('Cloudflare Backup -> R2 Snapshot -> Import into fresh D1 + R2 -> Warmup KV v3 round-trip', async () => {
  const sourceEnv = createTestEnv({ seed: true });
  const app = createWorkerApp();

  const unauthBackup = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/cloud/backup', { method: 'POST' }),
    sourceEnv,
  );
  assert.equal(unauthBackup.status, 401);

  const backupRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/cloud/backup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    }),
    sourceEnv,
  );
  assert.equal(backupRes.status, 201);
  const backupJson = (await backupRes.json()) as {
    ok: boolean;
    data: { r2Key: string; downloadUrl: string; counts: Record<string, number> };
  };
  assert.equal(backupJson.ok, true);
  assert.ok(backupJson.data.r2Key.startsWith('backups/'));
  assert.ok(backupJson.data.counts.videos >= 1);
  assert.ok(backupJson.data.counts.entities >= 1);

  const blockedPublicR2 = await app.fetch(
    new Request(`https://ytgeo.duyvo.win/api/files/${backupJson.data.r2Key}`),
    sourceEnv,
  );
  assert.equal(blockedPublicR2.status, 404);

  const unauthDownload = await app.fetch(
    new Request(`https://ytgeo.duyvo.win${backupJson.data.downloadUrl}`),
    sourceEnv,
  );
  assert.equal(unauthDownload.status, 401);

  const r2FileRes = await app.fetch(
    new Request(`https://ytgeo.duyvo.win${backupJson.data.downloadUrl}`, {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    }),
    sourceEnv,
  );
  assert.equal(r2FileRes.status, 200);
  assert.equal(r2FileRes.headers.get('Cache-Control'), 'no-store');
  const snapshotPayload = await r2FileRes.text();

  const targetEnv = createTestEnv({ seed: false });
  const importRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/cloud/import', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: snapshotPayload,
    }),
    targetEnv,
  );
  assert.equal(importRes.status, 201);
  const importJson = (await importRes.json()) as {
    ok: boolean;
    data: { imported: Record<string, number>; warmedKeys: string[] };
  };
  assert.equal(importJson.data.imported.videos, backupJson.data.counts.videos);
  assert.equal(importJson.data.imported.entities, backupJson.data.counts.entities);
  assert.equal(importJson.data.imported.atoms, backupJson.data.counts.atoms);
  assert.ok(importJson.data.imported.r2Archived >= backupJson.data.counts.videos);
  assert.ok(importJson.data.warmedKeys.includes('kg:schema'));
  assert.ok(importJson.data.warmedKeys.includes('bootstrap'));

  assert.ok(await targetEnv.KV.get(buildKvKey.bootstrap()));
  assert.ok(await targetEnv.KV.get(buildKvKey.kgSchema()));
  assert.ok(await targetEnv.KV.get(buildKvKey.kgCoverage()));

  const warmupRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/cloud/warmup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    }),
    targetEnv,
  );
  assert.equal(warmupRes.status, 200);
  const warmupJson = (await warmupRes.json()) as {
    ok: boolean;
    data: { warmedKeys: string[]; totalBytes: number };
  };
  assert.equal(warmupJson.data.warmedKeys.length, 9);
  assert.ok(warmupJson.data.totalBytes > 500);
});

test('Production Worker runtime entrypoints never import preview-store or mock seed data', () => {
  const productionFiles = [
    'src/worker.ts',
    'src/index.ts',
    'src/worker/app.ts',
    'src/worker/routes/public.routes.ts',
    'src/worker/routes/admin.routes.ts',
    'src/worker/routes/knowledge-graph.routes.ts',
    'src/worker/routes/knowledge-compiler.routes.ts',
    'src/worker/routes/cloud-sync.routes.ts',
  ];
  for (const relPath of productionFiles) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.ok(
      !content.includes('preview-store') && !content.includes('preview-knowledge-store'),
      `Production Worker file ${relPath} must not import local preview stores`,
    );
  }
});
