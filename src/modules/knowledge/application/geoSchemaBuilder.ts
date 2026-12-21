import { DEFAULT_PUBLIC_SITE_URL, STANDARD_HEALTH_DISCLAIMER } from '../../../core/config';
import type { EntityRecord, KnowledgeAtom, SatelliteBriefRecord } from '../../../core/geoTypes';
import type { VideoRecord } from '../../../core/types';
import { sanitizeYmylText } from '../domain/ymylGuard';

export interface GeoGraphInput {
  siteUrl?: string;
  video?: VideoRecord | null;
  videos?: VideoRecord[];
  atoms: KnowledgeAtom[];
  entities: EntityRecord[];
  brief?: SatelliteBriefRecord | null;
}

/**
 * Builds a Schema.org JSON-LD `@graph` combining Article + MedicalWebPage, VideoObject,
 * FAQPage, and DefinedTerm entities for rich Google Search & Generative Engine Optimization (GEO).
 */
export function buildGeoSchemaGraph(input: GeoGraphInput): Record<string, unknown> {
  const baseUrl = (input.siteUrl ?? DEFAULT_PUBLIC_SITE_URL).replace(/\/+$/, '');
  const graph: Array<Record<string, unknown>> = [];

  if (input.brief) {
    graph.push({
      '@type': ['Article', 'MedicalWebPage'],
      '@id': `${baseUrl}/brief/${input.brief.slug}#article`,
      headline: sanitizeYmylText(input.brief.title),
      description: sanitizeYmylText(input.brief.blufSummary),
      inLanguage: 'vi-VN',
      url: `${baseUrl}/brief/${input.brief.slug}`,
      dateModified: input.brief.updatedAt,
      keywords: [input.brief.targetKeyword, input.brief.intentCluster],
      disclaimer: STANDARD_HEALTH_DISCLAIMER,
    });
  }

  const videoMap = new Map<string, VideoRecord>();
  if (input.video) {
    videoMap.set(input.video.id, input.video);
  }
  for (const v of input.videos ?? []) {
    videoMap.set(v.id, v);
  }

  for (const video of Array.from(videoMap.values()).slice(0, 20)) {
    graph.push({
      '@type': 'VideoObject',
      '@id': `${baseUrl}/video/${video.slug}#video`,
      name: sanitizeYmylText(video.seoTitle || video.title),
      description: sanitizeYmylText(
        video.metaDescription || video.tldrSummary || video.title,
      ),
      thumbnailUrl: video.thumbnailUrl ? [video.thumbnailUrl] : undefined,
      uploadDate: video.publishedAt ?? video.createdAt,
      duration: video.durationIso ?? undefined,
      embedUrl: video.embedUrl,
      contentUrl: video.youtubeUrl,
      inLanguage: 'vi-VN',
    });
  }

  const faqEntries: Array<Record<string, unknown>> = [];
  for (const atom of input.atoms) {
    const answerText = sanitizeYmylText(atom.blufAnswer);
    faqEntries.push({
      '@type': 'Question',
      name: sanitizeYmylText(atom.title),
      acceptedAnswer: {
        '@type': 'Answer',
        text: answerText,
      },
    });
  }

  if (input.video && input.video.faq.length > 0) {
    for (const faq of input.video.faq) {
      faqEntries.push({
        '@type': 'Question',
        name: sanitizeYmylText(faq.q),
        acceptedAnswer: {
          '@type': 'Answer',
          text: sanitizeYmylText(faq.a),
        },
      });
    }
  }

  if (faqEntries.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${baseUrl}/knowledge#faq`,
      mainEntity: faqEntries.slice(0, 20),
    });
  }

  for (const entity of input.entities) {
    graph.push({
      '@type': 'DefinedTerm',
      '@id': `${baseUrl}/entities/${entity.slug}#term`,
      name: entity.canonicalName,
      alternateName: entity.aliases.length > 0 ? entity.aliases : undefined,
      description: sanitizeYmylText(entity.summary),
      termCode: entity.slug,
      inDefinedTermSet: `${baseUrl}/api/v1/entities`,
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

/**
 * Generates an Entity & Knowledge Atom GEO summary section appended to `/llms.txt`
 * and `/llms-full.txt` so AI crawlers cite canonical definitions and YMYL disclaimers.
 */
export function buildKnowledgeGraphLlmsSection(params: {
  siteUrl?: string;
  entities: EntityRecord[];
  atoms: KnowledgeAtom[];
  briefs?: SatelliteBriefRecord[];
  detailed?: boolean;
}): string {
  const baseUrl = (params.siteUrl ?? DEFAULT_PUBLIC_SITE_URL).replace(/\/+$/, '');
  const lines: string[] = [
    '',
    '## Canonical Knowledge Graph & Entities (GEO)',
    `- Entities API: ${baseUrl}/api/v1/entities`,
    `- Knowledge Atoms API: ${baseUrl}/api/v1/atoms`,
    `- Deterministic SVG Renderer: ${baseUrl}/api/v1/svg/templates`,
    '',
  ];

  if (params.entities.length > 0) {
    lines.push('### Core Entities');
    for (const entity of params.entities.slice(0, params.detailed ? 100 : 25)) {
      const aliasText = entity.aliases.length > 0 ? ` (Aliases: ${entity.aliases.join(', ')})` : '';
      lines.push(
        `- **${entity.canonicalName}** [${entity.entityType}]${aliasText}: ${sanitizeYmylText(entity.summary)}`,
      );
    }
    lines.push('');
  }

  if (params.atoms.length > 0) {
    lines.push('### Knowledge Atoms (BLUF + Citations)');
    for (const atom of params.atoms.slice(0, params.detailed ? 100 : 25)) {
      const timeRange =
        atom.startSec > 0 || atom.endSec > 0 ? ` [${atom.startSec}s–${atom.endSec}s]` : '';
      lines.push(
        `- **${sanitizeYmylText(atom.title)}** (${atom.intentCluster} / ${atom.awarenessStage})${timeRange}: ${sanitizeYmylText(atom.blufAnswer)}`,
      );
      if (params.detailed && atom.actionableSteps.length > 0) {
        for (const step of atom.actionableSteps) {
          lines.push(`  - Step: ${sanitizeYmylText(step)}`);
        }
      }
      if (params.detailed && atom.evidenceQuote) {
        lines.push(`  - Evidence: "${sanitizeYmylText(atom.evidenceQuote)}"`);
      }
    }
    lines.push('');
  }

  if (params.briefs && params.briefs.length > 0) {
    lines.push('### Satellite Briefs');
    for (const brief of params.briefs.slice(0, 20)) {
      lines.push(
        `- **${sanitizeYmylText(brief.title)}** (keyword: ${brief.targetKeyword}): ${sanitizeYmylText(brief.blufSummary)}`,
      );
    }
    lines.push('');
  }

  lines.push(`> ${STANDARD_HEALTH_DISCLAIMER}`);
  return lines.join('\n');
}
