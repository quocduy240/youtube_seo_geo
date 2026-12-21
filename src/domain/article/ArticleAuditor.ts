import type { Article, ArticleSection } from './article.types';

export type FixBy = 'code' | 'ai' | 'human';

export interface AuditIssue {
  code: string;
  fix: FixBy;
  blocking: boolean;
  sectionId?: string;
  message: string;
}

export interface AuditReport {
  score: number;
  publishable: boolean;
  issues: AuditIssue[];
}

/** Internal editorial thresholds, not search engine guarantees. */
export const LIMITS = {
  titleMin: 30,
  titleMax: 65,
  metaMin: 70,
  metaMax: 160,
  answerMaxWords: 60,
  sectionMinWords: 120,
} as const;

export const AUDIT_ISSUE_MESSAGES: Record<string, string> = {
  title_length: `Độ dài tiêu đề nên nằm trong khoảng ${LIMITS.titleMin}–${LIMITS.titleMax} ký tự.`,
  meta_length: `Mô tả meta nên nằm trong khoảng ${LIMITS.metaMin}–${LIMITS.metaMax} ký tự.`,
  keyword_not_in_title: 'Từ khóa chính chưa xuất hiện trong tiêu đề bài viết.',
  keyword_not_in_intro: 'Từ khóa chính chưa xuất hiện trong câu trả lời mở đầu (mục đầu tiên).',
  no_sections: 'Bài viết chưa có mục nội dung nào.',
  faq_missing: 'Thiếu phần Câu hỏi thường gặp (FAQ).',
  no_sources: 'Bài viết chưa có trích dẫn bằng chứng từ lời thoại video.',
  no_visual: 'Bài viết chưa có sơ đồ SVG hoặc hình ảnh minh họa nào.',
  section_without_evidence: 'Mục này chưa gắn trích dẫn bằng chứng hợp lệ.',
  claim_unverified: 'Trích dẫn của mục này chưa khớp với lời thoại gốc trong D1 (hoặc có cờ rủi ro cao).',
  number_without_evidence: 'Mục này chứa con số không xuất hiện trong lời thoại nguồn.',
  ai_text_unreviewed: 'Nội dung do AI hoặc tệp nạp ngoài tạo ra chưa được biên tập viên duyệt.',
  answer_not_direct: `Câu trả lời trực tiếp trống hoặc dài quá ${LIMITS.answerMaxWords} từ.`,
  section_thin: `Nội dung mục còn mỏng (dưới ${LIMITS.sectionMinWords} từ), nên viết sâu thêm dựa trên lời thoại.`,
  image_alt_missing: 'Có hình ảnh trong mục này chưa điền văn bản mô tả (alt).',
};

export const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export const numbersIn = (text: string): string[] => text.match(/\d+(?:[.,]\d+)*%?/g) ?? [];

export const sectionText = (section: ArticleSection): string =>
  [section.answer, ...section.paragraphs, ...section.steps].join(' ');

export function auditArticle(article: Article): AuditReport {
  const issues: AuditIssue[] = [];
  const add = (code: string, fix: FixBy, blocking = false, sectionId?: string): void => {
    issues.push({
      code,
      fix,
      blocking,
      message: AUDIT_ISSUE_MESSAGES[code] ?? code,
      ...(sectionId ? { sectionId } : {}),
    });
  };

  const claims = new Map(article.claims.map((claim) => [claim.id, claim]));
  const keyword = article.primaryKeyword.trim().normalize('NFC').toLocaleLowerCase('vi');
  const hasKeyword = (text: string): boolean =>
    keyword.length > 0 && text.normalize('NFC').toLocaleLowerCase('vi').includes(keyword);

  if (article.title.length < LIMITS.titleMin || article.title.length > LIMITS.titleMax) {
    add('title_length', 'human');
  }
  if (
    article.metaDescription.length < LIMITS.metaMin ||
    article.metaDescription.length > LIMITS.metaMax
  ) {
    add('meta_length', 'code');
  }
  if (!hasKeyword(article.title)) {
    add('keyword_not_in_title', 'human');
  }
  if (!article.sections[0] || !hasKeyword(article.sections[0].answer)) {
    add('keyword_not_in_intro', 'human');
  }
  if (article.sections.length === 0) {
    add('no_sections', 'human', true);
  }
  if (article.faq.length === 0) {
    add('faq_missing', 'code');
  }
  if (article.claims.length === 0) {
    add('no_sources', 'human', true);
  }
  if (article.sections.every((section) => section.charts.length + section.images.length === 0)) {
    add('no_visual', 'code');
  }

  for (const section of article.sections) {
    const cited = section.claimIds.map((id) => claims.get(id));
    if (cited.length === 0 || cited.some((claim) => !claim)) {
      add('section_without_evidence', 'human', true, section.id);
    }
    if (cited.some((claim) => claim && !claim.verified)) {
      add('claim_unverified', 'human', true, section.id);
    }

    const evidenceNumbers = new Set(
      cited.flatMap((claim) => (claim ? numbersIn(`${claim.quote} ${claim.context}`) : [])),
    );
    const barChartValues = section.charts
      .filter((chart) => chart.kind === 'bar')
      .flatMap((chart) => chart.items.map((item) => String(item.value)));
    if (
      [...numbersIn(sectionText(section)), ...barChartValues].some(
        (num) => !evidenceNumbers.has(num),
      )
    ) {
      add('number_without_evidence', 'human', true, section.id);
    }
    if (section.needsReview) {
      add('ai_text_unreviewed', 'human', true, section.id);
    }
    if (!section.answer.trim() || countWords(section.answer) > LIMITS.answerMaxWords) {
      add('answer_not_direct', 'ai', false, section.id);
    }
    if (countWords(sectionText(section)) < LIMITS.sectionMinWords) {
      add('section_thin', 'ai', false, section.id);
    }
    if (section.images.some((img) => !img.alt.trim())) {
      add('image_alt_missing', 'code', false, section.id);
    }
  }

  const penalty = issues.reduce((sum, issue) => sum + (issue.blocking ? 15 : 5), 0);
  return {
    score: Math.max(0, 100 - penalty),
    publishable: !issues.some((issue) => issue.blocking),
    issues,
  };
}
