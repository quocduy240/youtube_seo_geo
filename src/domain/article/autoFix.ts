import { LIMITS } from './ArticleAuditor';
import type { Article, ArticleSection } from './article.types';

export const clampWords = (text: string, max: number): string => {
  const clean = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1))}…`;
};

/** Zero-token deterministic polish reusing only text already present in the article. */
export function autoFix(article: Article): Article {
  const sections: ArticleSection[] = article.sections.map((section) => ({
    ...section,
    heading: section.heading.normalize('NFC').trim(),
    answer: section.answer.normalize('NFC').trim(),
    paragraphs: section.paragraphs.map((p) => p.normalize('NFC').trim()).filter(Boolean),
    steps: section.steps.map((step) => step.normalize('NFC').trim()).filter(Boolean),
    images: section.images.map((image) => ({
      ...image,
      alt: image.alt.normalize('NFC').trim() || section.heading.normalize('NFC').trim(),
      credit: image.credit.normalize('NFC').trim(),
    })),
    charts:
      section.charts.length > 0 || section.steps.length < 2
        ? section.charts
        : [
            {
              kind: 'flow',
              title: `Các bước: ${section.heading.normalize('NFC').trim()}`,
              claimIds: section.claimIds,
              items: section.steps.map((label, index) => ({
                label: label.normalize('NFC').trim(),
                value: index + 1,
              })),
            },
          ],
  }));

  const metaSource = sections.map((section) => section.answer).join(' ');
  const metaOk =
    article.metaDescription.length >= LIMITS.metaMin &&
    article.metaDescription.length <= LIMITS.metaMax;

  return {
    ...article,
    title: article.title.normalize('NFC').trim(),
    primaryKeyword: article.primaryKeyword.normalize('NFC').trim(),
    author: article.author.normalize('NFC').trim(),
    disclaimer: article.disclaimer.normalize('NFC').trim(),
    sections,
    metaDescription: metaOk
      ? article.metaDescription.normalize('NFC').trim()
      : clampWords(metaSource, LIMITS.metaMax),
    faq:
      article.faq.length > 0
        ? article.faq
        : sections.slice(0, 5).map((section) => ({
            question: section.heading,
            answer: section.answer,
          })),
  };
}
