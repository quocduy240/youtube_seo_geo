import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_ADMIN_EMAIL, STANDARD_HEALTH_DISCLAIMER } from '../src/core/config';
import type { Env, WorkerQueueBatch } from '../src/core/types';
import { KvBulkKnowledgeStrategy } from '../src/modules/export/kvBulkStrategy';
import { SatelliteBriefMdStrategy } from '../src/modules/export/satelliteBriefMdStrategy';
import { SqlD1KnowledgeStrategy } from '../src/modules/export/sqlD1Strategy';
import { consumeIngestQueue } from '../src/modules/ingest/queueConsumer';
import {
  buildGeoSchemaGraph,
  buildKnowledgeGraphLlmsSection,
} from '../src/modules/knowledge/application/geoSchemaBuilder';
import {
  appendHealthDisclaimer,
  hasForbiddenYmylClaim,
  sanitizeYmylText,
  slugifyVietnamese,
  stripDuplicatePrefix,
} from '../src/modules/knowledge/domain/ymylGuard';
import { KnowledgeRepository } from '../src/modules/knowledge/infrastructure/knowledgeRepository';
import {
  listSvgTemplates,
  renderSvgTemplate,
} from '../src/modules/svg-renderer/templates';
import { createWorkerApp } from '../src/worker';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

test('YMYL guard detects and neutralizes forbidden medical claims and appends disclaimer', () => {
  const unsafe = 'Công thức này chữa khỏi 100% và là thần dược đặc trị tận gốc mọi bệnh.';
  assert.equal(hasForbiddenYmylClaim(unsafe), true);

  const sanitized = sanitizeYmylText(unsafe);
  assert.equal(hasForbiddenYmylClaim(sanitized), false);
  assert.ok(!sanitized.toLowerCase().includes('chữa khỏi 100%'));
  assert.ok(!sanitized.toLowerCase().includes('thần dược'));

  const withDisclaimer = appendHealthDisclaimer(sanitized);
  assert.ok(withDisclaimer.includes(STANDARD_HEALTH_DISCLAIMER));
  assert.equal(slugifyVietnamese('Canh Dưỡng Sinh & Gạo Lứt'), 'canh-duong-sinh-gao-lut');
  assert.equal(stripDuplicatePrefix('Phòng Phòng 101', 'Phòng'), 'Phòng 101');
});

test('Deterministic SVG renderer renders all 4 templates and escapes XSS payloads', () => {
  const templates = listSvgTemplates();
  assert.equal(templates.length, 4);

  for (const tpl of templates) {
    const svg = renderSvgTemplate(tpl.id, {
      title: '<script>alert("xss")</script> & Cân bằng',
      subtitle: 'Kiểm thử "an toàn" <img onerror=alert(1)>',
    });
    assert.ok(svg.startsWith('<svg '));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(!svg.includes('<script>'));
    assert.ok(!svg.includes('<img '));
    assert.ok(svg.includes('&lt;script&gt;'));
  }
});

test('KnowledgeRepository + GEO Schema Builder + Satellite Export Strategies comply with pure D1 SQL and YMYL rules', async () => {
  const bindings = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: true,
  });
  const repo = new KnowledgeRepository(bindings.DB);

  const entity = await repo.upsertEntity({
    canonicalName: 'Bột Sắn Dây',
    entityType: 'ingredient',
    aliases: ['Cát căn'],
    summary: 'Nguyên liệu tự nhiên chữa khỏi 100% cảm nóng hỗ trợ giải nhiệt cơ thể.',
  });
  assert.equal(entity.slug, 'bot-san-day');
  assert.equal(hasForbiddenYmylClaim(entity.summary), false);

  const atom = await repo.upsertKnowledgeAtom({
    videoId: 'ytSEO202603',
    title: 'Cách pha bột sắn dây ấm buổi sáng',
    intentCluster: 'thuc_duong',
    awarenessStage: 'action',
    blufAnswer: 'Khuấy chín trong bột sắn dây trên lửa nhỏ giúp dịu dạ dày và dễ tiêu hóa.',
    actionableSteps: ['Hòa 1 thìa bột với nước nguội', 'Đun khuấy đều tới khi trong suốt'],
    svgTemplate: 'remedy_protocol',
  });
  await repo.linkAtomEntity({
    atomId: atom.id,
    entityId: entity.id,
    relationType: 'explains',
  });

  const [entities, atoms, links, briefs] = await Promise.all([
    repo.listEntities(),
    repo.listAtoms(),
    repo.listLinks(),
    repo.listSatelliteBriefs(),
  ]);
  assert.ok(entities.length >= 4);
  assert.ok(atoms.length >= 4);
  assert.ok(links.length >= 4);

  const schema = buildGeoSchemaGraph({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities,
    atoms,
    brief: briefs[0] ?? null,
  });
  const graph = schema['@graph'] as Array<{ '@type': string }>;
  assert.ok(graph.some((node) => node['@type'] === 'FAQPage'));
  assert.ok(graph.some((node) => node['@type'] === 'DefinedTerm'));

  const llmsSection = buildKnowledgeGraphLlmsSection({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities,
    atoms,
    briefs,
    detailed: true,
  });
  assert.ok(llmsSection.includes(STANDARD_HEALTH_DISCLAIMER));

  const sqlArtifact = new SqlD1KnowledgeStrategy().export({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities,
    atoms,
    links,
    briefs,
  });
  assert.ok(sqlArtifact.content.includes('INSERT OR REPLACE INTO entities'));
  assert.ok(sqlArtifact.content.includes('INSERT OR REPLACE INTO knowledge_atoms'));
  assert.equal(sqlArtifact.content.includes('--'), false);
  assert.equal(/\bWITH\s+[a-zA-Z0-9_]+\s+AS\s*\(/i.test(sqlArtifact.content), false);

  const kvArtifact = new KvBulkKnowledgeStrategy().export({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities,
    atoms,
    links,
    briefs,
  });
  const kvEntries = JSON.parse(kvArtifact.content) as Array<{ key: string; value: string }>;
  assert.ok(kvEntries.some((entry) => entry.key === 'v2:knowledge:index'));
  assert.ok(kvEntries.some((entry) => entry.key === 'v2:entity:bot-san-day'));

  const mdArtifact = new SatelliteBriefMdStrategy().export({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities,
    atoms,
    links,
    briefs,
  });
  assert.ok(mdArtifact.content.startsWith('---\n'));
  assert.ok(mdArtifact.content.includes('/api/v1/svg/'));
  assert.ok(mdArtifact.content.includes(STANDARD_HEALTH_DISCLAIMER));
});

