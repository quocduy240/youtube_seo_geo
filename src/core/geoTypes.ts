export type EntityType =
  | 'ingredient'
  | 'symptom'
  | 'method'
  | 'concept'
  | 'product'
  | 'expert'
  | 'lifestyle';

export type IntentCluster =
  | 'thuc_duong'
  | 'dinh_duong'
  | 'thao_duoc'
  | 'loi_song'
  | 'cau_hoi_thuong_gap'
  | 'so_sanh';

export type AwarenessStage =
  | 'awareness'
  | 'education'
  | 'consideration'
  | 'action'
  | 'unaware'
  | 'problem_aware'
  | 'solution_aware'
  | 'product_aware';

export type AtomStatus = 'draft' | 'approved' | 'archived';

export type RelationType =
  | 'mentions'
  | 'recommends'
  | 'contrasts'
  | 'explains'
  | 'cautions';

export type SvgTemplateId =
  | 'yin_yang_balance'
  | 'habit_loop'
  | 'remedy_protocol'
  | 'comparison_matrix';

export interface EntityRecord {
  id: string;
  slug: string;
  canonicalName: string;
  entityType: EntityType;
  aliases: string[];
  summary: string;
  attributes: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeAtom {
  id: string;
  videoId: string;
  /** 'research' nghĩa là videoId chứa mã báo cáo, không phải video YouTube. */
  sourceType?: 'video' | 'research';
  sourceId?: string | null;
  slug: string;
  title: string;
  intentCluster: IntentCluster;
  awarenessStage: AwarenessStage;
  blufAnswer: string;
  actionableSteps: string[];
  evidenceQuote: string;
  startSec: number;
  endSec: number;
  speaker: string;
  ymylDisclaimerRequired: boolean;
  svgTemplate: SvgTemplateId | null;
  svgData: Record<string, unknown> | null;
  status: AtomStatus;
  reviewedAt: string | null;
  reviewerEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentEntityLink {
  id: string;
  atomId: string;
  entityId: string;
  relationType: RelationType;
  confidence: number;
  createdAt: string;
}

export interface SatelliteBriefRecord {
  id: string;
  slug: string;
  title: string;
  targetKeyword: string;
  intentCluster: IntentCluster;
  blufSummary: string;
  atomIds: string[];
  entityIds: string[];
  svgTemplate: SvgTemplateId | null;
  markdownContent: string;
  schemaJsonLd: Record<string, unknown>;
  status: 'draft' | 'ready' | 'published';
  createdAt: string;
  updatedAt: string;
}

export interface SatelliteTargetRecord {
  id: string;
  siteName: string;
  domain: string;
  toneProfile: string;
  defaultCta: string | null;
  webhookUrl: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ContentGapRow {
  entityId: string;
  entitySlug: string;
  canonicalName: string;
  entityType: EntityType;
  counts: {
    unaware: number;
    problem_aware: number;
    solution_aware: number;
    product_aware: number;
  };
  totalAtoms: number;
  missingStages: Array<'unaware' | 'problem_aware' | 'solution_aware' | 'product_aware'>;
}

export interface GeoCoverageReport {
  totalVideos: number;
  withTranscript: number;
  withApprovedAtom: number;
  withEntityLink: number;
  withSvgTemplate: number;
  fullyCoveredVideos: number;
  coveragePercent: number;
  pendingEnrichCount: number;
  generatedAt: string;
}

export interface SatelliteBriefPayload {
  brief: SatelliteBriefRecord;
  primaryEntity: EntityRecord | null;
  relatedEntities: EntityRecord[];
  atoms: KnowledgeAtom[];
  siteUrl: string;
}
