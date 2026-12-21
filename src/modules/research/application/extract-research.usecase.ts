import { STANDARD_HEALTH_DISCLAIMER } from '../../../core/config';
import { AppError } from '../../../core/errors';
import type { KnowledgeRepository } from '../../knowledge/infrastructure/knowledgeRepository';
import type {
  AtomExtractionResult,
  ExtractedAtomDraft,
  GeminiAtomExtractor,
} from '../../knowledge/infrastructure/geminiAtomExtractor';
import { appendHealthDisclaimer, sanitizeYmylText } from '../../knowledge/domain/ymylGuard';
import { chunkMarkdown } from '../domain/markdownChunker';
import {
  ResearchBusyError,
  ResearchNotFoundError,
  type ResearchDocument,
  type ResearchRepositoryPort,
} from '../domain/research.types';

export type ResearchKnowledgeWriter = Pick<
  KnowledgeRepository,
  'findEntityBySlug' | 'upsertEntity' | 'upsertKnowledgeAtom' | 'linkAtomEntitiesBatch' | 'upsertSatelliteBrief'
>;

export interface ExtractResearchResult {
  documentId: string;
  processedChunks: number;
  remainingChunks: number;
  atomsAdded: number;
  unverifiedQuotes: number;
  warning: string | null;
}

export const MAX_CHUNKS_PER_REQUEST = 5;
const MIN_QUOTE_WORDS = 6;

const canonical = (text: string): string =>
  sanitizeYmylText(text).toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();

/** Trích dẫn chỉ được giữ khi có nguyên văn (từ 6 từ) trong đúng đoạn đã gửi cho AI. */
export function verifiedQuote(quote: string, chunk: string): string {
  const needle = canonical(quote);
  if (needle.split(' ').length < MIN_QUOTE_WORDS) return '';
  return ` ${canonical(chunk)} `.includes(` ${needle} `) ? quote : '';
}

export class ExtractResearchUseCase {
  constructor(
    private readonly deps: {
      documents: ResearchRepositoryPort;
      readSource: (document: ResearchDocument) => Promise<string>;
      extractor: Pick<GeminiAtomExtractor, 'extract'>;
      knowledge: ResearchKnowledgeWriter;
    },
  ) {}

  async execute(documentId: string, maxChunks = 3): Promise<ExtractResearchResult> {
    const document = await this.deps.documents.findById(documentId);
    if (!document) throw new ResearchNotFoundError();
    const chunks = chunkMarkdown(await this.deps.readSource(document));
    if (document.nextChunk >= chunks.length) {
      return {
        documentId,
        processedChunks: 0,
        remainingChunks: 0,
        atomsAdded: 0,
        unverifiedQuotes: 0,
        warning: null,
      };
    }
    if (!(await this.deps.documents.claimForExtraction(documentId))) {
      throw new ResearchBusyError();
    }

    const limit = Math.min(Math.max(Math.floor(maxChunks) || 1, 1), MAX_CHUNKS_PER_REQUEST);
    const end = Math.min(chunks.length, document.nextChunk + limit);
    let next = document.nextChunk;
    let atomsAdded = 0;
    let unverified = 0;
    let failure: unknown = null;

    for (const chunk of chunks.slice(next, end)) {
      try {
        const extraction = await this.deps.extractor.extract(
          {
            videoId: document.id,
            sourceKind: 'research',
            title: chunk.heading || document.title,
            description: '',
            transcriptText: chunk.content,
            speakerHint: 'Báo cáo nghiên cứu',
          },
          { allowAi: true },
        );
        const saved = await this.persist(document, chunk.content, extraction);
        atomsAdded += saved.atoms;
        unverified += saved.unverified;
        next = chunk.index + 1;
      } catch (error) {
        failure = error;
        break;
      }
    }

    const warning =
      failure === null
        ? null
        : failure instanceof AppError
          ? failure.message
          : 'Không tách được một đoạn báo cáo.';
    await this.deps.documents.saveProgress(documentId, {
      nextChunk: next,
      atomCount: document.atomCount + atomsAdded,
      unverifiedQuotes: document.unverifiedQuotes + unverified,
      status: next >= chunks.length ? 'extracted' : next > 0 ? 'partial' : 'failed',
      lastError: warning,
    });
    if (failure !== null && next === document.nextChunk) throw failure;

    return {
      documentId,
      processedChunks: next - document.nextChunk,
      remainingChunks: chunks.length - next,
      atomsAdded,
      unverifiedQuotes: unverified,
      warning,
    };
  }

  private async persist(
    document: ResearchDocument,
    chunk: string,
    extraction: AtomExtractionResult,
  ): Promise<{ atoms: number; unverified: number }> {
    const entityIds = new Map<string, string>();
    for (const draft of extraction.entities) {
      // Không để báo cáo ghi đè thực thể đã có (bảng entities hiển thị công khai).
      const entity =
        (await this.deps.knowledge.findEntityBySlug(draft.slug)) ??
        (await this.deps.knowledge.upsertEntity(draft));
      entityIds.set(draft.slug, entity.id);
    }
    let unverified = 0;
    for (const draft of extraction.atoms) {
      const quote = verifiedQuote(draft.evidenceQuote, chunk);
      if (!quote) unverified += 1;
      await this.persistAtom(document, { ...draft, evidenceQuote: quote }, entityIds);
    }
    return { atoms: extraction.atoms.length, unverified };
  }

  private async persistAtom(
    document: ResearchDocument,
    draft: ExtractedAtomDraft,
    entityIds: Map<string, string>,
  ): Promise<void> {
    const atom = await this.deps.knowledge.upsertKnowledgeAtom({
      videoId: document.id,
      sourceType: 'research',
      sourceId: document.id,
      slug: draft.slug,
      title: draft.title,
      intentCluster: draft.intentCluster,
      awarenessStage: draft.awarenessStage,
      blufAnswer: draft.blufAnswer,
      actionableSteps: draft.actionableSteps,
      evidenceQuote: draft.evidenceQuote,
      startSec: 0,
      endSec: 0,
      speaker: draft.speaker,
      svgTemplate: draft.svgTemplate,
      status: 'draft',
    });
    const linked = draft.relatedEntitySlugs.flatMap((relation) => {
      const entityId = entityIds.get(relation.slug);
      return entityId ? [{ atomId: atom.id, entityId, relationType: relation.relationType }] : [];
    });
    await this.deps.knowledge.linkAtomEntitiesBatch(linked);

    const steps = atom.actionableSteps.map((step) => `- ${step}`).join('\n');
    const markdown = [
      `# ${atom.title}`,
      atom.blufAnswer,
      steps && `## Các bước tham khảo\n\n${steps}`,
      atom.evidenceQuote && `## Trích từ báo cáo\n\n> ${atom.evidenceQuote}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    await this.deps.knowledge.upsertSatelliteBrief({
      slug: atom.slug,
      title: atom.title,
      targetKeyword: atom.title,
      intentCluster: atom.intentCluster,
      blufSummary: atom.blufAnswer,
      atomIds: [atom.id],
      entityIds: linked.map((link) => link.entityId),
      svgTemplate: atom.svgTemplate,
      markdownContent: appendHealthDisclaimer(markdown, STANDARD_HEALTH_DISCLAIMER),
      schemaJsonLd: {},
      status: 'draft',
    });
  }
}
