import { z } from 'zod';
import type { Env, EnvironmentName, ExportFormat } from './types';

/**
 * Hard-locked administrator email authorized to access protected admin routes.
 */
export const DEFAULT_ADMIN_EMAIL = 'quocduy240@gmail.com' as const;

/**
 * Mandatory YMYL & E-E-A-T health education disclaimer attached to health knowledge exports.
 */
export const STANDARD_HEALTH_DISCLAIMER =
  'Nội dung mang tính giáo dục về lối sống thuận tự nhiên và thực dưỡng hiện đại, không thay thế chẩn đoán hay chỉ định điều trị từ bác sĩ chuyên khoa.' as const;

/**
 * Official canonical public domain for the ytseogep webapp and GEO endpoints.
 */
export const DEFAULT_PUBLIC_SITE_URL = 'https://ytgeo.duyvo.win' as const;

/**
 * Cache key version prefix. Bump whenever cached payload schemas change.
 */
export const CACHE_VERSION = 'v3' as const;

/**
 * Default Gemini model identifier used for server-side SEO/GEO enrichment.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-helium' as const;

/**
 * Default rate-limit caps for server-side AI enrichment endpoints.
 */
export const DEFAULT_AI_DAILY_LIMIT = 200;
export const DEFAULT_AI_HOURLY_LIMIT = 30;

/**
 * SEO, GEO, and edge payload guardrails enforced across modules.
 */
export const SEO_LIMITS = {
  maxSeoTitleLength: 65,
  maxMetaDescriptionLength: 160,
  maxBootstrapPayloadBytes: 50 * 1024,
} as const;

/**
 * Edge KV cache TTL durations in seconds.
 */
export const CACHE_TTL_SECONDS = {
  bootstrap: 180,
  videoSeo: 3600,
  llmsTxt: 1800,
  sitemapXml: 1800,
  jobStatus: 300,
  knowledgeGraph: 600,
} as const;

/**
 * Cloudflare Queues processing constraints matching wrangler.jsonc.
 */
export const QUEUE_CONFIG = {
  queueName: 'youtube-ingest-queue',
  deadLetterQueueName: 'youtube-ingest-dlq',
  maxBatchSize: 5,
  maxBatchTimeoutSeconds: 10,
  maxRetries: 3,
} as const;

/**
 * Exhaustive list of export formats registered in the Strategy Pattern engine.
 */
export const SUPPORTED_EXPORT_FORMATS: readonly ExportFormat[] = [
  'json',
  'd1_sql',
  'kv_bulk',
  'geo_llms_txt',
  'ai_jsonl',
  'blog_md',
  'analytics_csv',
] as const;

const SAFE_KEY_SEGMENT_REGEX = /[^a-zA-Z0-9._-]/g;

/**
 * Zod schema acting as Single Source of Truth for Worker environment variables.
 */
export const runtimeEnvSchema = z.object({
  ALLOWED_ADMIN_EMAIL: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .default(DEFAULT_ADMIN_EMAIL),
  ENVIRONMENT: z
    .enum(['development', 'staging', 'production'])
    .default('production'),
  PUBLIC_SITE_URL: z
    .string()
    .trim()
    .url()
    .default(DEFAULT_PUBLIC_SITE_URL),
  GEMINI_API_KEY: z.string().trim().min(1, 'GEMINI_API_KEY is required'),
  YOUTUBE_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default(DEFAULT_GEMINI_MODEL),
  CF_ACCESS_TEAM_DOMAIN: z.string().trim().optional().default(''),
  CF_ACCESS_AUD: z.string().trim().optional().default(''),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(DEFAULT_AI_DAILY_LIMIT),
  AI_HOURLY_LIMIT: z.coerce.number().int().positive().default(DEFAULT_AI_HOURLY_LIMIT),
});

/**
 * Validated, immutable runtime configuration parsed from Cloudflare Worker `Env`.
 */
export interface RuntimeConfig {
  allowedAdminEmail: string;
  environment: EnvironmentName;
  publicSiteUrl: string;
  geminiApiKey: string;
  youtubeApiKey: string;
  geminiModel: string;
  cfAccessTeamDomain: string;
  cfAccessAud: string;
  aiDailyLimit: number;
  aiHourlyLimit: number;
  isProduction: boolean;
}

/**
 * Parses and validates Worker environment variables into a typed RuntimeConfig.
 *
 * @param env - Raw Cloudflare Worker environment bindings.
 * @returns Normalized and validated RuntimeConfig.
 * @throws ZodError if required variables or formats are invalid.
 */
export function parseRuntimeConfig(env: Partial<Env>): RuntimeConfig {
  const parsed = runtimeEnvSchema.parse({
    ALLOWED_ADMIN_EMAIL: env.ALLOWED_ADMIN_EMAIL ?? DEFAULT_ADMIN_EMAIL,
    ENVIRONMENT: env.ENVIRONMENT ?? 'production',
    PUBLIC_SITE_URL: env.PUBLIC_SITE_URL ?? DEFAULT_PUBLIC_SITE_URL,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    YOUTUBE_API_KEY: env.YOUTUBE_API_KEY,
    GEMINI_MODEL: env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
    CF_ACCESS_TEAM_DOMAIN: env.CF_ACCESS_TEAM_DOMAIN,
    CF_ACCESS_AUD: env.CF_ACCESS_AUD,
    AI_DAILY_LIMIT: env.AI_DAILY_LIMIT ?? DEFAULT_AI_DAILY_LIMIT,
    AI_HOURLY_LIMIT: env.AI_HOURLY_LIMIT ?? DEFAULT_AI_HOURLY_LIMIT,
  });

  const normalizedSiteUrl = parsed.PUBLIC_SITE_URL.replace(/\/+$/, '');

  return {
    allowedAdminEmail: parsed.ALLOWED_ADMIN_EMAIL,
    environment: parsed.ENVIRONMENT,
    publicSiteUrl: normalizedSiteUrl,
    geminiApiKey: parsed.GEMINI_API_KEY,
    youtubeApiKey: parsed.YOUTUBE_API_KEY,
    geminiModel: parsed.GEMINI_MODEL,
    cfAccessTeamDomain: parsed.CF_ACCESS_TEAM_DOMAIN.replace(/\/+$/, ''),
    cfAccessAud: parsed.CF_ACCESS_AUD,
    aiDailyLimit: parsed.AI_DAILY_LIMIT,
    aiHourlyLimit: parsed.AI_HOURLY_LIMIT,
    isProduction: parsed.ENVIRONMENT === 'production',
  };
}

