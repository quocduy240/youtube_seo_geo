import {
  buildR2Key,
  resolveKvBinding,
  resolveR2Binding,
} from '../../../core/config';
import { ExternalServiceError, ValidationError } from '../../../core/errors';
import type { Env } from '../../../core/types';
import { auditArticle } from '../../../domain/article/ArticleAuditor';
import { D1ArticleRepository } from '../../../infrastructure/article/D1ArticleRepository';
import {
  D1ChannelRepository,
  D1IngestJobRepository,
} from '../../ingest/infrastructure/d1-job.repo';
import { R2RawStorageRepository } from '../../ingest/infrastructure/r2-raw.repo';
import {
  generateLlmsTxt,
  generateSitemapXml,
} from '../../seo-geo/application/geo-generator.usecase';
import {
  buildVideoJsonLd,
  clampMetaDescription,
  clampSeoTitle,
  toVietnameseSeoSlug,
} from '../../seo-geo/domain/seo-geo.schema';
import type {
  BackupSummary,
  CloudImportPayload,
  WarmupSummary,
} from '../domain/cloud-sync.types';
import { D1VideoRepository } from '../infrastructure/d1-video.repo';
import { KnowledgeCompilerRepository } from '../infrastructure/knowledgeCompilerRepository';
import { KnowledgeRepository } from '../infrastructure/knowledgeRepository';
import { KVVideoCache } from '../infrastructure/kv-video.cache';
import { SatelliteTargetRepository } from '../infrastructure/satelliteTargetRepository';
import {
  buildGeoSchemaGraph,
  buildKnowledgeGraphLlmsSection,
} from './geoSchemaBuilder';

export type { BackupSummary, CloudImportPayload, WarmupSummary };

const MAX_IMPORT_ITEMS = 500;

/**
 * Reads live Cloudflare D1 state and pre-populates all global KV `v5:` caches.
 */
