import { GoogleGenAI } from '@google/genai';
import type { KVNamespace } from '@cloudflare/workers-types';
import { DEFAULT_AI_DAILY_LIMIT } from '../../../core/config';
import { AppError } from '../../../core/errors';
import type {
  AwarenessStage,
  EntityType,
  IntentCluster,
  RelationType,
  SvgTemplateId,
} from '../../../core/geoTypes';
import { sanitizeYmylText, slugifyVietnamese } from '../domain/ymylGuard';

export interface ExtractedEntityDraft {
  canonicalName: string;
  slug: string;
  entityType: EntityType;
  aliases: string[];
  summary: string;
}

export interface ExtractedAtomDraft {
  title: string;
  slug: string;
  intentCluster: IntentCluster;
  awarenessStage: AwarenessStage;
  blufAnswer: string;
  actionableSteps: string[];
  evidenceQuote: string;
  startSec: number;
  endSec: number;
  speaker: string;
  svgTemplate: SvgTemplateId;
  relatedEntitySlugs: Array<{ slug: string; relationType: RelationType }>;
}

export interface AtomExtractionResult {
  entities: ExtractedEntityDraft[];
  atoms: ExtractedAtomDraft[];
  usedAi: boolean;
}

export interface AtomExtractionInput {
  videoId: string;
  title: string;
  description: string;
  transcriptText?: string;
  speakerHint?: string;
}

const VALID_ENTITY_TYPES = new Set<EntityType>([
  'ingredient',
  'symptom',
  'method',
  'concept',
  'product',
  'expert',
  'lifestyle',
]);

const VALID_INTENTS = new Set<IntentCluster>([
  'thuc_duong',
  'dinh_duong',
  'thao_duoc',
  'loi_song',
  'cau_hoi_thuong_gap',
  'so_sanh',
]);

const VALID_STAGES = new Set<AwarenessStage>([
  'awareness',
  'education',
  'consideration',
  'action',
]);

const VALID_SVG_TEMPLATES = new Set<SvgTemplateId>([
  'yin_yang_balance',
  'habit_loop',
  'remedy_protocol',
  'comparison_matrix',
]);

const VALID_RELATIONS = new Set<RelationType>([
  'mentions',
  'recommends',
  'contrasts',
  'explains',
  'cautions',
]);

const ATOM_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          canonicalName: { type: 'string' },
          entityType: {
            type: 'string',
            enum: ['ingredient', 'symptom', 'method', 'concept', 'product', 'expert', 'lifestyle'],
          },
          aliases: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
        required: ['canonicalName', 'entityType', 'summary'],
      },
    },
    atoms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          intentCluster: {
            type: 'string',
            enum: [
              'thuc_duong',
              'dinh_duong',
              'thao_duoc',
              'loi_song',
              'cau_hoi_thuong_gap',
              'so_sanh',
            ],
          },
          awarenessStage: {
            type: 'string',
            enum: ['awareness', 'education', 'consideration', 'action'],
          },
          blufAnswer: { type: 'string' },
          actionableSteps: { type: 'array', items: { type: 'string' } },
          evidenceQuote: { type: 'string' },
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          svgTemplate: {
            type: 'string',
            enum: ['yin_yang_balance', 'habit_loop', 'remedy_protocol', 'comparison_matrix'],
          },
          relatedEntityNames: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'intentCluster', 'awarenessStage', 'blufAnswer'],
      },
    },
  },
  required: ['entities', 'atoms'],
};

/**
 * Deterministic Zero-LLM extractor used when Gemini API is disabled or offline.
 */
