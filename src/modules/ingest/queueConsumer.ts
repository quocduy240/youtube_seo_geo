import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_PUBLIC_SITE_URL,
  resolveKvBinding,
  resolveR2Binding,
} from '../../core/config';
import { ensureD1Schema } from '../../core/d1-schema';
import { createLogger } from '../../core/logger';
import type { Env, WorkerQueueBatch } from '../../core/types';
import { D1VideoRepository } from '../knowledge/infrastructure/d1-video.repo';
import { GeminiAtomExtractor } from '../knowledge/infrastructure/geminiAtomExtractor';
import { KnowledgeRepository } from '../knowledge/infrastructure/knowledgeRepository';
import { KVVideoCache } from '../knowledge/infrastructure/kv-video.cache';
import { IngestYouTubeUseCase } from './application/ingest-video.usecase';
import { D1ChannelRepository, D1IngestJobRepository } from './infrastructure/d1-job.repo';
import { R2RawStorageRepository } from './infrastructure/r2-raw.repo';
import { YouTubeFetcher } from './infrastructure/youtube.fetcher';

/**
 * Processes asynchronous YouTube ingestion + Knowledge Atom extraction messages
 * from Cloudflare Queues (`INGEST_QUEUE`).
 *
 * Flow per message:
 * 1. Ingests video metadata & archives raw/transcript JSON to R2 when needed.
 * 2. Extracts canonical Entities & Knowledge Atoms (Zero-LLM deterministic by default;
 *    uses Gemini Interactions API only when `extractAtoms` is enabled and `GEMINI_API_KEY` is configured).
 * 3. Persists entities, atoms, and entity-atom links into D1 (`KnowledgeRepository`).
 * 4. Updates `ingest_jobs` counters and refreshes KV cache.
 */
export async function consumeIngestQueue(
  batch: WorkerQueueBatch,
  env: Env,
): Promise<{ processed: number; failed: number }> {
  const logger = createLogger('worker.queue');
  const kv = resolveKvBinding(env);
  const r2 = resolveR2Binding(env);

  if (!env.DB || !kv || !r2) {
    logger.warn('Skipping queue batch due to missing DB/KV/R2 bindings');
    return { processed: 0, failed: 0 };
  }

  await ensureD1Schema(env.DB);

  const jobRepo = new D1IngestJobRepository(env.DB);
  const videoRepo = new D1VideoRepository(env.DB);
  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const cache = new KVVideoCache(kv);
  const rawStorage = new R2RawStorageRepository(r2);

  const ingestUseCase = new IngestYouTubeUseCase({
    fetcher: new YouTubeFetcher({ youtubeApiKey: env.YOUTUBE_API_KEY }),
    rawStorage,
    jobRepo,
    channelRepo: new D1ChannelRepository(env.DB),
    videoRepo,
    cache,
    siteUrl: env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL,
  });

  const dailyLimit = Number(env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT) || DEFAULT_AI_DAILY_LIMIT;
  const extractor = new GeminiAtomExtractor({
    apiKey: env.GEMINI_API_KEY,
    kv,
    dailyLimit,
    model: env.GEMINI_MODEL,
  });

  let processed = 0;
  let failed = 0;

  for (const msg of batch.messages) {
    try {
      const payload = msg.body;
      let title = payload.title?.trim() ?? '';
      let description = payload.description?.trim() ?? '';
      let speakerHint = payload.speakerHint?.trim();

      if (!title) {
        const videoRecord = await ingestUseCase.processSingleVideo(
          payload.videoId,
          payload.channelId,
          false,
        );
        title = videoRecord.title;
        description = videoRecord.tldrSummary ?? videoRecord.metaDescription ?? videoRecord.title;
        speakerHint = speakerHint ?? videoRecord.speaker ?? undefined;
      } else if (payload.transcriptText) {
        await rawStorage.saveTranscript(payload.videoId, payload.transcriptText);
      }

      const extraction = await extractor.extract(
        {
          videoId: payload.videoId,
          title,
          description,
          transcriptText: payload.transcriptText,
          speakerHint,
        },
        { allowAi: Boolean(payload.extractAtoms && env.GEMINI_API_KEY) },
      );

      const entityIdBySlug = new Map<string, string>();
      for (const entityDraft of extraction.entities) {
        const storedEntity = await knowledgeRepo.upsertEntity({
          canonicalName: entityDraft.canonicalName,
          slug: entityDraft.slug,
          entityType: entityDraft.entityType,
          aliases: entityDraft.aliases,
          summary: entityDraft.summary,
        });
        entityIdBySlug.set(storedEntity.slug, storedEntity.id);
      }

      for (const atomDraft of extraction.atoms) {
        const storedAtom = await knowledgeRepo.upsertKnowledgeAtom({
          videoId: payload.videoId,
          slug: atomDraft.slug,
          title: atomDraft.title,
          intentCluster: atomDraft.intentCluster,
          awarenessStage: atomDraft.awarenessStage,
          blufAnswer: atomDraft.blufAnswer,
          actionableSteps: atomDraft.actionableSteps,
          evidenceQuote: atomDraft.evidenceQuote,
          startSec: atomDraft.startSec,
          endSec: atomDraft.endSec,
          speaker: atomDraft.speaker,
          svgTemplate: atomDraft.svgTemplate,
        });

        for (const rel of atomDraft.relatedEntitySlugs) {
          const entityId = entityIdBySlug.get(rel.slug);
          if (entityId) {
            await knowledgeRepo.linkAtomEntity({
              atomId: storedAtom.id,
              entityId,
              relationType: rel.relationType,
            });
          }
        }
      }

      const updated = await jobRepo.incrementProgress(payload.jobId, { processed: 1 });
      if (updated) {
        await cache.setJobStatus(updated);
      }
      await cache.invalidateGeoCaches();

      processed += 1;
      msg.ack();
    } catch (err) {
      failed += 1;
      logger.error('Queue message processing failed', {
        videoId: msg.body.videoId,
        reason: err instanceof Error ? err.message : 'unknown',
      });
      await jobRepo.incrementProgress(msg.body.jobId, { failed: 1 }).catch(() => null);
      msg.retry();
    }
  }

  return { processed, failed };
}