/**
 * Resolves the active Cloudflare KV namespace binding (`KV` or legacy `CACHE_KV`).
 */
export function resolveKvBinding(env: Partial<Env>) {
  return env.KV ?? env.CACHE_KV;
}

/**
 * Resolves the active Cloudflare R2 bucket binding (`R2` or legacy `STORAGE_R2`).
 */
export function resolveR2Binding(env: Partial<Env>) {
  return env.R2 ?? env.STORAGE_R2;
}

/**
 * Ensures mandatory Cloudflare infrastructure bindings exist at runtime.
 *
 * @param env - Worker environment bindings object.
 * @throws Error listing any missing Cloudflare bindings.
 */
export function assertCloudflareBindings(env: Partial<Env>): void {
  const missing: string[] = [];
  if (!env.DB) missing.push('DB (D1Database)');
  if (!resolveKvBinding(env)) missing.push('KV (KVNamespace)');
  if (!resolveR2Binding(env)) missing.push('R2 (R2Bucket)');

  if (missing.length > 0) {
    throw new Error(`Missing required Cloudflare bindings: ${missing.join(', ')}`);
  }
}

/**
 * Checks whether a candidate email strictly matches the whitelisted admin account.
 *
 * @param candidateEmail - Email extracted from Cloudflare Access JWT or header.
 * @param allowedEmail - Whitelisted admin email (defaults to quocduy240@gmail.com).
 * @returns True only when the normalized email matches exactly.
 */
export function isAuthorizedAdminEmail(
  candidateEmail: string | null | undefined,
  allowedEmail: string = DEFAULT_ADMIN_EMAIL,
): boolean {
  if (!candidateEmail || typeof candidateEmail !== 'string') {
    return false;
  }
  const normalizedCandidate = candidateEmail.trim().toLowerCase();
  const normalizedAllowed = allowedEmail.trim().toLowerCase();
  return normalizedCandidate.length > 0 && normalizedCandidate === normalizedAllowed;
}

/**
 * Sanitizes an identifier segment before embedding it in KV or R2 keys.
 *
 * @param raw - Untrusted identifier such as channelId, videoId, or slug.
 * @returns Safe path segment stripped of traversal characters.
 */
export function sanitizeStorageSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\.\.+/g, '-')
    .replace(SAFE_KEY_SEGMENT_REGEX, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!cleaned) {
    throw new Error('Storage key segment cannot be empty after sanitization');
  }
  return cleaned;
}

/**
 * Deterministic versioned Cloudflare KV key builders.
 */
export const buildKvKey = {
  bootstrap: (): string => `${CACHE_VERSION}:bootstrap:public`,
  videoSeo: (slug: string): string =>
    `${CACHE_VERSION}:video:seo:${sanitizeStorageSegment(slug)}`,
  llmsTxt: (full = false): string =>
    `${CACHE_VERSION}:geo:${full ? 'llms-full-txt' : 'llms-txt'}`,
  sitemapXml: (): string => `${CACHE_VERSION}:geo:sitemap-xml`,
  kgSchema: (): string => `${CACHE_VERSION}:kg:schema`,
  kgLlms: (full = false): string =>
    `${CACHE_VERSION}:kg:${full ? 'llms-full' : 'llms-compact'}`,
  kgGapMatrix: (): string => `${CACHE_VERSION}:kg:gap-matrix`,
  kgCoverage: (): string => `${CACHE_VERSION}:kg:coverage`,
  jobStatus: (jobId: string): string =>
    `${CACHE_VERSION}:job:status:${sanitizeStorageSegment(jobId)}`,
  rateLimit: (scope: string, identifier: string): string =>
    `${CACHE_VERSION}:ratelimit:${sanitizeStorageSegment(scope)}:${sanitizeStorageSegment(identifier)}`,
} as const;

/**
 * Deterministic Cloudflare R2 object key builders.
 */
export const buildR2Key = {
  rawVideo: (channelId: string, videoId: string): string =>
    `raw/${sanitizeStorageSegment(channelId)}/${sanitizeStorageSegment(videoId)}.json`,
  transcript: (videoId: string): string =>
    `transcripts/${sanitizeStorageSegment(videoId)}.txt`,
  exportArtifact: (jobId: string, extension: string): string =>
    `exports/${sanitizeStorageSegment(jobId)}.${sanitizeStorageSegment(extension)}`,
  ogPng: (templateId: string, hash: string): string =>
    `og/${sanitizeStorageSegment(templateId)}-${sanitizeStorageSegment(hash)}.png`,
  backup: (snapshotId: string): string =>
    `backups/${sanitizeStorageSegment(snapshotId)}.json`,
} as const;
