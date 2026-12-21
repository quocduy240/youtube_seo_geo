import { auditArticle, type AuditReport } from '../domain/article/ArticleAuditor';
import { ArticleNotFoundError, StaleRevisionError } from '../domain/article/article.errors';
import type { Article, ArticleImage } from '../domain/article/article.types';
import { autoFix } from '../domain/article/autoFix';
import { verifyClaim } from './buildArticle';
import type { SegmentSource } from './importArticle';
import type { ArticleRepository } from './upgradeArticle';

export interface ArticleSectionEditInput {
  id: string;
  heading: string;
  answer: string;
  paragraphs: string[];
  steps: string[];
  images: ArticleImage[];
}

export interface ArticleEditInput {
  seenRevision: number;
  title: string;
  primaryKeyword: string;
  metaDescription: string;
  author: string;
  disclaimer: string;
  sections: ArticleSectionEditInput[];
}

/**
 * Inline human editor use-case: updates editable fields and R2 section images while
 * keeping original evidence claims intact, re-verifying against D1 segments, and
 * enforcing optimistic revision locking.
 */
export class SaveEditedArticle {
  constructor(
    private readonly repo: ArticleRepository,
    private readonly transcripts: SegmentSource,
    private readonly now: () => string,
  ) {}

  async execute(
    slug: string,
    input: ArticleEditInput,
  ): Promise<{ article: Article; revision: number; audit: AuditReport }> {
    const stored = await this.repo.latest(slug);
    if (!stored) {
      throw new ArticleNotFoundError(slug);
    }
    if (!Number.isInteger(input.seenRevision) || stored.revision !== input.seenRevision) {
      throw new StaleRevisionError(stored.revision);
    }

    const patchById = new Map(input.sections.map((sec) => [sec.id, sec]));
    const segments = await this.transcripts.segmentsOf(stored.videoId);
    const reVerifiedClaims = stored.article.claims.map((claim) => ({
      ...claim,
      ...verifyClaim(claim.quote, segments),
    }));

    const nextSections = stored.article.sections.map((section) => {
      const edited = patchById.get(section.id);
      if (!edited) return section;

      const cleanedSteps = edited.steps.map((s) => s.trim()).filter(Boolean);
      const nextCharts = section.charts.map((chart) => {
        if (chart.kind !== 'flow') return chart;
        return {
          ...chart,
          title: `Các bước: ${edited.heading.trim() || section.heading}`,
          items: cleanedSteps.map((label, idx) => ({ label, value: idx + 1 })),
        };
      });

      return {
        ...section,
        heading: edited.heading.trim() || section.heading,
        answer: edited.answer.trim(),
        paragraphs: edited.paragraphs.map((p) => p.trim()).filter(Boolean),
        steps: cleanedSteps,
        images: edited.images.map((img) => ({
          src: img.src.trim(),
          alt: img.alt.trim(),
          credit: img.credit.trim(),
        })),
        charts: nextCharts.filter((chart) => chart.kind !== 'flow' || chart.items.length >= 2),
        needsReview: false,
      };
    });

    const updatedArticle = autoFix({
      ...stored.article,
      title: input.title.trim() || stored.article.title,
      primaryKeyword: input.primaryKeyword.trim(),
      metaDescription: input.metaDescription.trim(),
      author: input.author.trim() || stored.article.author,
      disclaimer: input.disclaimer.trim(),
      updatedAt: this.now(),
      claims: reVerifiedClaims,
      sections: nextSections,
      faq: nextSections.slice(0, 5).map((section) => ({
        question: section.heading,
        answer: section.answer,
      })),
    });

    const revision = await this.repo.append(updatedArticle, stored.videoId, 'edit');
    return {
      article: updatedArticle,
      revision,
      audit: auditArticle(updatedArticle),
    };
  }
}
