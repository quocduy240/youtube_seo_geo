import { GoogleGenAI } from '@google/genai';
import type { KVNamespace } from '@cloudflare/workers-types';
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_AI_HOURLY_LIMIT,
  DEFAULT_GEMINI_MODEL,
  buildKvKey,
} from '../../../core/config';
import { ExternalServiceError, RateLimitError } from '../../../core/errors';
import { createLogger } from '../../../core/logger';
import type { VideoSeoGeoPayload } from '../../../core/types';
import type { RawYouTubeVideo } from '../../ingest/domain/ingest.types';
import {
  aiEnrichmentOutputSchema,
  buildVideoJsonLd,
  clampMetaDescription,
  clampSeoTitle,
  toVietnameseSeoSlug,
  type SeoGeoEnricherPort,
} from '../domain/seo-geo.schema';

const SEO_GEO_SYSTEM_INSTRUCTION = [
  'You are a Senior Vietnamese SEO & GEO (Generative Engine Optimization) Knowledge Architect.',
  'Extract accurate, factual, structured SEO & GEO metadata strictly from the provided YouTube video metadata and transcript.',
  'Rules:',
  '- Write in natural, clear Vietnamese unless the video source is exclusively in English.',
  '- seoTitle must be concise and <= 65 characters.',
  '- metaDescription must be engaging and <= 160 characters.',
  '- tldrSummary must be 2 crisp factual sentences ideal for AI Search citation.',
  '- timeline must contain chronological timestamps (MM:SS or HH:MM:SS) and concise topic labels.',
  '- faq must contain 3 to 6 high-intent user questions and concise factual answers.',
  '- Never fabricate claims not supported by the source title, description, or transcript.',
].join('\n');

const SEO_GEO_JSON_SCHEMA = {
  type: 'object',
  properties: {
    slug: { type: 'string', description: 'ASCII kebab-case Vietnamese SEO URL slug.' },
    seoTitle: { type: 'string', description: 'SEO title <= 65 characters.' },
    metaDescription: { type: 'string', description: 'Meta description <= 160 characters.' },
    speaker: { type: 'string', description: 'Primary speaker or channel host name.' },
    category: { type: 'string', description: 'Primary topical category.' },
    tldrSummary: { type: 'string', description: '2-sentence GEO summary for AI citation.' },
    entities: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key named entities, concepts, conditions, or products.',
    },
    timeline: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          time: { type: 'string', description: 'Timestamp like 00:00 or 12:35.' },
          topic: { type: 'string', description: 'Concise chapter topic.' },
        },
        required: ['time', 'topic'],
      },
    },
    keyTakeaways: {
      type: 'array',
      items: { type: 'string' },
      description: 'Actionable bullet takeaways.',
    },
    faq: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          q: { type: 'string', description: 'High-intent question.' },
          a: { type: 'string', description: 'Direct factual answer.' },
        },
        required: ['q', 'a'],
      },
    },
    keywords: {
      type: 'array',
      items: { type: 'string' },
      description: 'Target SEO and semantic GEO keywords.',
    },
  },
  required: [
    'slug',
    'seoTitle',
    'metaDescription',
    'tldrSummary',
    'entities',
    'timeline',
    'keyTakeaways',
    'faq',
    'keywords',
  ],
} as const;

export interface GeminiClientOptions {
  apiKey: string;
  model?: string;
  siteUrl?: string;
  kv?: KVNamespace;
  dailyLimit?: number;
  hourlyLimit?: number;
  maxRetries?: number;
  interactionRunner?: (prompt: string) => Promise<string>;
}

/**
 * Server-side Gemini SEO/GEO processor using `@google/genai` Interactions API
 * with Structured JSON Output, KV quota caps, and exponential backoff retries.
 */
export class GeminiSeoGeoClient implements SeoGeoEnricherPort {
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;
  private readonly siteUrl: string;
  private readonly kv?: KVNamespace;
  private readonly dailyLimit: number;
  private readonly hourlyLimit: number;
  private readonly maxRetries: number;
  private readonly interactionRunner?: (prompt: string) => Promise<string>;
  private readonly logger = createLogger('seo-geo.gemini-client');

