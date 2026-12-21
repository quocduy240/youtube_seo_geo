import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CACHE_VERSION, DEFAULT_ADMIN_EMAIL } from '../src/core/config';
import { ExtractionFailedError } from '../src/core/errors';
import type { Env } from '../src/core/types';
import { verifyEvidenceQuote } from '../src/domain/services/EvidenceVerifier';
import { classifyYmylRisk } from '../src/domain/services/RiskClassifier';
import { normalizeVietnameseSearchText } from '../src/domain/services/vietnameseSearch';
import { parseTranscriptToSegments } from '../src/domain/transcript/TranscriptParser';
import { D1TranscriptLedgerRepository } from '../src/infrastructure/transcript/D1TranscriptLedgerRepository';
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
import { YouTubeFetcher } from '../src/modules/ingest/infrastructure/youtube.fetcher';
import { hasForbiddenYmylClaim, sanitizeYmylText } from '../src/modules/knowledge/domain/ymylGuard';
import { D1VideoRepository, sanitizeFts5Query } from '../src/modules/knowledge/infrastructure/d1-video.repo';
import {
  extractInteractionOutputText,
  GeminiAtomExtractor,
} from '../src/modules/knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeCompilerRepository } from '../src/modules/knowledge/infrastructure/knowledgeCompilerRepository';
import { KnowledgeRepository } from '../src/modules/knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../src/modules/knowledge/infrastructure/kv-video.cache';
import {
  generateLlmsTxt,
  generateSitemapXml,
} from '../src/modules/seo-geo/application/geo-generator.usecase';
import { renderVideoSeoHtmlPage } from '../src/modules/seo-geo/application/video-ssr.renderer';
import { buildVideoJsonLd } from '../src/modules/seo-geo/domain/seo-geo.schema';
import { createWorkerApp } from '../src/worker/app';
import { KnowledgeHubCore } from '../src/worker/knowledge-hub.rpc';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

const ADMIN_TOKEN = 'phase02-upgrade-secret-2026';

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
    ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    ALLOWED_ADMIN_EMAIL: DEFAULT_ADMIN_EMAIL,
    ENVIRONMENT: 'production',
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
  };
}

test('GĐ0 B1: YouTubeFetcher never stores raw unbound global fetch reference', () => {
  const fetcherSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/modules/ingest/infrastructure/youtube.fetcher.ts'),
    'utf8',
  );
  assert.ok(fetcherSource.includes('(input, init) => fetch(input, init)'));
  const fetcher = new YouTubeFetcher();
  assert.ok(fetcher instanceof YouTubeFetcher);
});

test('GĐ0 B2 & B10: Re-sync preserves human editorial fields and duplicate titles never collide on slug', async () => {
  const env = createTestEnv({ seed: false });
  const videoRepo = new D1VideoRepository(env.DB);
  const channel: DiscoveredChannel = {
    id: 'UC_EDIT_001',
    handle: '@editorial',
    name: 'Kênh Thực Dưỡng',
    url: 'https://www.youtube.com/@editorial',
  };

  let upstreamTitle = 'Bài học gốc về gạo lứt';
  const fetcher: YouTubeFetcherPort = {
    async resolveChannel() {
      return channel;
    },
    async discoverVideoIds() {
      return { channel, videoIds: ['vidEdit0001'] };
    },
    async fetchVideoDetails(videoId): Promise<RawYouTubeVideo> {
      return {
        videoId,
        channelId: channel.id,
        channelName: channel.name,
        title: upstreamTitle,
        description: 'Mô tả gốc từ YouTube.',
        publishedAt: '2026-12-01T00:00:00Z',
        durationIso: 'PT10M00S',
        youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        tags: ['gạo lứt'],
        transcriptText: null,
        source: 'youtube_api',
        fetchedAt: new Date().toISOString(),
      };
    },
  };

  const useCase = new IngestYouTubeUseCase({
    fetcher,
    rawStorage: new R2RawStorageRepository(env.R2),
    jobRepo: new D1IngestJobRepository(env.DB),
    channelRepo: new D1ChannelRepository(env.DB),
    videoRepo,
    cache: new KVVideoCache(env.KV),
    siteUrl: 'https://ytgeo.duyvo.win',
  });

  await useCase.processSingleVideo('vidEdit0001', channel.id, false);
  const initial = await videoRepo.findById('vidEdit0001');
  assert.ok(initial);

  await videoRepo.upsert({
    ...initial,
    seoTitle: 'SEO Title do biên tập viên tối ưu thủ công',
    tldrSummary: 'Tóm tắt biên tập thủ công phải được bảo toàn.',
    speaker: 'BS. Biên Tập',
    faq: [{ q: 'Câu hỏi biên tập?', a: 'Câu trả lời đã kiểm duyệt kỹ.' }],
  });

  upstreamTitle = 'Tiêu đề YouTube mới sau khi đồng bộ lại';
  const refreshed = await useCase.processSingleVideo('vidEdit0001', channel.id, false);
  assert.equal(refreshed.title, upstreamTitle);
  assert.equal(refreshed.seoTitle, 'SEO Title do biên tập viên tối ưu thủ công');
  assert.equal(refreshed.tldrSummary, 'Tóm tắt biên tập thủ công phải được bảo toàn.');
  assert.equal(refreshed.speaker, 'BS. Biên Tập');
  assert.equal(refreshed.faq.length, 1);

  const dupVideo = await videoRepo.upsert({
    ...initial,
    id: 'vidEdit0002',
    slug: initial.slug,
    youtubeUrl: 'https://www.youtube.com/watch?v=vidEdit0002',
    embedUrl: 'https://www.youtube.com/embed/vidEdit0002',
  });
  assert.notEqual(dupVideo.slug, initial.slug);
  assert.ok(dupVideo.slug.endsWith('-videdit0002'));
});

