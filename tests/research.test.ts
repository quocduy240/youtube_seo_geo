import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ExtractResearchUseCase,
  verifiedQuote,
  type ResearchKnowledgeWriter,
} from '../src/modules/research/application/extract-research.usecase';
import { chunkMarkdown } from '../src/modules/research/domain/markdownChunker';
import {
  ResearchBusyError,
  ResearchNotFoundError,
  type ResearchDocument,
  type ResearchProgress,
} from '../src/modules/research/domain/research.types';
import type { AtomExtractionResult } from '../src/modules/knowledge/infrastructure/geminiAtomExtractor';

const QUOTE = 'gạo lứt rang giữ được nhiều chất xơ hơn gạo trắng';
const SAMPLE_DOC: ResearchDocument = {
  id: 'res-1',
  title: 'Báo cáo',
  filename: 'a.md',
  r2Key: 'research/res-1/source.md',
  contentHash: 'h',
  charCount: 10,
  chunkCount: 2,
  nextChunk: 0,
  atomCount: 0,
  unverifiedQuotes: 0,
  status: 'uploaded',
  lastError: null,
  uploadedBy: 'quocduy240@gmail.com',
  createdAt: '',
  updatedAt: '',
};
const SAMPLE_SOURCE = `## Một\n\n${QUOTE}. ${'a '.repeat(2000)}\n\n## Hai\n\n${'b '.repeat(2000)}`;

const SAMPLE_EXTRACTION: AtomExtractionResult = {
  entities: [
    {
      canonicalName: 'Gạo lứt',
      slug: 'gao-lut',
      entityType: 'ingredient',
      aliases: [],
      summary: 'Ngũ cốc nguyên cám giàu chất xơ.',
    },
  ],
  atoms: [
    {
      title: 'Gạo lứt rang',
      slug: 'res-1-gao-lut-rang',
      intentCluster: 'thuc_duong',
      awarenessStage: 'problem_aware',
      blufAnswer: 'Trả lời ngắn gọn về gạo lứt rang.',
      actionableSteps: ['Bước 1: Ngâm gạo trước khi rang.'],
      evidenceQuote: QUOTE,
      startSec: 0,
      endSec: 0,
      speaker: 'Báo cáo nghiên cứu',
      svgTemplate: 'remedy_protocol',
      relatedEntitySlugs: [{ slug: 'gao-lut', relationType: 'mentions' }],
    },
  ],
  usedAi: true,
};

function setup(options: {
  claim?: boolean;
  found?: ResearchDocument | null;
  failOnCall?: number;
  existingEntity?: boolean;
} = {}) {
  let extractCalls = 0;
  const savedProgress: Array<{ id: string; progress: ResearchProgress }> = [];
  const atomCalls: Array<Record<string, unknown>> = [];
  const briefCalls: Array<Record<string, unknown>> = [];
  const entityUpsertCalls: Array<Record<string, unknown>> = [];

  const documents = {
    async findById() {
      return options.found === undefined ? SAMPLE_DOC : options.found;
    },
    async claimForExtraction() {
      return options.claim ?? true;
    },
    async saveProgress(id: string, progress: ResearchProgress) {
      savedProgress.push({ id, progress });
    },
  };

  const extractor = {
    async extract() {
      extractCalls += 1;
      if (extractCalls === options.failOnCall) {
        throw new Error('boom');
      }
      return SAMPLE_EXTRACTION;
    },
  };

  const knowledge: ResearchKnowledgeWriter = {
    async findEntityBySlug(slug: string) {
      if (!options.existingEntity) return null;
      return {
        id: `ent_existing_${slug}`,
        slug,
        canonicalName: 'Gạo lứt sẵn có',
        entityType: 'ingredient',
        aliases: [],
        summary: 'Thực thể đã duyệt',
        attributes: {},
        createdAt: '',
        updatedAt: '',
      };
    },
    async upsertEntity(input) {
      entityUpsertCalls.push(input as unknown as Record<string, unknown>);
      return {
        id: 'e1',
        slug: input.slug ?? 'gao-lut',
        canonicalName: input.canonicalName,
        entityType: input.entityType,
        aliases: input.aliases ?? [],
        summary: input.summary,
        attributes: input.attributes ?? {},
        createdAt: '',
        updatedAt: '',
      };
    },
    async upsertKnowledgeAtom(input) {
      atomCalls.push(input as unknown as Record<string, unknown>);
      return {
        id: 'a1',
        videoId: input.videoId,
        sourceType: input.sourceType ?? 'video',
        sourceId: input.sourceId ?? null,
        slug: input.slug ?? 'slug',
        title: input.title,
        intentCluster: input.intentCluster,
        awarenessStage: input.awarenessStage,
        blufAnswer: input.blufAnswer,
        actionableSteps: input.actionableSteps ?? [],
        evidenceQuote: input.evidenceQuote ?? '',
        startSec: input.startSec ?? 0,
        endSec: input.endSec ?? 0,
        speaker: input.speaker ?? 'Chuyên gia',
        ymylDisclaimerRequired: true,
        svgTemplate: input.svgTemplate ?? null,
        svgData: null,
        status: input.status ?? 'draft',
        reviewedAt: null,
        reviewerEmail: null,
        createdAt: '',
        updatedAt: '',
      };
    },
    async linkAtomEntitiesBatch() {
      return undefined;
    },
    async upsertSatelliteBrief(input) {
      briefCalls.push(input as unknown as Record<string, unknown>);
      return {
        id: 'b1',
        slug: input.slug ?? 'slug',
        title: input.title,
        targetKeyword: input.targetKeyword,
        intentCluster: input.intentCluster,
        blufSummary: input.blufSummary,
        atomIds: input.atomIds,
        entityIds: input.entityIds,
        svgTemplate: input.svgTemplate ?? null,
        markdownContent: input.markdownContent,
        schemaJsonLd: input.schemaJsonLd,
        status: input.status ?? 'draft',
        createdAt: '',
        updatedAt: '',
      };
    },
  };

  const useCase = new ExtractResearchUseCase({
    documents,
    extractor,
    knowledge,
    readSource: async () => SAMPLE_SOURCE,
  });

  return {
    useCase,
    savedProgress,
    atomCalls,
    briefCalls,
    entityUpsertCalls,
    getExtractCalls: () => extractCalls,
  };
}