  constructor(options: GeminiClientOptions) {
    this.model = options.model?.trim() || DEFAULT_GEMINI_MODEL;
    this.siteUrl = (options.siteUrl ?? 'https://yt-seo-geo-engine.workers.dev').replace(
      /\/+$/,
      '',
    );
    this.kv = options.kv;
    this.dailyLimit = options.dailyLimit ?? DEFAULT_AI_DAILY_LIMIT;
    this.hourlyLimit = options.hourlyLimit ?? DEFAULT_AI_HOURLY_LIMIT;
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.interactionRunner = options.interactionRunner;

    this.ai = options.interactionRunner
      ? null
      : new GoogleGenAI({
          apiKey: options.apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
  }

  /**
   * Enriches a raw YouTube video into validated SEO/GEO metadata and JSON-LD.
   */
  public async enrichVideo(
    raw: RawYouTubeVideo,
    options?: { siteUrl?: string },
  ): Promise<VideoSeoGeoPayload> {
    await this.enforceAiQuota();

    const prompt = this.buildPrompt(raw);
    const rawJsonText = await this.executeWithRetry(prompt);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawJsonText);
    } catch {
      throw new ExternalServiceError(
        'gemini',
        'Gemini returned non-JSON structured output',
        { statusCode: 502, retryable: true },
      );
    }

    const validated = aiEnrichmentOutputSchema.parse(parsedJson);
    const slug = toVietnameseSeoSlug(validated.slug || raw.title, raw.videoId);
    const seoTitle = clampSeoTitle(validated.seoTitle || raw.title);
    const metaDescription = clampMetaDescription(
      validated.metaDescription || validated.tldrSummary,
    );
    const speaker = validated.speaker?.trim() || raw.channelName || null;
    const category = validated.category?.trim() || null;

    const schemaJsonLd = buildVideoJsonLd(
      {
        videoId: raw.videoId,
        slug,
        title: raw.title,
        seoTitle,
        metaDescription,
        thumbnailUrl: raw.thumbnailUrl,
        publishedAt: raw.publishedAt,
        durationIso: raw.durationIso,
        youtubeUrl: raw.youtubeUrl,
        embedUrl: raw.embedUrl,
        speaker,
        timeline: validated.timeline,
        faq: validated.faq,
      },
      options?.siteUrl ?? this.siteUrl,
    );

    return {
      slug,
      seoTitle,
      metaDescription,
      speaker,
      category,
      tldrSummary: validated.tldrSummary,
      entities: validated.entities,
      timeline: validated.timeline,
      keyTakeaways: validated.keyTakeaways,
      faq: validated.faq,
      keywords: validated.keywords,
      schemaJsonLd,
    };
  }

  private buildPrompt(raw: RawYouTubeVideo): string {
    const truncatedDescription = raw.description.slice(0, 4000);
    const truncatedTranscript = (raw.transcriptText ?? '').slice(0, 14_000);

    return [
      `Video ID: ${raw.videoId}`,
      `Channel: ${raw.channelName ?? 'Unknown'}`,
      `Title: ${raw.title}`,
      `Published At: ${raw.publishedAt ?? 'Unknown'}`,
      `Duration ISO: ${raw.durationIso ?? 'Unknown'}`,
      `Tags: ${raw.tags.join(', ') || 'None'}`,
      '--- DESCRIPTION ---',
      truncatedDescription || '(Empty)',
      '--- TRANSCRIPT ---',
      truncatedTranscript || '(Transcript not available; derive carefully from title and description)',
    ].join('\n');
  }

  private async enforceAiQuota(): Promise<void> {
    if (!this.kv) {
      return;
    }

    const now = new Date();
    const dayBucket = now.toISOString().slice(0, 10);
    const hourBucket = now.toISOString().slice(0, 13).replace(':', '-');

    const dailyKey = buildKvKey.rateLimit('ai-daily', dayBucket);
    const hourlyKey = buildKvKey.rateLimit('ai-hourly', hourBucket);

    const [dailyRaw, hourlyRaw] = await Promise.all([
      this.kv.get(dailyKey),
      this.kv.get(hourlyKey),
    ]);

    const dailyCount = Number.parseInt(dailyRaw ?? '0', 10) || 0;
    const hourlyCount = Number.parseInt(hourlyRaw ?? '0', 10) || 0;

    if (hourlyCount >= this.hourlyLimit) {
      throw new RateLimitError('Hourly AI enrichment quota exceeded', {
        limit: this.hourlyLimit,
        window: 'hour',
      });
    }
    if (dailyCount >= this.dailyLimit) {
      throw new RateLimitError('Daily AI enrichment quota exceeded', {
        limit: this.dailyLimit,
        window: 'day',
      });
    }

    await Promise.all([
      this.kv.put(hourlyKey, String(hourlyCount + 1), { expirationTtl: 3600 }),
      this.kv.put(dailyKey, String(dailyCount + 1), { expirationTtl: 86_400 }),
    ]);
  }

  private async executeWithRetry(prompt: string): Promise<string> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxRetries; attempt += 1) {
      try {
        if (this.interactionRunner) {
          return await this.interactionRunner(prompt);
        }

        if (!this.ai) {
          throw new ExternalServiceError('gemini', 'Gemini client is not initialized');
        }

        const interaction = await this.ai.interactions.create({
          model: this.model,
          input: prompt,
          system_instruction: SEO_GEO_SYSTEM_INSTRUCTION,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SEO_GEO_JSON_SCHEMA,
          },
        });

        const text = interaction.output_text?.trim();
        if (!text) {
          throw new ExternalServiceError(
            'gemini',
            'Gemini returned an empty output_text payload',
            { statusCode: 502, retryable: true },
          );
        }
        return text;
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        const isRetryable =
          (error instanceof ExternalServiceError && error.retryable) ||
          /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed/i.test(
            message,
          );

        if (!isRetryable || attempt === this.maxRetries) {
          break;
        }

        const backoffMs = 300 * 2 ** (attempt - 1);
        this.logger.warn('Transient Gemini error, retrying with backoff', {
          attempt,
          backoffMs,
          reason: message,
        });
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    if (lastError instanceof ExternalServiceError) {
      throw lastError;
    }

    const message =
      lastError instanceof Error ? lastError.message : 'Gemini request failed';
    const statusCode = /401|403|PERMISSION_DENIED|API_KEY_INVALID/i.test(message)
      ? 403
      : /429|RESOURCE_EXHAUSTED/i.test(message)
        ? 429
        : 502;

    throw new ExternalServiceError('gemini', message, {
      statusCode,
      retryable: statusCode === 429 || statusCode >= 500,
    });
  }
}
