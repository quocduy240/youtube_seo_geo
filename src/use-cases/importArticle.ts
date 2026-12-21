import { auditArticle, type AuditReport } from '../domain/article/ArticleAuditor';
import { InvalidArticlePackageError } from '../domain/article/article.errors';
import type { Article } from '../domain/article/article.types';
import { autoFix } from '../domain/article/autoFix';
import type { VerifiableSegment } from '../domain/services/EvidenceVerifier';
import { verifyClaim } from './buildArticle';
import type { ArticleRepository } from './upgradeArticle';

export interface SegmentSource {
  segmentsOf(videoId: string): Promise<VerifiableSegment[]>;
}

/** Never trusts imported packages: every claim is re-verified against D1 transcript segments. */
export class ImportArticle {
  constructor(
    private readonly repo: ArticleRepository,
    private readonly transcripts: SegmentSource,
  ) {}

  async execute(
    incoming: Article,
  ): Promise<{ slug: string; revision: number; audit: AuditReport }> {
    const videoIds = [...new Set(incoming.claims.map((claim) => claim.videoId))];
    if (videoIds.length !== 1) {
      throw new InvalidArticlePackageError('mỗi bài viết phải dẫn nguồn từ đúng một video');
    }

    const segments = await this.transcripts.segmentsOf(videoIds[0]);
    const sections = incoming.sections.map((section) => ({
      ...section,
      needsReview: section.paragraphs.length > 0,
    }));

    const article = autoFix({
      ...incoming,
      sections,
      claims: incoming.claims.map((claim) => ({
        ...claim,
        ...verifyClaim(claim.quote, segments),
      })),
    });

    const revision = await this.repo.append(article, videoIds[0], 'import');
    return {
      slug: article.slug,
      revision,
      audit: auditArticle(article),
    };
  }
}
