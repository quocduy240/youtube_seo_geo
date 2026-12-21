import { auditArticle, type AuditReport } from '../domain/article/ArticleAuditor';
import { ArticleNotFoundError, StaleRevisionError } from '../domain/article/article.errors';
import type { ArticleRepository } from './upgradeArticle';

/** Human editor confirms they reviewed the exact revision being approved. */
export class ApproveArticle {
  constructor(private readonly repo: ArticleRepository) {}

  async execute(
    slug: string,
    seenRevision: number,
  ): Promise<{ revision: number; audit: AuditReport }> {
    const stored = await this.repo.latest(slug);
    if (!stored) {
      throw new ArticleNotFoundError(slug);
    }
    if (!Number.isInteger(seenRevision) || stored.revision !== seenRevision) {
      throw new StaleRevisionError(stored.revision);
    }

    const article = {
      ...stored.article,
      sections: stored.article.sections.map((section) => ({
        ...section,
        needsReview: false,
      })),
    };

    const revision = await this.repo.append(article, stored.videoId, 'approve');
    return {
      revision,
      audit: auditArticle(article),
    };
  }
}
