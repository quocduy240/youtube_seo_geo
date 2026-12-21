import { AppError } from '../../core/errors';

export class ArticleNotFoundError extends AppError {
  constructor(slug: string) {
    super(`Không tìm thấy bài viết: ${slug}`, 'ARTICLE_NOT_FOUND', 404);
  }
}

export class NoApprovedKnowledgeError extends AppError {
  constructor() {
    super(
      'Video chưa có nguyên tử tri thức (atom) nào được duyệt. Hãy duyệt trước khi tạo bài.',
      'NO_APPROVED_KNOWLEDGE',
      422,
    );
  }
}

export class InvalidArticlePackageError extends AppError {
  constructor(detail: string) {
    super(`Gói bài viết không hợp lệ: ${detail}`, 'INVALID_ARTICLE_PACKAGE', 422);
  }
}

export class StaleRevisionError extends AppError {
  constructor(latest: number) {
    super(
      `Bài viết đã có phiên bản mới (r${latest}). Vui lòng tải lại và xem trước khi duyệt.`,
      'STALE_REVISION',
      409,
    );
  }
}

export class ArticleNotPublishableError extends AppError {
  constructor(slug: string) {
    super(`Bài viết chưa đủ điều kiện xuất bản công khai: ${slug}`, 'ARTICLE_NOT_PUBLISHABLE', 404);
  }
}