test('GĐ0 B3, B4, B7: Public APIs & Satellite Exports never leak drafts, and content edits reset approval', async () => {
  const env = createTestEnv({ seed: true });
  const app = createWorkerApp();
  const repo = new KnowledgeRepository(env.DB);
  const compilerRepo = new KnowledgeCompilerRepository(env.DB);

  const draftAtom = await repo.upsertKnowledgeAtom({
    videoId: 'ytSEO202603',
    slug: 'atom-nhap-chua-duyet-leak-test',
    title: 'Kiến thức nháp chưa được kiểm duyệt',
    intentCluster: 'dinh_duong',
    awarenessStage: 'education',
    blufAnswer: 'Bản nháp nội bộ tuyệt đối không được lọt ra công khai.',
    status: 'draft',
  });

  const publicAtomsRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/atoms?status=draft'),
    env,
  );
  assert.equal(publicAtomsRes.status, 200);
  const publicAtomsJson = (await publicAtomsRes.json()) as {
    data: Array<{ id: string; status: string }>;
  };
  assert.ok(publicAtomsJson.data.every((a) => a.status === 'approved'));
  assert.ok(!publicAtomsJson.data.some((a) => a.id === draftAtom.id));

  const adminAtomsRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/atoms?status=draft', {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    }),
    env,
  );
  assert.equal(adminAtomsRes.status, 200);
  assert.equal(adminAtomsRes.headers.get('Cache-Control'), 'no-store');
  const adminAtomsJson = (await adminAtomsRes.json()) as {
    data: Array<{ id: string; status: string }>;
  };
  assert.ok(adminAtomsJson.data.some((a) => a.id === draftAtom.id));

  const exportRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/export/satellite', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ format: 'sql_d1' }),
    }),
    env,
  );
  const exportJson = (await exportRes.json()) as { data: { content: string } };
  assert.ok(!exportJson.data.content.includes('atom-nhap-chua-duyet-leak-test'));

  const approved = await compilerRepo.updateAtomStatus(
    draftAtom.id,
    'approved',
    DEFAULT_ADMIN_EMAIL,
  );
  assert.equal(approved.status, 'approved');
  assert.equal(approved.reviewerEmail, DEFAULT_ADMIN_EMAIL);

  const edited = await repo.upsertKnowledgeAtom({
    videoId: 'ytSEO202603',
    slug: 'atom-nhap-chua-duyet-leak-test',
    title: 'Kiến thức đã chỉnh sửa nội dung sau duyệt',
    intentCluster: 'dinh_duong',
    awarenessStage: 'education',
    blufAnswer: 'Nội dung mới đã thay đổi cần duyệt lại từ đầu.',
  });
  assert.equal(edited.status, 'draft');
  assert.equal(edited.reviewedAt, null);
  assert.equal(edited.reviewerEmail, null);

  await repo.upsertSatelliteBrief({
    slug: 'brief-unverified-ready',
    title: 'Brief ready không có atom approved nào',
    targetKeyword: 'unverified',
    intentCluster: 'dinh_duong',
    blufSummary: 'Không nên lọt qua RPC khi chưa có atom approved.',
    atomIds: [draftAtom.id],
    entityIds: [],
    markdownContent: '# Unverified',
    schemaJsonLd: {},
    status: 'ready',
  });
  const rpc = new KnowledgeHubCore(env);
  const rpcResult = await rpc.getApprovedBriefs('suckhoetunhien.vn');
  assert.ok(!rpcResult.briefs.some((b) => b.slug === 'brief-unverified-ready'));
});

