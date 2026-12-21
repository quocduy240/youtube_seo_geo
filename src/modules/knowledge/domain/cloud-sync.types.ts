import type {
  AtomStatus,
  AwarenessStage,
  EntityType,
  IntentCluster,
  RelationType,
  SvgTemplateId,
} from '../../../core/geoTypes';
import type { FaqItem, TimelineItem } from '../../../core/types';

export interface WarmupSummary {
  warmedKeys: string[];
  warmedVideos: number;
  totalBytes: number;
  generatedAt: string;
}

export interface BackupSummary {
  snapshotId: string;
  r2Key: string;
  downloadUrl: string;
  bytes: number;
  counts: Record<string, number>;
  generatedAt: string;
}

export interface CloudImportPayload {
  channels?: Array<{ id: string; handle?: string; name: string; url: string; autoSync?: boolean }>;
  videos?: Array<{
    id: string;
    channelId?: string | null;
    slug?: string;
    title: string;
    seoTitle?: string;
    metaDescription?: string | null;
    speaker?: string | null;
    category?: string | null;
    publishedAt?: string | null;
    durationIso?: string | null;
    youtubeUrl: string;
    embedUrl?: string;
    thumbnailUrl?: string | null;
    tldrSummary?: string | null;
    entities?: string[];
    timeline?: TimelineItem[];
    keyTakeaways?: string[];
    faq?: FaqItem[];
    keywords?: string[];
    schemaJsonLd?: Record<string, unknown> | null;
    r2RawKey?: string | null;
    r2TranscriptKey?: string | null;
    transcriptText?: string | null;
  }>;
  entities?: Array<{
    id?: string;
    slug?: string;
    canonicalName: string;
    entityType?: EntityType;
    aliases?: string[];
    summary: string;
    attributes?: Record<string, unknown>;
  }>;
  atoms?: Array<{
    id?: string;
    videoId: string;
    sourceType?: 'video' | 'research';
    sourceId?: string | null;
    slug?: string;
    title: string;
    intentCluster?: IntentCluster;
    awarenessStage?: AwarenessStage;
    blufAnswer: string;
    actionableSteps?: string[];
    evidenceQuote?: string;
    startSec?: number;
    endSec?: number;
    speaker?: string | null;
    svgTemplate?: SvgTemplateId | null;
    status?: AtomStatus;
  }>;
  links?: Array<{ atomId: string; entityId: string; relationType: RelationType; confidence?: number }>;
  briefs?: Array<{
    id?: string;
    slug?: string;
    title: string;
    targetKeyword: string;
    intentCluster?: IntentCluster;
    blufSummary: string;
    atomIds?: string[];
    entityIds?: string[];
    svgTemplate?: SvgTemplateId | null;
    markdownContent: string;
    schemaJsonLd?: Record<string, unknown>;
    status?: 'draft' | 'ready' | 'published';
  }>;
  targets?: Array<{
    id?: string;
    siteName: string;
    domain: string;
    toneProfile?: string;
    defaultCta?: string | null;
    webhookUrl?: string | null;
    active?: boolean;
  }>;
  warmCache?: boolean;
}
