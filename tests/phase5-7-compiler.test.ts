import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { STANDARD_HEALTH_DISCLAIMER } from '../src/core/config';
import type { Env } from '../src/core/types';
import { SatelliteBriefMdStrategy } from '../src/modules/export/satelliteBriefMdStrategy';
import { VideoScriptJsonStrategy } from '../src/modules/export/videoScriptStrategy';
import {
  pushSignedSatelliteWebhook,
  signHmacSha256Hex,
  validatePublicWebhookUrl,
} from '../src/modules/knowledge/infrastructure/webhookPush';
import { createWorkerApp, runScheduledMaintenance } from '../src/worker/app';
import { KnowledgeHubCore } from '../src/worker/knowledge-hub.rpc';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

function createTestEnv(siteUrl = 'https://ytgeo.duyvo.win'): Env {
  const bindings = createLocalCloudflareBindings({ siteUrl, seed: true });
  return {
    DB: bindings.DB,
    KV: bindings.KV,
    R2: bindings.R2,
    ADMIN_TOKEN: 'test-compiler-admin-token-2026',
    WEBHOOK_SIGNING_SECRET: 'test-webhook-hmac-secret-2026',
    ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
    ENVIRONMENT: 'production',
    PUBLIC_SITE_URL: siteUrl,
    AI_DAILY_LIMIT: '50',
  };
}

test('Phase 3 SQL migration 0003_workflow_and_targets.sql is pure D1 SQL (no -- comments, no WITH)', () => {
  const sqlPath = path.resolve(process.cwd(), 'migrations/0003_workflow_and_targets.sql');
  const sql = fs.readFileSync(sqlPath, 'utf-8');
  assert.equal(sql.includes('--'), false, 'Migration must not contain -- comments');
  assert.equal(/\bWITH\b/i.test(sql), false, 'Migration must not contain WITH CTEs');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS satellite_targets/i);
  assert.match(sql, /ADD COLUMN status TEXT/i);
  assert.match(sql, /ADD COLUMN needs_enrich INTEGER/i);
});

test('Phase 3 Manual Transcript Upload normalizes NFC, writes R2, marks needs_enrich=1, and rejects invalid extension', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const badRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/videos/ytSEO202603/transcript', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ filename: 'malware.exe', content: 'abc' }),
    }),
    env,
  );
  assert.equal(badRes.status, 400);

  const nfdText = '1\n00:00:01,000 --> 00:00:05,000\nCanh Du\u031Bo\u031Bng Sinh ho\u0302\u0303 tro\u031B\u0323 tie\u0302u ho\u0301a\n';
  const okRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/videos/ytSEO202603/transcript', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ filename: 'canh-duong-sinh.srt', content: nfdText }),
    }),
    env,
  );
  assert.equal(okRes.status, 201);
  const body = (await okRes.json()) as {
    ok: boolean;
    data: { r2TranscriptKey: string; transcriptSource: string; needsEnrich: boolean };
  };
  assert.equal(body.ok, true);
  assert.equal(body.data.r2TranscriptKey, 'transcripts/ytSEO202603.txt');
  assert.equal(body.data.transcriptSource, 'manual');
  assert.equal(body.data.needsEnrich, true);

  const stored = await env.R2.get('transcripts/ytSEO202603.txt');
  assert.ok(stored);
  const storedText = await stored.text();
  assert.equal(storedText, storedText.normalize('NFC'));
});

