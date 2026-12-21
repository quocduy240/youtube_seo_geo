import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Env } from '../src/core/types';
import { auditArticle } from '../src/domain/article/ArticleAuditor';
import { StaleRevisionError } from '../src/domain/article/article.errors';
import type { Article } from '../src/domain/article/article.types';
import { autoFix } from '../src/domain/article/autoFix';
import { parseArticlePackage } from '../src/interfaces/article/articlePackage';
import {
  renderArticleBrief,
  renderArticleHtml,
} from '../src/interfaces/article/articleRenderers';
import { ApproveArticle } from '../src/use-cases/approveArticle';
import { buildArticle } from '../src/use-cases/buildArticle';
import { SaveEditedArticle } from '../src/use-cases/editArticle';
import { ImportArticle } from '../src/use-cases/importArticle';
import {
  UpgradeArticle,
  type AiCache,
  type ArticleRepository,
  type Hasher,
  type SectionWriter,
  type StoredArticle,
  type TokenLedger,
} from '../src/use-cases/upgradeArticle';
import { createWorkerApp } from '../src/worker/app';
import { createLocalCloudflareBindings } from '../src/worker/preview-store';

const TEST_ADMIN_TOKEN = 'test-article-studio-admin-token-2026';

const SAMPLE_SEGMENTS = [
  {
    id: 'seg-1',
    seq: 1,
    startMs: 30_000,
    endMs: 42_000,
    text: 'Ngủ trước 23 giờ và thức dậy lúc 5 giờ giúp cơ thể hồi phục năng lượng tự nhiên.',
  },
  {
    id: 'seg-2',
    seq: 2,
    startMs: 120_000,
    endMs: 135_000,
    text: 'Uống 300 ml nước ấm ngay sau khi thức dậy hỗ trợ kích hoạt tiêu hóa buổi sáng.',
  },
];

const SAMPLE_ATOMS = [
  {
    id: 'atom-1',
    title: 'Ngủ sớm để hồi phục năng lượng',
    blufAnswer: 'Ngủ trước 23 giờ và thức dậy lúc 5 giờ giúp cơ thể hồi phục tự nhiên.',
    actionableSteps: ['Tắt thiết bị điện tử trước giờ ngủ', 'Giữ phòng ngủ yên tĩnh và tối'],
    evidenceQuote: 'Ngủ trước 23 giờ và thức dậy lúc 5 giờ giúp cơ thể hồi phục năng lượng tự nhiên.',
    status: 'approved',
    speaker: 'Chuyên gia Dưỡng sinh',
  },
  {
    id: 'atom-2',
    title: 'Uống nước ấm buổi sáng',
    blufAnswer: 'Uống 300 ml nước ấm ngay sau khi thức dậy hỗ trợ hệ tiêu hóa.',
    actionableSteps: ['Chuẩn bị cốc nước ấm vừa miệng', 'Uống chậm từng ngụm nhỏ'],
    evidenceQuote: 'Uống 300 ml nước ấm ngay sau khi thức dậy hỗ trợ kích hoạt tiêu hóa buổi sáng.',
    status: 'approved',
    speaker: 'Chuyên gia Dưỡng sinh',
  },
  {
    id: 'atom-draft',
    title: 'Mục nháp chưa duyệt',
    blufAnswer: 'Không được đưa vào bài.',
    actionableSteps: [],
    evidenceQuote: 'Chưa duyệt',
    status: 'draft',
    speaker: 'Chuyên gia Dưỡng sinh',
  },
];

class MemoryArticleRepo implements ArticleRepository {
  private readonly rows: StoredArticle[] = [];

  async latest(slug: string): Promise<StoredArticle | null> {
    const matches = this.rows.filter((r) => r.article.slug === slug);
    return matches.length > 0 ? matches[matches.length - 1] : null;
  }

  async list(limit: number): Promise<StoredArticle[]> {
    const latest = new Map<string, StoredArticle>();
    for (const row of this.rows) {
      latest.set(row.article.slug, row);
    }
    return Array.from(latest.values()).slice(0, limit);
  }

  async append(article: Article, videoId: string): Promise<number> {
    const prev = await this.latest(article.slug);
    const revision = (prev?.revision ?? 0) + 1;
    this.rows.push({ article, revision, videoId });
    return revision;
  }
}

function createTestEnv(): Env {
  const preview = createLocalCloudflareBindings({
    siteUrl: 'https://ytgeo.duyvo.win',
    seed: true,
  });
  return {
    DB: preview.DB,
    KV: preview.KV,
    R2: preview.R2,
    ADMIN_TOKEN: TEST_ADMIN_TOKEN,
    ADMIN_EMAIL: 'quocduy240@gmail.com',
    ALLOWED_ADMIN_EMAIL: 'quocduy240@gmail.com',
    PUBLIC_SITE_URL: 'https://ytgeo.duyvo.win',
    ENVIRONMENT: 'development',
  };
}

