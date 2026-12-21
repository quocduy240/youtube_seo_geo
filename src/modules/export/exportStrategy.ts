import type {
  ContentEntityLink,
  EntityRecord,
  KnowledgeAtom,
  SatelliteBriefRecord,
} from '../../core/geoTypes';

export type KnowledgeExportFormat =
  | 'sql_d1'
  | 'kv_bulk'
  | 'satellite_md'
  | 'video_script_json';

export interface KnowledgeExportInput {
  siteUrl: string;
  entities: EntityRecord[];
  atoms: KnowledgeAtom[];
  links: ContentEntityLink[];
  briefs: SatelliteBriefRecord[];
  targetSlug?: string;
}

export interface KnowledgeExportArtifact {
  format: KnowledgeExportFormat;
  filename: string;
  contentType: string;
  content: string;
  recordCount: number;
  generatedAt: string;
}

/**
 * Strategy Pattern contract for exporting Master Knowledge Hub datasets
 * to Cloudflare D1 satellites, Cloudflare KV Bulk, or ready-to-publish Markdown briefs.
 */
export interface KnowledgeExportStrategy {
  readonly format: KnowledgeExportFormat;
  readonly label: string;
  readonly description: string;
  export(input: KnowledgeExportInput): KnowledgeExportArtifact;
}

/**
 * Registry that resolves concrete Knowledge Graph export strategies by format.
 */
export class KnowledgeExportRegistry {
  private readonly strategies = new Map<KnowledgeExportFormat, KnowledgeExportStrategy>();

  constructor(initialStrategies: KnowledgeExportStrategy[] = []) {
    for (const strategy of initialStrategies) {
      this.register(strategy);
    }
  }

  register(strategy: KnowledgeExportStrategy): void {
    this.strategies.set(strategy.format, strategy);
  }

  get(format: KnowledgeExportFormat): KnowledgeExportStrategy | undefined {
    return this.strategies.get(format);
  }

  listFormats(): Array<{ format: KnowledgeExportFormat; label: string; description: string }> {
    return Array.from(this.strategies.values()).map((strategy) => ({
      format: strategy.format,
      label: strategy.label,
      description: strategy.description,
    }));
  }
}