test('Phase 3 YMYL Atom Workflow excludes drafts from public /api/v1/knowledge/llms unless approved or admin includeDraft=1', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const publicBefore = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/llms'),
    env,
  );
  assert.equal(publicBefore.status, 200);
  const textBefore = await publicBefore.text();
  assert.ok(textBefore.includes('Cách nấu Canh Dưỡng Sinh'));
  assert.equal(
    textBefore.includes('Xây dựng Vòng lặp Thói quen Sáng'),
    false,
    'Draft atom must not appear in public /api/v1/knowledge/llms',
  );

  const adminDraftView = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/llms?includeDraft=1', {
      headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` },
    }),
    env,
  );
  assert.equal(adminDraftView.status, 200);
  const adminText = await adminDraftView.text();
  assert.ok(adminText.includes('Xây dựng Vòng lặp Thói quen Sáng'));

  const patchRes = await app.fetch(
    new Request(
      'https://ytgeo.duyvo.win/api/v1/atoms/atom_thoi-quen-buoi-sang-tra-binh-minh/status',
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${env.ADMIN_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: 'approved' }),
      },
    ),
    env,
  );
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()) as {
    data: { status: string; reviewerEmail: string | null };
  };
  assert.equal(patched.data.status, 'approved');
  assert.equal(patched.data.reviewerEmail, 'quocduy240@gmail.com');

  const publicAfter = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/llms?full=1'),
    env,
  );
  const textAfter = await publicAfter.text();
  assert.ok(textAfter.includes('Xây dựng Vòng lặp Thói quen Sáng'));
});

test('Phase 3 Entity Merge atomically migrates links, aliases, briefs and removes source entity', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const mergeRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/entities/merge', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sourceEntityId: 'ent_tra-binh-minh',
        targetEntityId: 'ent_canh-duong-sinh',
      }),
    }),
    env,
  );
  assert.equal(mergeRes.status, 200);
  const mergeBody = (await mergeRes.json()) as {
    data: { mergedIntoId: string; movedLinks: number; updatedBriefs: number };
  };
  assert.equal(mergeBody.data.mergedIntoId, 'ent_canh-duong-sinh');
  assert.ok(mergeBody.data.movedLinks >= 1);
  assert.ok(mergeBody.data.updatedBriefs >= 1);

  const entitiesRes = await app.fetch(new Request('https://ytgeo.duyvo.win/api/v1/entities'), env);
  const entitiesBody = (await entitiesRes.json()) as {
    data: Array<{ id: string; aliases: string[] }>;
  };
  assert.equal(
    entitiesBody.data.some((e) => e.id === 'ent_tra-binh-minh'),
    false,
  );
  const target = entitiesBody.data.find((e) => e.id === 'ent_canh-duong-sinh');
  assert.ok(target);
  assert.ok(target.aliases.includes('Trà Bình Minh'));
});

test('Phase 4 Content Gap Heatmap & SatelliteBriefMdStrategy auto-suggested internal links', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const gapRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/gap-matrix'),
    env,
  );
  assert.equal(gapRes.status, 200);
  const gapBody = (await gapRes.json()) as {
    data: Array<{
      entitySlug: string;
      counts: Record<string, number>;
      missingStages: string[];
    }>;
  };
  assert.ok(gapBody.data.length >= 3);
  const canhRow = gapBody.data.find((r) => r.entitySlug === 'canh-duong-sinh');
  assert.ok(canhRow);
  assert.equal(canhRow.counts.product_aware, 1);
  assert.ok(canhRow.missingStages.includes('unaware'));

  const strategy = new SatelliteBriefMdStrategy();
  const md = strategy.export({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities: [
      {
        id: 'ent_1',
        slug: 'canh-duong-sinh',
        canonicalName: 'Canh Dưỡng Sinh',
        entityType: 'ingredient',
        aliases: [],
        summary: 'Thức uống rau củ thực dưỡng.',
        attributes: {},
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
      {
        id: 'ent_2',
        slug: 'gao-lut',
        canonicalName: 'Gạo Lứt',
        entityType: 'ingredient',
        aliases: [],
        summary: 'Ngũ cốc nguyên cám giàu chất xơ.',
        attributes: {},
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
    ],
    atoms: [
      {
        id: 'atom_1',
        videoId: 'v1',
        slug: 'cach-nau-canh-duong-sinh',
        title: 'Cách nấu Canh Dưỡng Sinh',
        intentCluster: 'thuc_duong',
        awarenessStage: 'action',
        blufAnswer: 'Đun nhỏ lửa 60 phút.',
        actionableSteps: ['Rửa sạch nguyên vỏ'],
        evidenceQuote: 'Giữ nguyên vỏ rau củ.',
        startSec: 10,
        endSec: 90,
        speaker: 'BS. Lan Anh',
        ymylDisclaimerRequired: true,
        svgTemplate: 'remedy_protocol',
        svgData: null,
        status: 'approved',
        reviewedAt: null,
        reviewerEmail: null,
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
    ],
    links: [
      {
        id: 'l1',
        atomId: 'atom_1',
        entityId: 'ent_1',
        relationType: 'explains',
        confidence: 0.95,
        createdAt: '2026-12-18T00:00:00Z',
      },
    ],
    briefs: [],
  });
  assert.ok(md.content.includes('## Liên kết nội bộ gợi ý'));
  assert.ok(md.content.includes(STANDARD_HEALTH_DISCLAIMER));
});

test('Phase 5 Satellite Targets CRUD, SSRF rejection, HMAC-SHA256 webhook push & KnowledgeHubCore RPC', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  assert.throws(() => validatePublicWebhookUrl('http://127.0.0.1/hook'));
  assert.throws(() => validatePublicWebhookUrl('https://localhost/hook'));
  assert.throws(() => validatePublicWebhookUrl('https://192.168.1.5/hook'));
  assert.equal(
    validatePublicWebhookUrl('https://thucduongphuctho.net/api/webhook'),
    'https://thucduongphuctho.net/api/webhook',
  );

  const createRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/targets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        siteName: 'Sống Xanh Thực Dưỡng',
        domain: 'songxanh.example.com',
        toneProfile: 'khoa-hoc-ro-rang',
        webhookUrl: 'https://songxanh.example.com/api/ingest',
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 201);

  let capturedSignature = '';
  let capturedTimestamp = '';
  let capturedBody = '';
  const pushResult = await pushSignedSatelliteWebhook({
    webhookUrl: 'https://songxanh.example.com/api/ingest',
    signingSecret: 'secret-hmac-2026',
    payload: { event: 'satellite_brief.published', slug: 'test-brief' },
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      capturedSignature = headers.get('X-YtGeo-Signature') ?? '';
      capturedTimestamp = headers.get('X-YtGeo-Timestamp') ?? '';
      capturedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(pushResult.delivered, true);
  const expectedSig = `sha256=${await signHmacSha256Hex('secret-hmac-2026', `${capturedTimestamp}.${capturedBody}`)}`;
  assert.equal(capturedSignature, expectedSig);

  const rpc = new KnowledgeHubCore(env);
  const rpcBriefs = await rpc.getApprovedBriefs('thucduongphuctho.net', 10);
  assert.equal(rpcBriefs.target?.domain, 'thucduongphuctho.net');
  assert.ok(rpcBriefs.briefs.length >= 1);

  const rpcEntity = await rpc.getEntityGraph('canh-duong-sinh');
  assert.equal(rpcEntity.entity?.canonicalName, 'Canh Dưỡng Sinh');
  assert.ok(rpcEntity.approvedAtoms.length >= 1);

  const rpcLlms = await rpc.getGeoLlmsSummary();
  assert.ok(rpcLlms.includes(STANDARD_HEALTH_DISCLAIMER));
});

test('Phase 6 Deterministic OpenGraph PNG (1200x630 + R2 cache + ETag 304) & VideoScriptJsonStrategy', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const pngRes = await app.fetch(
    new Request(
      'https://ytgeo.duyvo.win/api/v1/og/yin_yang_balance.png?title=Can+Bang+Am+Duong',
    ),
    env,
  );
  assert.equal(pngRes.status, 200);
  assert.equal(pngRes.headers.get('content-type'), 'image/png');
  const etag = pngRes.headers.get('etag');
  assert.ok(etag);
  const bytes = new Uint8Array(await pngRes.arrayBuffer());
  assert.deepEqual(Array.from(bytes.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  const notModRes = await app.fetch(
    new Request(
      'https://ytgeo.duyvo.win/api/v1/og/yin_yang_balance.png?title=Can+Bang+Am+Duong',
      { headers: { 'If-None-Match': etag } },
    ),
    env,
  );
  assert.equal(notModRes.status, 304);

  const scriptStrategy = new VideoScriptJsonStrategy();
  const artifact = scriptStrategy.export({
    siteUrl: 'https://ytgeo.duyvo.win',
    entities: [],
    atoms: [
      {
        id: 'atom_vid_1',
        videoId: 'ytSEO202603',
        slug: 'canh-duong-sinh',
        title: 'Cách nấu Canh Dưỡng Sinh trị dứt điểm mệt mỏi',
        intentCluster: 'thuc_duong',
        awarenessStage: 'action',
        blufAnswer: 'Đun nhỏ lửa 60 phút với nồi thủy tinh.',
        actionableSteps: ['Rửa rau củ nguyên vỏ', 'Đun sôi hạ lửa nhỏ', 'Uống ấm trước bữa ăn'],
        evidenceQuote: 'Giữ nguyên vỏ rau củ giúp giữ dưỡng chất.',
        startSec: 120,
        endSec: 240,
        speaker: 'BS. Lan Anh',
        ymylDisclaimerRequired: true,
        svgTemplate: 'remedy_protocol',
        svgData: null,
        status: 'approved',
        reviewedAt: null,
        reviewerEmail: null,
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
    ],
    links: [],
    briefs: [],
  });
  const parsed = JSON.parse(artifact.content) as {
    scenes: Array<{ role: string; voiceover: string }>;
    disclaimer: string;
    ymylCompliant: boolean;
  };
  assert.equal(parsed.ymylCompliant, true);
  assert.equal(parsed.scenes.length, 5);
  assert.equal(parsed.scenes[4].role, 'ymyl_disclaimer');
  assert.equal(parsed.disclaimer, STANDARD_HEALTH_DISCLAIMER);
  assert.equal(artifact.content.toLowerCase().includes('trị dứt điểm'), false);
});

test('Phase 7 GEO Coverage Score & Self-Healing Cron processes needs_enrich=1 videos', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  const uploadRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/videos/ytSEO202604/transcript', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filename: 'video-04.txt',
        content: 'Canh Dưỡng Sinh và Gạo Lứt Muối Mè giúp cân bằng lối sống lành mạnh mỗi ngày.',
      }),
    }),
    env,
  );
  assert.equal(uploadRes.status, 201);

  const covBeforeRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/coverage'),
    env,
  );
  assert.equal(covBeforeRes.status, 200);
  const covBefore = (await covBeforeRes.json()) as {
    data: { totalVideos: number; pendingEnrichCount: number; coveragePercent: number };
  };
  assert.equal(covBefore.data.totalVideos, 4);
  assert.equal(covBefore.data.pendingEnrichCount, 1);

  const cronResult = await runScheduledMaintenance(env);
  assert.equal(cronResult.enrichedCount, 1);

  const covAfterRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/knowledge/coverage'),
    env,
  );
  const covAfter = (await covAfterRes.json()) as {
    data: { pendingEnrichCount: number };
  };
  assert.equal(covAfter.data.pendingEnrichCount, 0);
});