test('chunkMarkdown cắt theo H1-H3 và bỏ qua dấu # trong khối mã', () => {
  const chunks = chunkMarkdown('# A\n\nx\n\n```\n# không phải heading\n```\n\n## B\n\ny', 40);
  assert.deepEqual(
    chunks.map((chunk) => chunk.heading),
    ['A', 'A > B'],
  );
});

test('chunkMarkdown gộp mục ngắn, cắt mục dài trong giới hạn và bỏ heading rỗng', () => {
  assert.equal(chunkMarkdown('# A\n\na\n\n## B\n\nb').length, 1);
  const chunks = chunkMarkdown(`# A\n\n${'từ '.repeat(500)}`, 200);
  assert.ok(chunks.length > 5);
  assert.ok(chunks.every((chunk) => chunk.content.length <= 200));
  assert.deepEqual(chunkMarkdown('# Chỉ có tiêu đề\n'), []);
});

test('verifiedQuote chỉ giữ trích dẫn nguyên văn đủ 6 từ', () => {
  assert.equal(verifiedQuote(QUOTE, `Kết luận: ${QUOTE}.`), QUOTE);
  assert.equal(verifiedQuote('gạo lứt chữa được mọi bệnh tật', QUOTE), '');
  assert.equal(verifiedQuote('gạo lứt', QUOTE), '');
});

test('ExtractResearchUseCase lưu atom & brief ở dạng nháp kèm cảnh báo sức khỏe và không ghi đè thực thể cũ', async () => {
  const ctx = setup({ existingEntity: true });
  const result = await ctx.useCase.execute('res-1', 1);

  assert.equal(result.processedChunks, 1);
  assert.equal(result.remainingChunks, 1);
  assert.equal(result.atomsAdded, 1);
  assert.equal(result.unverifiedQuotes, 0);
  assert.equal(ctx.entityUpsertCalls.length, 0);
  assert.equal(ctx.atomCalls[0]?.status, 'draft');
  assert.equal(ctx.atomCalls[0]?.sourceType, 'research');
  assert.equal(ctx.atomCalls[0]?.evidenceQuote, QUOTE);
  assert.equal(ctx.briefCalls[0]?.status, 'draft');
  assert.match(String(ctx.briefCalls[0]?.markdownContent ?? ''), /không thay thế chẩn đoán/i);
  assert.equal(ctx.savedProgress[0]?.progress.nextChunk, 1);
  assert.equal(ctx.savedProgress[0]?.progress.status, 'partial');
});

test('ExtractResearchUseCase giữ tiến độ khi lỗi giữa chừng', async () => {
  const ctx = setup({ failOnCall: 2 });
  const result = await ctx.useCase.execute('res-1', 5);
  assert.equal(result.processedChunks, 1);
  assert.equal(result.remainingChunks, 1);
  assert.notEqual(result.warning, null);
  assert.equal(ctx.savedProgress[0]?.progress.nextChunk, 1);
  assert.equal(ctx.savedProgress[0]?.progress.status, 'partial');
});

test('ExtractResearchUseCase ném lỗi và đánh dấu failed khi đoạn đầu lỗi', async () => {
  const ctx = setup({ failOnCall: 1 });
  await assert.rejects(() => ctx.useCase.execute('res-1'), /boom/);
  assert.equal(ctx.savedProgress[0]?.progress.status, 'failed');
});

test('ExtractResearchUseCase không gọi AI khi không tìm thấy, đang bận hoặc đã xong', async () => {
  await assert.rejects(() => setup({ found: null }).useCase.execute('x'), ResearchNotFoundError);
  const busy = setup({ claim: false });
  await assert.rejects(() => busy.useCase.execute('res-1'), ResearchBusyError);
  assert.equal(busy.getExtractCalls(), 0);

  const done = setup({ found: { ...SAMPLE_DOC, nextChunk: 9 } });
  const doneResult = await done.useCase.execute('res-1');
  assert.equal(doneResult.remainingChunks, 0);
  assert.equal(done.getExtractCalls(), 0);
});

test('Migration 0007_deep_research_source.sql thuần sạch D1 (không --, không WITH)', () => {
  const sql = readFileSync('migrations/0007_deep_research_source.sql', 'utf8');
  assert.equal(/--/.test(sql), false);
  assert.equal(/\bWITH\b/i.test(sql), false);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS research_documents/);
  assert.match(sql, /ALTER TABLE knowledge_atoms ADD COLUMN source_type/);
  assert.match(sql, /ALTER TABLE knowledge_atoms ADD COLUMN source_id/);
});