test('GĐ0 B5: GeminiAtomExtractor reads output_text first and throws ExtractionFailedError on empty/invalid AI output', async () => {
  assert.equal(extractInteractionOutputText({ output_text: '{"ok":true}' }), '{"ok":true}');
  assert.equal(
    extractInteractionOutputText({ outputs: [{ type: 'text', text: '{"legacy":true}' }] }),
    '{"legacy":true}',
  );

  const env = createTestEnv({ seed: false });
  const goodExtractor = new GeminiAtomExtractor({
    kv: env.KV,
    dailyLimit: 5,
    interactionRunner: async () => ({
      output_text: JSON.stringify({
        entities: [
          {
            canonicalName: 'Gạo Lứt Huyết Rồng',
            entityType: 'ingredient',
            summary: 'Ngũ cốc nguyên cám giàu chất xơ hỗ trợ tiêu hóa.',
          },
        ],
        atoms: [
          {
            title: 'Cách nấu gạo lứt mềm dễ tiêu',
            intentCluster: 'thuc_duong',
            awarenessStage: 'action',
            blufAnswer: 'Ngâm gạo lứt 6 giờ trước khi nấu nồi áp suất giúp hạt mềm và dễ nhai kỹ.',
            actionableSteps: ['Ngâm gạo 6 giờ', 'Nấu áp suất 25 phút'],
            evidenceQuote: 'Ngâm gạo lứt sáu giờ giúp hạt mềm và dễ tiêu hóa hơn nhiều.',
            startSec: 15,
            endSec: 45,
            svgTemplate: 'remedy_protocol',
            relatedEntityNames: ['Gạo Lứt Huyết Rồng'],
          },
        ],
      }),
    }),
  });

  const ok = await goodExtractor.extract(
    { videoId: 'vidAi001', title: 'Gạo lứt', description: 'Hướng dẫn nấu gạo lứt.' },
    { allowAi: true },
  );
  assert.equal(ok.usedAi, true);
  assert.equal(ok.entities.length, 1);
  assert.equal(ok.atoms.length, 1);

  const emptyExtractor = new GeminiAtomExtractor({
    kv: env.KV,
    dailyLimit: 5,
    interactionRunner: async () => ({ output_text: '' }),
  });
  await assert.rejects(
    () =>
      emptyExtractor.extract(
        { videoId: 'vidAi002', title: 'Test empty', description: 'Empty output' },
        { allowAi: true },
      ),
    ExtractionFailedError,
  );
});

test('GĐ0 B6 & B11: Sitemap, JSON-LD, SSR, and llms.txt all emit canonical /video/:slug URLs', async () => {
  assert.equal(CACHE_VERSION, 'v5');
  const env = createTestEnv({ seed: true });
  const repo = new D1VideoRepository(env.DB);
  const videos = await repo.listAllForGeo(10);
  assert.ok(videos.length > 0);
  const first = videos[0];

  const jsonLd = buildVideoJsonLd(
    {
      videoId: first.id,
      slug: first.slug,
      title: first.title,
      seoTitle: first.seoTitle,
      metaDescription: first.metaDescription ?? first.title,
      thumbnailUrl: first.thumbnailUrl,
      publishedAt: first.publishedAt,
      durationIso: first.durationIso,
      youtubeUrl: first.youtubeUrl,
      embedUrl: first.embedUrl,
      speaker: first.speaker,
      timeline: first.timeline,
      faq: first.faq,
    },
    'https://ytgeo.duyvo.win',
  );
  const jsonLdStr = JSON.stringify(jsonLd);
  assert.ok(jsonLdStr.includes(`https://ytgeo.duyvo.win/video/${first.slug}`));
  assert.ok(!jsonLdStr.includes('/videos/'));

  const sitemap = generateSitemapXml(videos, 'https://ytgeo.duyvo.win');
  assert.ok(sitemap.includes(`<loc>https://ytgeo.duyvo.win/video/${first.slug}</loc>`));
  assert.ok(!sitemap.includes('/videos/'));

  const llms = generateLlmsTxt(videos, 'https://ytgeo.duyvo.win', false);
  assert.ok(llms.includes(`- URL: https://ytgeo.duyvo.win/video/${first.slug}`));
  assert.ok(!llms.includes('/api/videos/'));

  const ssrHtml = renderVideoSeoHtmlPage(
    {
      ...first,
      schemaJsonLd: { '@id': `https://ytgeo.duyvo.win/videos/${first.slug}#video` },
    },
    'https://ytgeo.duyvo.win',
  );
  assert.ok(ssrHtml.includes(`https://ytgeo.duyvo.win/video/${first.slug}#video`));
  assert.ok(!ssrHtml.includes('/videos/'));
});

