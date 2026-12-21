import type {
  ExportFormat,
  ExportRequest,
  VideoRecord,
} from '../../../core/types';

/**
 * Strategy Pattern contract for pluggable multi-format knowledge exporters.
 */
export interface ExportStrategy {
  readonly format: ExportFormat;
  readonly extension: string;
  readonly contentType: string;
  readonly description: string;
  export(
    videos: VideoRecord[],
    request: ExportRequest,
    context: { siteUrl: string },
  ): string;
}
