import assert from 'node:assert/strict';
import test from 'node:test';
import { KnowledgeRepository } from '../src/modules/knowledge/infrastructure/knowledgeRepository';
import { createWorkerApp } from '../src/worker/app';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

const TOKEN = 'research-test-token';
const auth = { Authorization: `Bearer ${TOKEN}` };
const jsonHeaders = { ...auth, 'Content-Type': 'application/json' };

test('Research API: khoá admin, upload, chống trùng SHA-256, chặn R2 công khai, và đồng bộ duyệt brief nháp', async () => {
  const env = { ...createLocalCloudflareBindings({ seed: false }), ADMIN_TOKEN: TOKEN };
  const app = createWorkerApp();
  const call = (path: string, init?: RequestInit) =>
    app.fetch(new Request(`https://ytgeo.duyvo.win${path}`, init), env);
  const body = JSON.stringify({
    filename: 'bao-cao.md',
    content: '# Gạo lứt\n\nNội dung báo cáo nghiên cứu dinh dưỡng thực dưỡng chi tiết.',
  });

  // 1. Admin auth enforcement
  assert.equal((await call('/api/v1/research')).status, 401);
  assert.equal((await call('/api/v1/research/upload', { method: 'POST', body })).status, 401);
  assert.equal((await call('/api/v1/research/x/extract', { method: 'POST' })).status, 401);

  // 2. Reject unsupported file extensions
  const badExt = await call('/api/v1/research/upload', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ filename: 'a.pdf', content: 'x' }),
  });
  assert.equal(badExt.status, 400);

  // 3. Upload & SHA-256 deduplication
  const created = await call('/api/v1/research/upload', {
    method: 'POST',
    headers: jsonHeaders,
    body,
  });
  assert.equal(created.status, 201);
  const { data } = (await created.json()) as {
    data: { id: string; r2Key: string; chunkCount: number };
  };
  assert.equal(data.chunkCount, 1);

  const again = await call('/api/v1/research/upload', {
    method: 'POST',
    headers: jsonHeaders,
    body,
  });
  assert.equal(again.status, 200);
  const againJson = (await again.json()) as { data: { id: string }; meta?: { reused?: boolean } };
  assert.equal(againJson.data.id, data.id);
  assert.equal(againJson.meta?.reused, true);

  const list = (await (await call('/api/v1/research', { headers: auth })).json()) as {
    data: unknown[];
  };
  assert.equal(list.data.length, 1);

  // 4. Stored in R2 & strictly blocked from public /api/files/*
  assert.ok(await env.R2.get(data.r2Key));
  assert.equal((await call(`/api/files/${data.r2Key}`)).status, 404);

  // 5. Missing GEMINI_API_KEY returns 503
  assert.equal(
    (await call(`/api/v1/research/${data.id}/extract`, { method: 'POST', headers: auth })).status,
    503,
  );

  // 6. Research draft atom + draft brief hidden on public surfaces until atom is approved
  const repo = new KnowledgeRepository(env.DB);
  const researchAtom = await repo.upsertKnowledgeAtom({
    videoId: data.id,
    sourceType: 'research',
    sourceId: data.id,
    slug: 'chu-de-nhap-bao-cao',
    title: 'Chủ đề nháp từ báo cáo nghiên cứu',
    intentCluster: 'thuc_duong',
    awarenessStage: 'education',
    blufAnswer: 'Tóm tắt giáo dục ngắn gọn về ngũ cốc nguyên cám.',
    actionableSteps: ['Ngâm gạo lứt trước khi nấu.'],
    evidenceQuote: 'Nội dung báo cáo nghiên cứu dinh dưỡng thực dưỡng chi tiết.',
    startSec: 0,
    endSec: 0,
    speaker: 'Báo cáo nghiên cứu',
    status: 'draft',
  });
  await repo.upsertSatelliteBrief({
    slug: researchAtom.slug,
    title: researchAtom.title,
    targetKeyword: researchAtom.title,
    intentCluster: 'thuc_duong',
    blufSummary: researchAtom.blufAnswer,
    atomIds: [researchAtom.id],
    entityIds: [],
    markdownContent: '# Chủ đề nháp',
    schemaJsonLd: {},
    status: 'draft',
  });

  // Public surfaces must hide draft brief
  const pubBriefsBefore = (await (await call('/api/v1/briefs')).json()) as { data: unknown[] };
  assert.equal(pubBriefsBefore.data.length, 0);
  const pubLlmsBefore = await (await call('/api/v1/knowledge/llms')).text();
  assert.equal(pubLlmsBefore.includes('Chủ đề nháp từ báo cáo nghiên cứu'), false);

  // Admin approves the research atom -> matching brief automatically becomes ready
  const approveRes = await call(`/api/v1/atoms/${encodeURIComponent(researchAtom.id)}/status`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ status: 'approved' }),
  });
  assert.equal(approveRes.status, 200);

  const pubBriefsAfter = (await (await call('/api/v1/briefs')).json()) as { data: Array<{ slug: string }> };
  assert.equal(pubBriefsAfter.data.length, 1);
  assert.equal(pubBriefsAfter.data[0]?.slug, researchAtom.slug);

  // Admin unapproves back to draft -> brief returns to draft and disappears publicly
  const revertRes = await call(`/api/v1/atoms/${encodeURIComponent(researchAtom.id)}/status`, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({ status: 'draft' }),
  });
  assert.equal(revertRes.status, 200);
  const pubBriefsReverted = (await (await call('/api/v1/briefs')).json()) as { data: unknown[] };
  assert.equal(pubBriefsReverted.data.length, 0);
});