test('GĐ0 B8 & B9 + GĐ1: SRT/VTT parser, D1 Transcript Ledger, đ->d search, and &t=Xs deep links', async () => {
  assert.equal(normalizeVietnameseSearchText('Đường huyết & Thực dưỡng'), 'duong huyet thuc duong');
  assert.equal(sanitizeFts5Query('đường huyết'), '"dường"* "huyết"*');

  const srtSample = `1
00:01:05,250 --> 00:01:12,500
Nhai kỹ cơm gạo lứt giúp ổn định đường huyết tự nhiên sau bữa ăn.

2
00:02:10,000 --> 00:02:18,000
Không nên uống nước đá lạnh ngay khi vừa ăn cơm nóng xong.
`;

  const parsed = parseTranscriptToSegments(srtSample, 'bai-hoc.srt');
  assert.equal(parsed.format, 'srt');
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].startMs, 65250);
  assert.equal(parsed.segments[0].endMs, 72500);
  assert.ok(parsed.segments[0].searchText.includes('duong huyet'));

  const env = createTestEnv({ seed: true });
  const app = createWorkerApp();

  const uploadRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/videos/ytSEO202603/transcript', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ filename: 'bai-hoc.srt', content: srtSample }),
    }),
    env,
  );
  assert.equal(uploadRes.status, 201);
  const uploadJson = (await uploadRes.json()) as {
    data: { segmentCount: number; transcriptFormat: string; reusedExistingVersion: boolean };
  };
  assert.equal(uploadJson.data.segmentCount, 2);
  assert.equal(uploadJson.data.transcriptFormat, 'srt');
  assert.equal(uploadJson.data.reusedExistingVersion, false);

  const ledger = new D1TranscriptLedgerRepository(env.DB);
  const idempotent = await ledger.saveTranscriptVersion({
    videoId: 'ytSEO202603',
    source: 'manual',
    rawContent: srtSample,
    filenameHint: 'bai-hoc.srt',
  });
  assert.equal(idempotent.reusedExisting, true);

  const searchRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/segments/search?q=duong+huyet'),
    env,
  );
  assert.equal(searchRes.status, 200);
  const searchJson = (await searchRes.json()) as {
    data: Array<{ startSec: number; youtubeTimestampUrl: string }>;
  };
  assert.equal(searchJson.data.length, 1);
  assert.equal(searchJson.data[0].startSec, 65);
  assert.equal(
    searchJson.data[0].youtubeTimestampUrl,
    'https://www.youtube.com/watch?v=ytSEO202603&t=65s',
  );
});

test('GĐ2: EvidenceVerifier enforces >=6 words, verbatim match, exact timestamps, and negation-cut high risk', () => {
  const segments = [
    {
      id: 'seg_0',
      seq: 0,
      startMs: 10000,
      endMs: 15000,
      text: 'Buổi sáng bạn nên uống một cốc nước ấm để đánh thức hệ tiêu hóa.',
    },
    {
      id: 'seg_1',
      seq: 1,
      startMs: 15000,
      endMs: 22000,
      text: 'Tuyệt đối không uống nước đá lạnh ngay sau khi ăn đồ nhiều dầu mỡ.',
    },
  ];

  const valid = verifyEvidenceQuote({
    quote: 'nên uống một cốc nước ấm để đánh thức hệ tiêu hóa',
    citedSegments: segments,
  });
  assert.equal(valid.verified, true);
  assert.equal(valid.startMs, 10000);
  assert.equal(valid.endMs, 15000);
  assert.equal(valid.riskFlag, 'normal');

  const shortFail = verifyEvidenceQuote({
    quote: 'uống nước ấm',
    citedSegments: segments,
  });
  assert.equal(shortFail.verified, false);
  assert.equal(shortFail.reason, 'QUOTE_TOO_SHORT');

  const hallucinated = verifyEvidenceQuote({
    quote: 'uống ba lít nước chanh muối mỗi buổi sáng sớm',
    citedSegments: segments,
  });
  assert.equal(hallucinated.verified, false);
  assert.equal(hallucinated.reason, 'QUOTE_NOT_FOUND_IN_SEGMENTS');

  const negationCut = verifyEvidenceQuote({
    quote: 'uống nước đá lạnh ngay sau khi ăn đồ nhiều dầu mỡ',
    citedSegments: segments,
  });
  assert.equal(negationCut.verified, true);
  assert.equal(negationCut.riskFlag, 'high');
  assert.equal(negationCut.precedingNegationWord, 'khong');
});

