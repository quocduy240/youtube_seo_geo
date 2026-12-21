import type { D1Database } from '@cloudflare/workers-types';
import type { Article, ArticleOrigin } from '../../domain/article/article.types';
import type { ArticleRepository, StoredArticle } from '../../use-cases/upgradeArticle';

interface ArticleRevisionRow {
  payload_json: string;
  revision: number;
  video_id: string;
}

const toStoredArticle = (row: ArticleRevisionRow): StoredArticle => ({
  article: JSON.parse(row.payload_json) as Article,
  revision: Number(row.revision),
  videoId: row.video_id,
});

export class D1ArticleRepository implements ArticleRepository {
  constructor(private readonly db: D1Database) {}

  async latest(slug: string): Promise<StoredArticle | null> {
    const row = await this.db
      .prepare(
        'SELECT payload_json, revision, video_id FROM article_revisions WHERE slug = ? ORDER BY revision DESC LIMIT 1',
      )
      .bind(slug)
      .first<ArticleRevisionRow>();
    return row ? toStoredArticle(row) : null;
  }

  async list(limit: number): Promise<StoredArticle[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const { results } = await this.db
      .prepare(
        'SELECT a.payload_json, a.revision, a.video_id FROM article_revisions a JOIN (SELECT slug, MAX(revision) AS revision FROM article_revisions GROUP BY slug) m ON m.slug = a.slug AND m.revision = a.revision ORDER BY a.created_at DESC LIMIT ?',
      )
      .bind(safeLimit)
      .all<ArticleRevisionRow>();
    return (results ?? []).map(toStoredArticle);
  }

  async append(article: Article, videoId: string, origin: ArticleOrigin): Promise<number> {
    const row = await this.db
      .prepare(
        'INSERT INTO article_revisions (slug, revision, video_id, origin, payload_json) SELECT ?, COALESCE(MAX(revision), 0) + 1, ?, ?, ? FROM article_revisions WHERE slug = ? RETURNING revision',
      )
      .bind(article.slug, videoId, origin, JSON.stringify(article), article.slug)
      .first<{ revision: number }>();
    return Number(row?.revision ?? 1);
  }
}
