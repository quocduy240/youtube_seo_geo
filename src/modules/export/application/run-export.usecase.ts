import { ValidationError } from '../../../core/errors';
import type {
  ExportArtifact,
  ExportFormat,
  ExportRequest,
} from '../../../core/types';
import type { VideoRepository } from '../../knowledge/domain/video.repository';
import type { ExportStrategy } from '../domain/export.strategy';
import {
  AiJsonlExportStrategy,
  AnalyticsCsvExportStrategy,
  BlogMarkdownExportStrategy,
  D1SqlExportStrategy,
  GeoLlmsTxtExportStrategy,
  JsonExportStrategy,
  KvBulkExportStrategy,
} from '../infrastructure/strategies';

/**
 * Pluggable registry holding ExportStrategy implementations keyed by format.
 */
export class ExportStrategyRegistry {
  private readonly strategies = new Map<ExportFormat, ExportStrategy>();

  constructor(initialStrategies: ExportStrategy[] = []) {
    for (const strategy of initialStrategies) {
      this.register(strategy);
    }
  }

  public register(strategy: ExportStrategy): void {
    this.strategies.set(strategy.format, strategy);
  }

  public get(format: ExportFormat): ExportStrategy {
    const strategy = this.strategies.get(format);
    if (!strategy) {
      throw new ValidationError(`Unsupported export format: ${format}`);
    }
    return strategy;
  }

  public listMetadata(): Array<{
    format: ExportFormat;
    extension: string;
    contentType: string;
    description: string;
  }> {
    return Array.from(this.strategies.values()).map((s) => ({
      format: s.format,
      extension: s.extension,
      contentType: s.contentType,
      description: s.description,
    }));
  }
}

/**
 * Creates the default registry pre-loaded with all 7 SEO/GEO export strategies.
 */
export function createDefaultExportRegistry(): ExportStrategyRegistry {
  return new ExportStrategyRegistry([
    new D1SqlExportStrategy(),
    new KvBulkExportStrategy(),
    new GeoLlmsTxtExportStrategy(),
    new AiJsonlExportStrategy(),
    new BlogMarkdownExportStrategy(),
    new AnalyticsCsvExportStrategy(),
    new JsonExportStrategy(),
  ]);
}

/**
 * Application Use Case executing filtered exports through the Strategy Pattern.
 */
export class RunExportUseCase {
  private readonly videoRepo: VideoRepository;
  private readonly registry: ExportStrategyRegistry;
  private readonly siteUrl: string;

  constructor(options: {
    videoRepo: VideoRepository;
    registry?: ExportStrategyRegistry;
    siteUrl: string;
  }) {
    this.videoRepo = options.videoRepo;
    this.registry = options.registry ?? createDefaultExportRegistry();
    this.siteUrl = options.siteUrl;
  }

  public async execute(request: ExportRequest): Promise<ExportArtifact> {
    const strategy = this.registry.get(request.format);
    const videos = await this.videoRepo.listForExport({
      videoIds: request.videoIds,
      channelId: request.channelId,
      category: request.category,
    });

    const content = strategy.export(videos, request, { siteUrl: this.siteUrl });
    const stamp = new Date().toISOString().slice(0, 10);

    return {
      format: strategy.format,
      filename: `ytseogep-${strategy.format}-${stamp}.${strategy.extension}`,
      contentType: strategy.contentType,
      content,
      recordCount: videos.length,
      generatedAt: new Date().toISOString(),
    };
  }
}