test('GĐ2: RiskClassifier & YMYL guard catch 100% of dangerous Vietnamese medical claims and block atom approval', async () => {
  const blockedSentences = [
    'Uống nước ép này sẽ hết bệnh tiểu đường sau 2 tuần.',
    'Bạn nên ngưng uống thuốc huyết áp khi chuyển sang ăn thực dưỡng.',
    'Bài thuốc gia truyền chữa được ung thư không cần hóa trị.',
    'Thảo dược này giúp đẩy lùi khối u ác tính tự nhiên.',
    'Thần dược đặc trị tận gốc bệnh mạn tính khỏi 100%.',
    'Hãy bỏ thuốc tây và dùng bột sắn dây thay thế thuốc chữa bệnh.',
    'Cam kết khỏi bệnh hoàn toàn không cần bác sĩ.',
  ];
  for (const s of blockedSentences) {
    assert.equal(classifyYmylRisk(s).level, 'blocked', `Expected blocked for: ${s}`);
    assert.equal(hasForbiddenYmylClaim(s), true, `Expected ymylGuard match for: ${s}`);
    assert.equal(hasForbiddenYmylClaim(sanitizeYmylText(s)), false);
  }

  const highRiskSentences = [
    'Phụ nữ mang thai cần tham khảo ý kiến bác sĩ trước khi dùng thảo mộc này.',
    'Lưu ý tương tác thuốc với warfarin và thuốc chống đông máu.',
    'Không khuyến khích trẻ dưới 2 tuổi dùng mật ong sống.',
    'Nhịn ăn kéo dài 7 ngày có thể gây hạ đường huyết nguy hiểm.',
  ];
  for (const s of highRiskSentences) {
    assert.equal(classifyYmylRisk(s).level, 'high', `Expected high risk for: ${s}`);
  }

  const normalSentences = [
    'Nhai kỹ thức ăn giúp giảm áp lực cho dạ dày và hấp thu tốt hơn.',
    'Đi bộ nhẹ 20 phút sau bữa tối hỗ trợ giấc ngủ sâu hơn.',
    'Thiền hít thở sâu 10 phút mỗi sáng giúp tinh thần thư thái.',
  ];
  for (const s of normalSentences) {
    assert.equal(classifyYmylRisk(s).level, 'normal', `Expected normal for: ${s}`);
  }

  const env = createTestEnv({ seed: true });
  const app = createWorkerApp();

  await env.DB.prepare(
    "INSERT INTO knowledge_atoms (id, video_id, slug, title, intent_cluster, awareness_stage, bluf_answer, actionable_steps_json, evidence_quote, start_sec, end_sec, speaker, ymyl_disclaimer_required, svg_template, svg_data_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      'atom_blocked_test',
      'ytSEO202603',
      'atom-blocked-test',
      'Bài thuốc chữa được ung thư',
      'thao_duoc',
      'action',
      'Hãy ngưng uống thuốc để hết bệnh tiểu đường.',
      '[]',
      '',
      0,
      30,
      'Test',
      1,
      null,
      null,
      'draft',
      new Date().toISOString(),
      new Date().toISOString(),
    )
    .run();

  const approveBlockedRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/atoms/atom_blocked_test/status', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'approved' }),
    }),
    env,
  );
  assert.equal(approveBlockedRes.status, 422);
  const body = (await approveBlockedRes.json()) as { error: { code: string } };
  assert.equal(body.error.code, 'BLOCKED_YMYL_CLAIM');
});

test('SQL purity gate: migrations 0004 and 0005 contain zero -- comments and zero WITH CTEs', () => {
  for (const file of ['migrations/0004_transcript_ledger.sql', 'migrations/0005_evidence.sql', 'schema.sql']) {
    const sql = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    assert.equal(sql.includes('--'), false, `${file} must not contain --`);
    assert.equal(/\bWITH\b/i.test(sql), false, `${file} must not contain WITH CTEs`);
  }
});