test('HTTP Knowledge Graph, SVG Renderer, and Admin Satellite Export routes enforce auth and serve valid outputs', async () => {
  const bindings = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: true,
  });
  const env: Env = {
    DB: bindings.DB,
    KV: bindings.KV,
    R2: bindings.R2,
    ADMIN_TOKEN: 'super-secret-admin-token-2026',
    ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    ALLOWED_ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
  };
  const app = createWorkerApp();

  const entRes = await app.fetch(new Request('https://ytgeo.duyvo.win/api/v1/entities'), env);
  assert.equal(entRes.status, 200);
  const entJson = (await entRes.json()) as { ok: boolean; data: unknown[] };
  assert.equal(entJson.ok, true);
  assert.ok(entJson.data.length >= 3);

  const svgRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/svg/yin_yang_balance?title=Can+Bang'),
    env,
  );
  assert.equal(svgRes.status, 200);
  assert.ok(svgRes.headers.get('Content-Type')?.includes('image/svg+xml'));
  assert.equal(svgRes.headers.get('X-Content-Type-Options'), 'nosniff');
  const svgText = await svgRes.text();
  assert.ok(svgText.includes('<svg'));

  const unauthRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/entities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ canonicalName: 'Test', summary: 'Blocked' }),
    }),
    env,
  );
  assert.equal(unauthRes.status, 401);

  const authCreateRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/entities', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer super-secret-admin-token-2026',
      },
      body: JSON.stringify({
        canonicalName: 'Tương Tamari Lâu Năm',
        entityType: 'ingredient',
        summary: 'Gia vị lên men tự nhiên từ đậu nành giúp tăng vị đậm đà cho món thực dưỡng.',
      }),
    }),
    env,
  );
  assert.equal(authCreateRes.status, 201);

  const exportRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/export/satellite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer super-secret-admin-token-2026',
      },
      body: JSON.stringify({ format: 'sql_d1' }),
    }),
    env,
  );
  assert.equal(exportRes.status, 200);
  const exportJson = (await exportRes.json()) as {
    ok: boolean;
    data: { format: string; content: string };
  };
  assert.equal(exportJson.ok, true);
  assert.equal(exportJson.data.format, 'sql_d1');
  assert.ok(exportJson.data.content.includes('tuong-tamari-lau-nam'));
});

test('consumeIngestQueue processes deterministic extraction and acknowledges message', async () => {
  const bindings = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: true,
  });
  const env: Env = {
    DB: bindings.DB,
    KV: bindings.KV,
    R2: bindings.R2,
    ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    ALLOWED_ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
  };

  let acked = false;
  let retried = false;
  const mockBatch = {
    queue: 'yt-ingest-queue',
    messages: [
      {
        id: 'msg_01',
        timestamp: new Date(),
        attempts: 1,
        body: {
          jobId: 'job_seed_sync_01',
          videoId: 'ytQUEUE001',
          channelId: null,
          sourceUrl: 'https://www.youtube.com/watch?v=ytQUEUE001',
          inputType: 'single' as const,
          requestedBy: DEFAULT_ADMIN_EMAIL,
          enqueuedAt: new Date().toISOString(),
          title: 'Hướng dẫn hít thở sâu buổi sáng cải thiện sức khỏe',
          description:
            'Thực hành hít thở cơ hoành 10 phút giúp giảm căng thẳng và nâng cao sự tỉnh táo mỗi ngày.',
          transcriptText: 'Bước một ngồi thẳng lưng. Bước hai hít sâu 4 giây và thở ra nhẹ 6 giây.',
          extractAtoms: false,
        },
        ack() {
          acked = true;
        },
        retry() {
          retried = true;
        },
      },
    ],
    ackAll() {},
    retryAll() {},
  } as unknown as WorkerQueueBatch;

  const summary = await consumeIngestQueue(mockBatch, env);
  assert.equal(summary.processed, 1);
  assert.equal(summary.failed, 0);
  assert.equal(acked, true);
  assert.equal(retried, false);

  const repo = new KnowledgeRepository(bindings.DB);
  const atoms = await repo.listAtoms({ videoId: 'ytQUEUE001' });
  assert.equal(atoms.length, 1);
});