export function buildDeterministicKnowledgeExtraction(
  input: AtomExtractionInput,
): AtomExtractionResult {
  const speaker = (input.speakerHint ?? 'Chuyên gia').trim() || 'Chuyên gia';
  const cleanTitle = sanitizeYmylText(input.title);
  const rawBody = sanitizeYmylText(
    [input.description, input.transcriptText ?? ''].filter(Boolean).join(' ').slice(0, 900),
  );
  const sentences = rawBody
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);

  const entitySlug = slugifyVietnamese(cleanTitle, 56);
  const entities: ExtractedEntityDraft[] = [
    {
      canonicalName: cleanTitle.slice(0, 72),
      slug: entitySlug,
      entityType: 'concept',
      aliases: [],
      summary: sentences[0] ?? `Khái niệm cốt lõi trích xuất từ video "${cleanTitle}".`,
    },
  ];

  const atomTitle = `Tóm tắt trọng tâm: ${cleanTitle}`;
  const atoms: ExtractedAtomDraft[] = [
    {
      title: atomTitle,
      slug: slugifyVietnamese(`${input.videoId}-${atomTitle}`, 84),
      intentCluster: 'dinh_duong',
      awarenessStage: 'education',
      blufAnswer:
        sentences.slice(0, 2).join(' ') ||
        `Video "${cleanTitle}" cung cấp hướng dẫn nền tảng giúp người xem áp dụng lối sống lành mạnh và bền vững.`,
      actionableSteps:
        sentences.slice(1, 4).length > 0
          ? sentences.slice(1, 4)
          : ['Ghi chú nguyên tắc chính từ video.', 'Áp dụng từng bước phù hợp thể trạng cá nhân.'],
      evidenceQuote: sentences[0] ?? cleanTitle,
      startSec: 0,
      endSec: 120,
      speaker,
      svgTemplate: 'remedy_protocol',
      relatedEntitySlugs: [{ slug: entitySlug, relationType: 'explains' }],
    },
  ];

  return { entities, atoms, usedAi: false };
}

/**
 * Extracts structured Entities & Knowledge Atoms from a YouTube video transcript/metadata
 * using the official `@google/genai` Interactions API (`gemini-helium`) with strict
 * KV daily quota enforcement (`AI_DAILY_LIMIT`) and deterministic YMYL sanitization.
 */
export class GeminiAtomExtractor {
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;
  private readonly dailyLimit: number;

  constructor(
    private readonly options: {
      apiKey?: string;
      kv?: KVNamespace;
      dailyLimit?: number;
      model?: string;
    },
  ) {
    this.apiKeyReady = Boolean(options.apiKey && options.apiKey.trim());
    this.ai = this.apiKeyReady
      ? new GoogleGenAI({
          apiKey: options.apiKey!.trim(),
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        })
      : null;
    this.model = options.model?.trim() || 'gemini-helium';
    this.dailyLimit = options.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT;
  }

  private readonly apiKeyReady: boolean;

  private async consumeDailyQuota(): Promise<void> {
    if (!this.options.kv) {
      return;
    }
    const dayKey = `v2:quota:ai:atoms:${new Date().toISOString().slice(0, 10)}`;
    const currentRaw = await this.options.kv.get(dayKey);
    const current = Number(currentRaw ?? '0');
    if (Number.isFinite(current) && current >= this.dailyLimit) {
      throw new AppError(
        `Đã đạt hạn mức trích xuất Knowledge Atom bằng AI trong ngày (${this.dailyLimit} lượt).`,
        'AI_DAILY_LIMIT_REACHED',
        429,
      );
    }
    await this.options.kv.put(dayKey, String(current + 1), {
      expirationTtl: 86400,
    });
  }