export async function warmCloudflareKvCache(env: Env, siteUrl: string): Promise<WarmupSummary> {
  const kv = resolveKvBinding(env);
  if (!kv) {
    throw new ExternalServiceError('cloudflare', 'Thiếu binding KV để làm nóng Edge Cache.');
  }

  const videoRepo = new D1VideoRepository(env.DB);
  const channelRepo = new D1ChannelRepository(env.DB);
  const jobRepo = new D1IngestJobRepository(env.DB);
  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const compilerRepo = new KnowledgeCompilerRepository(env.DB);
  const articleRepo = new D1ArticleRepository(env.DB);
  const kvCache = new KVVideoCache(kv);

  const [videoPage, channels, jobs, allVideos, entities, approvedAtoms, briefs, gapMatrix, coverage, latestArticles] =
    await Promise.all([
      videoRepo.searchSummaries({ page: 1, limit: 24 }),
      channelRepo.listAll(),
      jobRepo.listRecent(10),
      videoRepo.listAllForGeo(500),
      knowledgeRepo.listEntities({ limit: 100 }),
      knowledgeRepo.listAtoms({ status: 'approved', limit: 100 }),
      knowledgeRepo.listSatelliteBriefs(20, { publicOnly: true }),
      compilerRepo.getContentGapMatrix(),
      compilerRepo.getGeoCoverageReport(),
      articleRepo.list(200).catch(() => []),
    ]);

  const bootstrapPayload = {
    videos: videoPage.items,
    totalVideos: videoPage.total,
    channels,
    jobs,
  };
  const llmsCompact = generateLlmsTxt(allVideos, siteUrl, false);
  const llmsFull = generateLlmsTxt(allVideos, siteUrl, true);
  const publishedArticles = latestArticles
    .filter((item) => auditArticle(item.article).publishable)
    .map((item) => ({ slug: item.article.slug, updatedAt: item.article.updatedAt }));
  const sitemapXml = generateSitemapXml(allVideos, siteUrl, publishedArticles);
  const schemaBody = JSON.stringify({
    ok: true,
    data: buildGeoSchemaGraph({
      siteUrl,
      videos: allVideos.slice(0, 20),
      entities: entities.slice(0, 50),
      atoms: approvedAtoms.slice(0, 50),
      brief: briefs[0] ?? null,
    }),
  });
  const kgLlmsCompact = buildKnowledgeGraphLlmsSection({
    siteUrl, entities, atoms: approvedAtoms, briefs, detailed: false,
  });
  const kgLlmsFull = buildKnowledgeGraphLlmsSection({
    siteUrl, entities, atoms: approvedAtoms, briefs, detailed: true,
  });
  const gapBody = JSON.stringify({
    ok: true,
    data: gapMatrix,
    meta: {
      totalEntities: gapMatrix.length,
      totalGapCells: gapMatrix.reduce((sum, row) => sum + row.missingStages.length, 0),
    },
  });
  const coverageBody = JSON.stringify({ ok: true, data: coverage });
  const topVideos = allVideos.slice(0, 10);

  await Promise.all([
    kvCache.setBootstrap(bootstrapPayload),
    kvCache.setLlmsTxt(llmsCompact, false),
    kvCache.setLlmsTxt(llmsFull, true),
    kvCache.setSitemapXml(sitemapXml),
    kvCache.setKgArtifact('schema', schemaBody),
    kvCache.setKgArtifact('llms_compact', kgLlmsCompact),
    kvCache.setKgArtifact('llms_full', kgLlmsFull),
    kvCache.setKgArtifact('gap_matrix', gapBody),
    kvCache.setKgArtifact('coverage', coverageBody),
    ...topVideos.map((video) => kvCache.setVideoBySlug(video)),
  ]);

  const encoder = new TextEncoder();
  const totalBytes = [
    JSON.stringify(bootstrapPayload),
    llmsCompact, llmsFull, sitemapXml, schemaBody, kgLlmsCompact, kgLlmsFull, gapBody, coverageBody,
  ].reduce((sum, text) => sum + encoder.encode(text).byteLength, 0);

  return {
    warmedKeys: [
      'bootstrap', 'llms.txt', 'llms-full.txt', 'sitemap.xml',
      'kg:schema', 'kg:llms_compact', 'kg:llms_full', 'kg:gap_matrix', 'kg:coverage',
    ],
    warmedVideos: topVideos.length,
    totalBytes,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Snapshots all 7 Cloudflare D1 tables directly into Cloudflare R2 (`backups/snapshot-*.json`).
 */
export async function createCloudflareD1BackupToR2(env: Env, siteUrl: string): Promise<BackupSummary> {
  const r2 = resolveR2Binding(env);
  if (!r2) {
    throw new ExternalServiceError('cloudflare', 'Thiếu binding R2 để lưu trữ bản sao lưu.');
  }

  const videoRepo = new D1VideoRepository(env.DB);
  const channelRepo = new D1ChannelRepository(env.DB);
  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const targetRepo = new SatelliteTargetRepository(env.DB);

  const [channels, videos, entities, atoms, links, briefs, targets] = await Promise.all([
    channelRepo.listAll(),
    videoRepo.listAllForGeo(MAX_IMPORT_ITEMS),
    knowledgeRepo.listEntities({ limit: MAX_IMPORT_ITEMS }),
    knowledgeRepo.listAtoms({ status: 'all', limit: MAX_IMPORT_ITEMS }),
    knowledgeRepo.listLinks(MAX_IMPORT_ITEMS),
    knowledgeRepo.listSatelliteBriefs(200),
    targetRepo.listTargets(false),
  ]);

  const generatedAt = new Date().toISOString();
  const snapshotId = `snapshot-${generatedAt.replace(/[:.]/g, '-')}`;
  const counts = {
    channels: channels.length, videos: videos.length, entities: entities.length,
    atoms: atoms.length, links: links.length, briefs: briefs.length, targets: targets.length,
  };
  const payloadJson = JSON.stringify(
    {
      version: 'ytseogep-backup-v1',
      generatedAt,
      siteUrl,
      counts,
      data: { channels, videos, entities, atoms, links, briefs, targets },
    },
    null,
    2,
  );
  const r2Key = buildR2Key.backup(snapshotId);
  await r2.put(r2Key, payloadJson, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
    customMetadata: { snapshotId, version: 'ytseogep-backup-v1' },
  });

  return {
    snapshotId,
    r2Key,
    downloadUrl: `/api/v1/cloud/backup/${snapshotId}`,
    bytes: new TextEncoder().encode(payloadJson).byteLength,
    counts,
    generatedAt,
  };
}

/**
 * Idempotently imports real JSON datasets or backup snapshots into D1 + R2 and warms KV `v3:`.
 */
export async function importCloudflareDataset(
  env: Env,
  siteUrl: string,
  rawBody: (CloudImportPayload & { data?: CloudImportPayload }) | null,
): Promise<{ imported: Record<string, number>; warmedKeys: string[] }> {
  if (!rawBody || typeof rawBody !== 'object') {
    throw new ValidationError('Payload JSON nhập dữ liệu lên Cloudflare không hợp lệ.');
  }

  const source: CloudImportPayload =
    rawBody.data && typeof rawBody.data === 'object' ? rawBody.data : rawBody;
  const warmCache = rawBody.warmCache !== false;
  const collections = [
    source.channels, source.videos, source.entities, source.atoms,
    source.links, source.briefs, source.targets,
  ];
  if (collections.some((arr) => Array.isArray(arr) && arr.length > MAX_IMPORT_ITEMS)) {
    throw new ValidationError(`Mỗi nhóm dữ liệu nhập tối đa ${MAX_IMPORT_ITEMS} bản ghi.`);
  }

  const r2 = resolveR2Binding(env);
  const rawRepo = r2 ? new R2RawStorageRepository(r2) : null;
  const channelRepo = new D1ChannelRepository(env.DB);
  const videoRepo = new D1VideoRepository(env.DB);
  const knowledgeRepo = new KnowledgeRepository(env.DB);
  const targetRepo = new SatelliteTargetRepository(env.DB);

  const imported = {
    channels: 0, videos: 0, entities: 0, atoms: 0, links: 0, briefs: 0, targets: 0, r2Archived: 0,
  };

  for (const ch of source.channels ?? []) {
    if (!ch?.id?.trim() || !ch?.name?.trim() || !ch?.url?.trim()) continue;
    await channelRepo.upsert({
      id: ch.id.trim(), handle: ch.handle?.trim() || ch.id.trim(),
      name: ch.name.trim(), url: ch.url.trim(), autoSync: ch.autoSync !== false,
    });
    imported.channels += 1;
  }

  for (const v of source.videos ?? []) {
    if (!v?.id?.trim() || !v?.title?.trim() || !v?.youtubeUrl?.trim()) continue;
    const videoId = v.id.trim();
    const slug = v.slug?.trim() || toVietnameseSeoSlug(v.seoTitle || v.title, videoId);
    const seoTitle = clampSeoTitle(v.seoTitle || v.title);
    const metaDescription = clampMetaDescription(v.metaDescription || v.tldrSummary || v.title);
    const embedUrl = v.embedUrl?.trim() || `https://www.youtube.com/embed/${videoId}`;
    const thumbnailUrl = v.thumbnailUrl ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const publishedAt = v.publishedAt ?? new Date().toISOString();

    let r2RawKey = v.r2RawKey ?? null;
    let r2TranscriptKey = v.r2TranscriptKey ?? null;
    if (rawRepo) {
      r2RawKey = await rawRepo.saveRawVideo(v.channelId ?? 'imported', videoId, {
        videoId, channelId: v.channelId ?? null, channelName: v.speaker ?? null, title: v.title,
        description: metaDescription, publishedAt, durationIso: v.durationIso ?? null,
        youtubeUrl: v.youtubeUrl, embedUrl, thumbnailUrl, tags: v.keywords ?? [],
        transcriptText: v.transcriptText ?? null, source: 'youtube_oembed', fetchedAt: new Date().toISOString(),
      });
      imported.r2Archived += 1;
      if (v.transcriptText?.trim()) {
        r2TranscriptKey = await rawRepo.saveTranscript(videoId, v.transcriptText.trim());
        imported.r2Archived += 1;
      }
    }

    const schemaJsonLd = v.schemaJsonLd ?? buildVideoJsonLd(
      {
        videoId, slug, title: v.title, seoTitle, metaDescription, thumbnailUrl, publishedAt,
        durationIso: v.durationIso ?? null, youtubeUrl: v.youtubeUrl, embedUrl,
        speaker: v.speaker ?? null, timeline: v.timeline ?? [], faq: v.faq ?? [],
      },
      siteUrl,
    );

    await videoRepo.upsert({
      id: videoId, channelId: v.channelId ?? null, slug, title: v.title, seoTitle, metaDescription,
      speaker: v.speaker ?? null, category: v.category ?? null, publishedAt,
      durationIso: v.durationIso ?? null, youtubeUrl: v.youtubeUrl, embedUrl, thumbnailUrl,
      tldrSummary: v.tldrSummary ?? metaDescription, entities: v.entities ?? [],
      timeline: v.timeline ?? [], keyTakeaways: v.keyTakeaways ?? [], faq: v.faq ?? [],
      keywords: v.keywords ?? [], schemaJsonLd, r2RawKey, r2TranscriptKey,
    });
    imported.videos += 1;
  }

  for (const ent of source.entities ?? []) {
    if (!ent?.canonicalName?.trim() || !ent?.summary?.trim()) continue;
    await knowledgeRepo.upsertEntity({
      id: ent.id, slug: ent.slug, canonicalName: ent.canonicalName,
      entityType: ent.entityType ?? 'concept', aliases: ent.aliases ?? [],
      summary: ent.summary, attributes: ent.attributes ?? {},
    });
    imported.entities += 1;
  }

  for (const atom of source.atoms ?? []) {
    if (!atom?.videoId?.trim() || !atom?.title?.trim() || !atom?.blufAnswer?.trim()) continue;
    await knowledgeRepo.upsertKnowledgeAtom({
      id: atom.id, videoId: atom.videoId.trim(), sourceType: atom.sourceType, sourceId: atom.sourceId, slug: atom.slug, title: atom.title,
      intentCluster: atom.intentCluster ?? 'dinh_duong', awarenessStage: atom.awarenessStage ?? 'education',
      blufAnswer: atom.blufAnswer, actionableSteps: atom.actionableSteps ?? [],
      evidenceQuote: atom.evidenceQuote ?? '', startSec: atom.startSec ?? 0, endSec: atom.endSec ?? 0,
      speaker: atom.speaker ?? 'Chuyên gia', svgTemplate: atom.svgTemplate ?? 'remedy_protocol',
      status: atom.status ?? 'draft',
    });
    imported.atoms += 1;
  }

  const validLinks = (source.links ?? []).filter(
    (l) => l?.atomId?.trim() && l?.entityId?.trim() && l?.relationType,
  );
  if (validLinks.length > 0) {
    await knowledgeRepo.linkAtomEntitiesBatch(validLinks);
    imported.links = validLinks.length;
  }

  for (const brief of source.briefs ?? []) {
    if (!brief?.title?.trim() || !brief?.targetKeyword?.trim() || !brief?.markdownContent?.trim()) continue;
    await knowledgeRepo.upsertSatelliteBrief({
      id: brief.id, slug: brief.slug, title: brief.title, targetKeyword: brief.targetKeyword,
      intentCluster: brief.intentCluster ?? 'dinh_duong', blufSummary: brief.blufSummary || brief.title,
      atomIds: brief.atomIds ?? [], entityIds: brief.entityIds ?? [],
      svgTemplate: brief.svgTemplate ?? 'remedy_protocol', markdownContent: brief.markdownContent,
      schemaJsonLd: brief.schemaJsonLd ?? {}, status: brief.status ?? 'ready',
    });
    imported.briefs += 1;
  }

  for (const target of source.targets ?? []) {
    if (!target?.siteName?.trim() || !target?.domain?.trim()) continue;
    await targetRepo.upsertTarget(target);
    imported.targets += 1;
  }

  const kv = resolveKvBinding(env);
  let warmedKeys: string[] = [];
  if (kv) {
    await new KVVideoCache(kv).invalidateGeoCaches().catch(() => undefined);
    if (warmCache) {
      const warmResult = await warmCloudflareKvCache(env, siteUrl).catch(() => null);
      warmedKeys = warmResult?.warmedKeys ?? [];
    }
  }

  return { imported, warmedKeys };
}
