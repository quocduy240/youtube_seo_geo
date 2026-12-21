import type {
  D1Database,
  ExecutionContext,
  Fetcher,
  KVNamespace,
  MessageBatch,
  Queue,
  R2Bucket,
  ScheduledController,
} from '@cloudflare/workers-types';

/**
 * Deployment environments supported by the Worker runtime.
 */
export type EnvironmentName = 'development' | 'staging' | 'production';

/**
 * Supported YouTube ingestion entry types.
 */
export type IngestInputType = 'channel' | 'playlist' | 'single' | 'batch';

/**
 * Lifecycle states of a background ingestion job in Cloudflare D1.
 */
export type IngestJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

/**
 * Export formats supported by the Strategy Pattern Export Engine.
 */
export type ExportFormat =
  | 'json'
  | 'd1_sql'
  | 'kv_bulk'
  | 'geo_llms_txt'
  | 'ai_jsonl'
  | 'blog_md'
  | 'analytics_csv';

/**
 * Queue payload enqueued per YouTube video for asynchronous processing.
 */
export interface IngestQueueMessage {
  jobId: string;
  videoId: string;
  channelId: string | null;
  sourceUrl: string;
  inputType: IngestInputType;
  requestedBy: string;
  enqueuedAt: string;
  attempt?: number;
  title?: string;
  description?: string;
  speakerHint?: string;
  transcriptText?: string;
  extractAtoms?: boolean;
}

/**
 * Cloudflare Worker environment bindings and secrets matching `wrangler.jsonc`.
 * Secrets (ADMIN_TOKEN, GEMINI_API_KEY, YOUTUBE_API_KEY, CF_ACCESS_AUD) must be
 * provisioned via `wrangler secret put` and never exposed to client bundles.
 */
export interface Env {
  ASSETS?: Fetcher;
  DB: D1Database;
  KV: KVNamespace;
  R2: R2Bucket;
  CACHE_KV?: KVNamespace;
  STORAGE_R2?: R2Bucket;
  INGEST_QUEUE?: Queue<IngestQueueMessage>;
  ADMIN_TOKEN?: string;
  ADMIN_EMAIL?: string;
  GEMINI_API_KEY?: string;
  YOUTUBE_API_KEY?: string;
  ALLOWED_ADMIN_EMAIL: string;
  ENVIRONMENT?: EnvironmentName;
  PUBLIC_SITE_URL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  AI_DAILY_LIMIT?: string;
  AI_HOURLY_LIMIT?: string;
  GEMINI_MODEL?: string;
  ARTICLE_AI_MODEL?: string;
  ARTICLE_DAILY_TOKENS?: string;
  ARTICLE_NIGHTLY_UPGRADE?: string;
  WEBHOOK_SIGNING_SECRET?: string;
}

/**
 * Verified admin identity attached to each authenticated request context.
 */
export interface AuthenticatedAdmin {
  email: string;
  source: 'admin-token' | 'cf-access-jwt' | 'cf-access-header' | 'dev-header';
  verifiedAt: string;
}

/**
 * Request-scoped variables stored inside Hono context.
 */
export interface AppVariables {
  admin: AuthenticatedAdmin;
  requestId: string;
}

/**
 * Typed Hono environment generic shared across presentation routes.
 */
export interface WorkerBindings {
  Bindings: Env;
  Variables: AppVariables;
}

/**
 * Re-exported Cloudflare runtime handler types for clean module boundaries.
 */
export type WorkerExecutionContext = ExecutionContext;
export type WorkerScheduledController = ScheduledController;
export type WorkerQueueBatch = MessageBatch<IngestQueueMessage>;

/**
 * Channel source stored in D1 (`channels` table) for scheduled RSS auto-sync.
 */
export interface ChannelRecord {
  id: string;
  handle: string;
  name: string;
  url: string;
  autoSync: boolean;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Background ingestion job stored in D1 (`ingest_jobs` table).
 */
export interface IngestJobRecord {
  id: string;
  inputType: IngestInputType;
  targetUrl: string;
  status: IngestJobStatus;
  totalVideos: number;
  processedVideos: number;
  failedVideos: number;
  errorLog: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Chapter/timestamp entry for VideoObject timeline & GEO navigation.
 */
export interface TimelineItem {
  time: string;
  topic: string;
}

/**
 * Structured Q&A pair for FAQPage JSON-LD and Generative Engine Optimization.
 */
export interface FaqItem {
  q: string;
  a: string;
}

/**
 * SEO & GEO structured enrichment output generated per YouTube video.
 */
export interface VideoSeoGeoPayload {
  slug: string;
  seoTitle: string;
  metaDescription: string;
  speaker: string | null;
  category: string | null;
  tldrSummary: string;
  entities: string[];
  timeline: TimelineItem[];
  keyTakeaways: string[];
  faq: FaqItem[];
  keywords: string[];
  schemaJsonLd: Record<string, unknown>;
}

/**
 * Complete video knowledge entity persisted in Cloudflare D1 (`videos` table).
 */
export interface VideoRecord {
  id: string;
  channelId: string | null;
  slug: string;
  title: string;
  seoTitle: string;
  metaDescription: string | null;
  speaker: string | null;
  category: string | null;
  publishedAt: string | null;
  durationIso: string | null;
  youtubeUrl: string;
  embedUrl: string;
  thumbnailUrl: string | null;
  tldrSummary: string | null;
  entities: string[];
  timeline: TimelineItem[];
  keyTakeaways: string[];
  faq: FaqItem[];
  keywords: string[];
  schemaJsonLd: Record<string, unknown> | null;
  r2RawKey: string | null;
  r2TranscriptKey: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Compact video projection for paginated lists and < 50 KB bootstrap payloads.
 */
export interface VideoSummary {
  id: string;
  slug: string;
  title: string;
  seoTitle: string;
  speaker: string | null;
  category: string | null;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  tldrSummary: string | null;
}

/**
 * Export request contract consumed by the Strategy Pattern Export Engine.
 */
export interface ExportRequest {
  format: ExportFormat;
  videoIds?: string[];
  channelId?: string;
  category?: string;
  fields?: Array<keyof VideoRecord>;
  includeFullContent?: boolean;
}

/**
 * Output artifact produced by an ExportStrategy implementation.
 */
export interface ExportArtifact {
  format: ExportFormat;
  filename: string;
  contentType: string;
  content: string;
  recordCount: number;
  generatedAt: string;
}

/**
 * Standardized API success envelope.
 */
export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta?: {
    requestId?: string;
    total?: number;
    page?: number;
    limit?: number;
    cached?: boolean;
  };
}

/**
 * Standardized API error envelope.
 */
export interface ApiErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}
