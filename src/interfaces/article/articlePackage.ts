import { z } from 'zod';
import { InvalidArticlePackageError } from '../../domain/article/article.errors';
import type { Article } from '../../domain/article/article.types';

const MAX_BYTES = 1_000_000;
const shortText = z.string().max(600);
const longText = z.string().max(8000);

export const safeArticleImageSrcSchema = z
  .string()
  .max(600)
  .refine(
    (value) => value.startsWith('https://') || value.startsWith('/api/files/uploads/'),
    'Đường dẫn ảnh phải bắt đầu bằng https:// hoặc /api/files/uploads/',
  );

export const articleImageSchema = z.object({
  src: safeArticleImageSrcSchema,
  alt: shortText,
  credit: shortText,
});

const articleSchema = z.object({
  schema: z.literal('article/1'),
  slug: z.string().regex(/^[a-z0-9-]{1,120}$/),
  language: z.string().max(10),
  title: shortText,
  metaDescription: shortText,
  primaryKeyword: shortText,
  author: shortText,
  updatedAt: z.string().max(40),
  disclaimer: longText,
  claims: z
    .array(
      z.object({
        id: shortText,
        videoId: z.string().regex(/^[\w-]{6,20}$/),
        quote: longText,
        startSec: z.number().int().min(0),
        verified: z.boolean(),
        context: longText,
      }),
    )
    .max(100),
  faq: z.array(z.object({ question: shortText, answer: longText })).max(20),
  sections: z
    .array(
      z.object({
        id: z.string().regex(/^[\w-]{1,40}$/),
        heading: shortText,
        answer: longText,
        paragraphs: z.array(longText).max(30),
        steps: z.array(shortText).max(30),
        claimIds: z.array(shortText).max(30),
        charts: z
          .array(
            z.object({
              kind: z.enum(['bar', 'flow', 'timeline']),
              title: shortText,
              claimIds: z.array(shortText).max(100),
              items: z.array(z.object({ label: shortText, value: z.number() })).max(30),
            }),
          )
          .max(5),
        images: z.array(articleImageSchema).max(10),
        needsReview: z.boolean().optional(),
      }),
    )
    .max(40),
});

export const articleEditPayloadSchema = z.object({
  seenRevision: z.number().int().min(1),
  title: shortText.min(1),
  primaryKeyword: shortText,
  metaDescription: shortText,
  author: shortText,
  disclaimer: longText,
  sections: z
    .array(
      z.object({
        id: z.string().regex(/^[\w-]{1,40}$/),
        heading: shortText.min(1),
        answer: longText,
        paragraphs: z.array(longText).max(30),
        steps: z.array(shortText).max(30),
        images: z.array(articleImageSchema).max(10),
      }),
    )
    .max(40),
});

/** Parses either an exported HTML file (with embedded JSON) or a raw JSON package from AI Studio. */
export function parseArticlePackage(raw: string): Article {
  if (raw.length > MAX_BYTES) {
    throw new InvalidArticlePackageError('tệp vượt quá giới hạn 1 MB');
  }

  const embeddedMatch = raw.match(
    /<script type="application\/json" id="article-package">([\s\S]*?)<\/script>/,
  );
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(embeddedMatch ? embeddedMatch[1] : raw);
  } catch {
    throw new InvalidArticlePackageError('không đọc được cấu trúc JSON');
  }

  const result = articleSchema.safeParse(parsedJson);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new InvalidArticlePackageError(`${issue.path.join('.')}: ${issue.message}`);
  }

  return result.data;
}