test('0006_article_revisions.sql complies with pure D1 SQL rules (zero -- and zero WITH)', () => {
  const sql = readFileSync('migrations/0006_article_revisions.sql', 'utf8');
  assert.equal(sql.includes('--'), false, 'Migration must not contain -- comments');
  assert.equal(/\bWITH\b/i.test(sql), false, 'Migration must not contain WITH CTEs');
});

test('buildArticle builds 0-token article only from approved atoms with verified claims & timeline SVG', () => {
  const article = buildArticle({
    video: { id: 'vid0001', slug: 'thoi-quen-duong-sinh-buoi-sang', title: 'Thói quen dưỡng sinh buổi sáng' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh buổi sáng',
    disclaimer: 'Nội dung chỉ mang tính tham khảo giáo dục, không thay thế tư vấn y khoa.',
    now: '2026-12-21T00:00:00Z',
  });

  assert.equal(article.sections.length, 2, 'Draft atom must be excluded');
  assert.equal(article.claims.every((c) => c.verified), true);
  assert.equal(article.sections[0].charts.some((ch) => ch.kind === 'timeline'), true);
  assert.equal(article.sections[1].charts.some((ch) => ch.kind === 'flow'), true);
  assert.equal(auditArticle(article).publishable, true);
});

test('auditArticle blocks unsupported numbers and HTML renderer adds noindex for unpublishable drafts', () => {
  const base = buildArticle({
    video: { id: 'vid0001', slug: 'bai-co-so-lieu-la', title: 'Bài kiểm tra số liệu' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh',
    disclaimer: 'Chỉ mang tính tham khảo.',
    now: '2026-12-21T00:00:00Z',
  });

  const tampered: Article = {
    ...base,
    sections: [
      {
        ...base.sections[0],
        paragraphs: ['Nghiên cứu ghi nhận hiệu quả 99% sau 77 ngày sử dụng.'],
      },
      ...base.sections.slice(1),
    ],
  };

  const report = auditArticle(tampered);
  assert.equal(report.publishable, false);
  assert.equal(
    report.issues.some((i) => i.blocking && i.code === 'number_without_evidence'),
    true,
  );

  const html = renderArticleHtml(tampered, {
    siteUrl: 'https://ytgeo.duyvo.win',
    includePackageScript: true,
  });
  assert.match(html, /name="robots" content="noindex"/);
});

test('renderArticleHtml escapes XSS safely and round-trips through parseArticlePackage', () => {
  const base = buildArticle({
    video: { id: 'vid0001', slug: 'kiem-tra-xss-roundtrip', title: 'Kiểm tra <script>alert(1)</script>' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh',
    disclaimer: 'Tham khảo giáo dục.',
    now: '2026-12-21T00:00:00Z',
  });

  const html = renderArticleHtml(base, {
    siteUrl: 'https://ytgeo.duyvo.win',
    includePackageScript: true,
  });
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&#60;script&#62;alert(1)&#60;/script&#62;'), true);

  const parsed = parseArticlePackage(html);
  assert.equal(parsed.slug, base.slug);
  assert.equal(parsed.sections.length, base.sections.length);

  const brief = renderArticleBrief(base);
  assert.match(brief, /article\/1/);
  assert.match(brief, /Ngủ trước 23 giờ/);
});

test('ImportArticle never trusts client verified=true and re-verifies claims against D1 segments', async () => {
  const repo = new MemoryArticleRepo();
  const base = buildArticle({
    video: { id: 'vid0001', slug: 'kiem-tra-import-gia-mao', title: 'Kiểm tra import' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh',
    disclaimer: 'Tham khảo.',
    now: '2026-12-21T00:00:00Z',
  });

  const forged: Article = {
    ...base,
    claims: [
      {
        ...base.claims[0],
        quote: 'Câu bịa đặt hoàn toàn không có trong transcript gốc.',
        verified: true,
      },
      ...base.claims.slice(1),
    ],
  };

  const importer = new ImportArticle(repo, {
    segmentsOf: async () => SAMPLE_SEGMENTS,
  });
  const imported = await importer.execute(forged);
  assert.equal(imported.audit.publishable, false);
  assert.equal(
    imported.audit.issues.some((i) => i.blocking && i.code === 'claim_unverified'),
    true,
  );
});

test('UpgradeArticle supports dryRun, KV cache reuse, hallucinated-number rejection, and budget deferral', async () => {
  const repo = new MemoryArticleRepo();
  const article = autoFix(
    buildArticle({
      video: { id: 'vid0001', slug: 'nang-cap-ai-budget', title: 'Nâng cấp AI tiết kiệm' },
      atoms: SAMPLE_ATOMS,
      segments: SAMPLE_SEGMENTS,
      primaryKeyword: 'dưỡng sinh',
      disclaimer: 'Tham khảo giáo dục.',
      now: '2026-12-21T00:00:00Z',
    }),
  );
  await repo.append(article, 'vid0001');

  const cacheMap = new Map<string, string[]>();
  const cache: AiCache = {
    get: async (k) => cacheMap.get(k) ?? null,
    put: async (k, v) => {
      cacheMap.set(k, v);
    },
  };
  let remainingTokens = 50_000;
  const ledger: TokenLedger = {
    remaining: async () => remainingTokens,
    spend: async (t) => {
      remainingTokens = Math.max(0, remainingTokens - t);
    },
  };
  const hasher: Hasher = {
    hash: async (s) => `h:${s.length}:${s.slice(0, 24)}`,
  };

  let aiCalls = 0;
  const writer: SectionWriter = {
    promptVersion: 'test-v1',
    write: async (req) => {
      aiCalls += 1;
      if (req.heading.includes('Ngủ sớm')) {
        return {
          paragraphs: [
            'Duy trì thói quen ngủ trước 23 giờ và thức dậy lúc 5 giờ giúp cơ thể ổn định nhịp sinh học và hồi phục năng lượng bền vững.',
          ],
          tokensUsed: 180,
        };
      }
      return {
        paragraphs: ['Bịa thêm số liệu 888% không tồn tại trong trích dẫn gốc.'],
        tokensUsed: 150,
      };
    },
  };

  const upgrader = new UpgradeArticle({
    repo,
    writer,
    cache,
    ledger,
    hasher,
    now: () => '2026-12-21T01:00:00Z',
  });

  const dry = await upgrader.execute(article.slug, { dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.planned.length, 2);
  assert.equal(aiCalls, 0);

  const run1 = await upgrader.execute(article.slug);
  assert.equal(run1.rejected.length, 1, 'Hallucinated section s2 must be rejected while s1 succeeds');
  assert.equal(aiCalls, 2);

  const storedAfter = await repo.latest(article.slug);
  assert.equal(storedAfter?.article.sections[0].paragraphs.length, 1);
  assert.equal(storedAfter?.article.sections[1].paragraphs.length, 0);

  const run2 = await upgrader.execute(article.slug);
  assert.equal(aiCalls, 2, 'Cached negative/positive results must prevent repeat AI calls');
  assert.equal(run2.usedTokens, 0);

  remainingTokens = 5;
  const tinyBudget = await upgrader.execute(article.slug, { dryRun: true });
  assert.equal(tinyBudget.planned.length, 0);
});

test('ApproveArticle enforces optimistic revision locking and SaveEditedArticle updates images/content', async () => {
  const repo = new MemoryArticleRepo();
  const base = buildArticle({
    video: { id: 'vid0001', slug: 'bien-tap-va-duyet', title: 'Biên tập và duyệt bài' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh',
    disclaimer: 'Tham khảo giáo dục.',
    now: '2026-12-21T00:00:00Z',
  });
  await repo.append(base, 'vid0001');

  const saver = new SaveEditedArticle(
    repo,
    { segmentsOf: async () => SAMPLE_SEGMENTS },
    () => '2026-12-21T02:00:00Z',
  );
  const edited = await saver.execute(base.slug, {
    seenRevision: 1,
    title: 'Thói quen dưỡng sinh buổi sáng chuẩn khoa học',
    primaryKeyword: 'dưỡng sinh buổi sáng',
    metaDescription: 'Tổng hợp thói quen ngủ sớm và uống nước ấm buổi sáng từ video gốc.',
    author: 'Chuyên gia Dưỡng sinh',
    disclaimer: 'Nội dung tham khảo giáo dục, không thay thế tư vấn y khoa.',
    sections: base.sections.map((sec, idx) => ({
      id: sec.id,
      heading: sec.heading,
      answer: sec.answer,
      paragraphs: sec.paragraphs,
      steps: sec.steps,
      images:
        idx === 0
          ? [{ src: '/api/files/uploads/morning-routine.webp', alt: 'Dưỡng sinh buổi sáng', credit: 'Kho ảnh R2' }]
          : [],
    })),
  });

  assert.equal(edited.revision, 2);
  assert.equal(edited.article.sections[0].images[0].src, '/api/files/uploads/morning-routine.webp');
  assert.equal(edited.audit.publishable, true);

  const approver = new ApproveArticle(repo);
  await assert.rejects(() => approver.execute(base.slug, 1), StaleRevisionError);

  const approved = await approver.execute(base.slug, 2);
  assert.equal(approved.revision, 3);
  assert.equal(approved.audit.publishable, true);
});

test('Worker routes enforce admin auth, R2 allowlist, public /bai/:slug publishable-only SSR, and /sitemap.xml inclusion', async () => {
  const app = createWorkerApp();
  const env = createTestEnv();

  await env.R2.put('backups/secret-snapshot.json', '{"secret":true}', {
    httpMetadata: { contentType: 'application/json' },
  });
  await env.R2.put('uploads/article-cover.webp', new Uint8Array([1, 2, 3, 4]), {
    httpMetadata: { contentType: 'image/webp' },
  });

  const blockedBackup = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/files/backups/secret-snapshot.json'),
    env,
  );
  assert.equal(blockedBackup.status, 404, 'backups/ must never be publicly served');

  const allowedUpload = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/files/uploads/article-cover.webp'),
    env,
  );
  assert.equal(allowedUpload.status, 200);

  const unauthArticles = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/articles'),
    env,
  );
  assert.equal(unauthArticles.status, 401);

  await env.DB.prepare(
    'INSERT INTO transcript_versions (id, video_id, source, language, is_active, r2_key, content_hash, segment_count, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)',
  )
    .bind('tv-1', 'ytSEO202601', 'manual', 'vi', 'transcripts/tv-1.txt', 'hash-1', 2, '2026-12-21T00:00:00Z')
    .run();
  for (const seg of SAMPLE_SEGMENTS) {
    await env.DB.prepare(
      'INSERT INTO transcript_segments (id, version_id, video_id, seq, start_ms, end_ms, text) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(seg.id, 'tv-1', 'ytSEO202601', seg.seq, seg.startMs, seg.endMs, seg.text)
      .run();
  }

  const builtForImport = buildArticle({
    video: { id: 'ytSEO202601', slug: 'bai-viet-cong-khai-test', title: 'Bài viết công khai chuẩn SEO' },
    atoms: SAMPLE_ATOMS,
    segments: SAMPLE_SEGMENTS,
    primaryKeyword: 'dưỡng sinh',
    disclaimer: 'Tham khảo giáo dục.',
    now: '2026-12-21T00:00:00Z',
  });
  const publishableArticle: Article = {
    ...builtForImport,
    sections: [
      {
        ...builtForImport.sections[0],
        paragraphs: ['Duy trì thói quen ngủ trước 23 giờ giúp cơ thể hồi phục năng lượng tự nhiên.'],
      },
      ...builtForImport.sections.slice(1),
    ],
  };

  const draftArticle: Article = {
    ...publishableArticle,
    slug: 'bai-nhap-chua-dat',
    sections: [
      {
        ...publishableArticle.sections[0],
        paragraphs: ['Số liệu chưa có chứng cứ 999%.'],
      },
      ...publishableArticle.sections.slice(1),
    ],
  };

  const authHeaders = {
    Authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
    'Content-Type': 'text/plain; charset=utf-8',
  };

  const importPub = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/articles/import', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(publishableArticle),
    }),
    env,
  );
  assert.equal(importPub.status, 201);

  const beforeApprove = await app.fetch(
    new Request('https://ytgeo.duyvo.win/bai/bai-viet-cong-khai-test'),
    env,
  );
  assert.equal(beforeApprove.status, 404, 'Imported article requires human approval before public SSR');

  const approvePub = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/articles/bai-viet-cong-khai-test/approve', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TEST_ADMIN_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ seenRevision: 1 }),
    }),
    env,
  );
  assert.equal(approvePub.status, 200);

  const importDraft = await app.fetch(
    new Request('https://ytgeo.duyvo.win/api/v1/articles/import', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(draftArticle),
    }),
    env,
  );
  assert.equal(importDraft.status, 201);

  const publicOk = await app.fetch(
    new Request('https://ytgeo.duyvo.win/bai/bai-viet-cong-khai-test'),
    env,
  );
  assert.equal(publicOk.status, 200);
  const publicHtml = await publicOk.text();
  assert.match(publicHtml, /application\/ld\+json/);
  assert.equal(publicHtml.includes('id="article-package"'), false, 'Public SSR should omit admin package blob');

  const publicDraft = await app.fetch(
    new Request('https://ytgeo.duyvo.win/bai/bai-nhap-chua-dat'),
    env,
  );
  assert.equal(publicDraft.status, 404);
  assert.equal(publicDraft.headers.get('Cache-Control'), 'no-store');

  const sitemapRes = await app.fetch(
    new Request('https://ytgeo.duyvo.win/sitemap.xml'),
    env,
  );
  assert.equal(sitemapRes.status, 200);
  const sitemapXml = await sitemapRes.text();
  assert.match(sitemapXml, /https:\/\/ytgeo\.duyvo\.win\/bai\/bai-viet-cong-khai-test/);
  assert.equal(sitemapXml.includes('bai-nhap-chua-dat'), false, 'Draft articles must stay out of sitemap');
});