  async extract(
    input: AtomExtractionInput,
    options?: { allowAi?: boolean },
  ): Promise<AtomExtractionResult> {
    if (!options?.allowAi || !this.ai) {
      return buildDeterministicKnowledgeExtraction(input);
    }

    await this.consumeDailyQuota();

    const speaker = (input.speakerHint ?? 'Chuyên gia').trim() || 'Chuyên gia';
    const prompt = [
      'Bạn là chuyên gia Knowledge Graph & GEO (Generative Engine Optimization) tiếng Việt.',
      'Hãy trích xuất Entities (thực thể chuẩn hóa) và Knowledge Atoms (đơn vị tri thức nguyên tử) từ dữ liệu video YouTube bên dưới.',
      'QUY TẮC YMYL BẮT BUỘC: Không bao giờ khẳng định "chữa khỏi 100%", "đặc trị tận gốc" hay "thay thế thuốc". Luôn dùng ngôn ngữ khoa học, trung tính, mang tính giáo dục và hỗ trợ sức khỏe.',
      `Video ID: ${input.videoId}`,
      `Diễn giả: ${speaker}`,
      `Tiêu đề: ${input.title}`,
      `Mô tả: ${input.description.slice(0, 2000)}`,
      input.transcriptText ? `Transcript: ${input.transcriptText.slice(0, 6000)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await this.ai.interactions.create({
      model: this.model,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ATOM_EXTRACTION_SCHEMA,
      },
    } as never);

    const outputs = (interaction as unknown as { outputs?: Array<{ type?: string; text?: string }> })
      .outputs;
    const textOutput = outputs?.find((item) => item.type === 'text' && typeof item.text === 'string');
    if (!textOutput?.text) {
      return buildDeterministicKnowledgeExtraction(input);
    }

    let parsed: {
      entities?: Array<{
        canonicalName?: string;
        entityType?: string;
        aliases?: string[];
        summary?: string;
      }>;
      atoms?: Array<{
        title?: string;
        intentCluster?: string;
        awarenessStage?: string;
        blufAnswer?: string;
        actionableSteps?: string[];
        evidenceQuote?: string;
        startSec?: number;
        endSec?: number;
        svgTemplate?: string;
        relatedEntityNames?: string[];
      }>;
    };

    try {
      parsed = JSON.parse(textOutput.text);
    } catch {
      return buildDeterministicKnowledgeExtraction(input);
    }

    const entities: ExtractedEntityDraft[] = (parsed.entities ?? [])
      .filter((e) => e.canonicalName && e.canonicalName.trim().length > 1)
      .slice(0, 12)
      .map((e) => {
        const name = sanitizeYmylText(e.canonicalName!.trim());
        const entityType = VALID_ENTITY_TYPES.has(e.entityType as EntityType)
          ? (e.entityType as EntityType)
          : 'concept';
        return {
          canonicalName: name,
          slug: slugifyVietnamese(name, 64),
          entityType,
          aliases: (e.aliases ?? []).map((a) => sanitizeYmylText(a)).filter(Boolean).slice(0, 6),
          summary: sanitizeYmylText(e.summary ?? `Thực thể kiến thức liên quan tới ${name}.`),
        };
      });

    const entitySlugByName = new Map(
      entities.map((entity) => [entity.canonicalName.toLowerCase(), entity.slug]),
    );

    const atoms: ExtractedAtomDraft[] = (parsed.atoms ?? [])
      .filter((a) => a.title && a.blufAnswer)
      .slice(0, 8)
      .map((a) => {
        const cleanTitle = sanitizeYmylText(a.title!);
        const intentCluster = VALID_INTENTS.has(a.intentCluster as IntentCluster)
          ? (a.intentCluster as IntentCluster)
          : 'dinh_duong';
        const awarenessStage = VALID_STAGES.has(a.awarenessStage as AwarenessStage)
          ? (a.awarenessStage as AwarenessStage)
          : 'education';
        const svgTemplate = VALID_SVG_TEMPLATES.has(a.svgTemplate as SvgTemplateId)
          ? (a.svgTemplate as SvgTemplateId)
          : 'remedy_protocol';
        const relatedEntitySlugs = (a.relatedEntityNames ?? [])
          .map((name) => {
            const slug = entitySlugByName.get(name.toLowerCase()) ?? slugifyVietnamese(name, 64);
            const relationType: RelationType = VALID_RELATIONS.has('explains')
              ? 'explains'
              : 'mentions';
            return { slug, relationType };
          })
          .filter((rel) => Boolean(rel.slug));

        return {
          title: cleanTitle,
          slug: slugifyVietnamese(`${input.videoId}-${cleanTitle}`, 84),
          intentCluster,
          awarenessStage,
          blufAnswer: sanitizeYmylText(a.blufAnswer!),
          actionableSteps: (a.actionableSteps ?? [])
            .map((step) => sanitizeYmylText(step))
            .filter(Boolean)
            .slice(0, 6),
          evidenceQuote: sanitizeYmylText(a.evidenceQuote ?? ''),
          startSec: Math.max(0, Math.floor(Number(a.startSec ?? 0) || 0)),
          endSec: Math.max(0, Math.floor(Number(a.endSec ?? 0) || 0)),
          speaker,
          svgTemplate,
          relatedEntitySlugs,
        };
      });

    if (entities.length === 0 && atoms.length === 0) {
      return buildDeterministicKnowledgeExtraction(input);
    }

    return { entities, atoms, usedAi: true };
  }
}
