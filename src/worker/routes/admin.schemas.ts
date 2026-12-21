import { z } from 'zod';
import {
  faqItemSchema,
  timelineItemSchema,
} from '../../modules/seo-geo/domain/seo-geo.schema';

export const ingestBodySchema = z.object({
  url: z.string().trim().url('Vui lòng nhập URL YouTube hợp lệ'),
  maxVideos: z.coerce.number().int().min(1).max(30).optional().default(10),
  enrichWithAi: z.boolean().optional().default(false),
});

export const manualVideoSchema = z.object({
  id: z.string().trim().min(3).max(40).optional(),
  title: z.string().trim().min(3, 'Tiêu đề tối thiểu 3 ký tự').max(200),
  seoTitle: z.string().trim().max(120).optional(),
  metaDescription: z.string().trim().max(240).optional(),
  speaker: z.string().trim().max(120).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  publishedAt: z.string().trim().max(40).nullable().optional(),
  durationIso: z.string().trim().max(32).nullable().optional(),
  youtubeUrl: z.string().trim().url('URL YouTube không hợp lệ'),
  thumbnailUrl: z.string().trim().max(500).nullable().optional(),
  tldrSummary: z.string().trim().max(500).nullable().optional(),
  entities: z.array(z.string().trim().min(1)).max(25).optional().default([]),
  timeline: z.array(timelineItemSchema).max(30).optional().default([]),
  keyTakeaways: z.array(z.string().trim().min(1)).max(15).optional().default([]),
  faq: z.array(faqItemSchema).max(10).optional().default([]),
  keywords: z.array(z.string().trim().min(1)).max(20).optional().default([]),
});

export const updateVideoSchema = manualVideoSchema.partial().extend({
  title: z.string().trim().min(3).max(200).optional(),
  youtubeUrl: z.string().trim().url().optional(),
});

export const exportBodySchema = z.object({
  format: z.enum([
    'json',
    'd1_sql',
    'kv_bulk',
    'geo_llms_txt',
    'ai_jsonl',
    'blog_md',
    'analytics_csv',
  ]),
  videoIds: z.array(z.string().trim().min(1)).max(200).optional(),
  channelId: z.string().trim().optional(),
  category: z.string().trim().optional(),
  fields: z.array(z.string().trim().min(1)).max(24).optional(),
  includeFullContent: z.boolean().optional(),
  archiveToR2: z.boolean().optional().default(false),
});
