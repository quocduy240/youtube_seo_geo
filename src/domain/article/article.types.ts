export type ArticleOrigin = 'build' | 'import' | 'upgrade' | 'edit' | 'approve';

export interface ArticleClaim {
  id: string;
  videoId: string;
  quote: string;
  startSec: number;
  verified: boolean;
  /** Surrounding transcript sentences: the sole source material for expanding sections. */
  context: string;
}

export interface ArticleImage {
  src: string;
  alt: string;
  credit: string;
}

export interface ChartSpec {
  kind: 'bar' | 'flow' | 'timeline';
  title: string;
  items: Array<{ label: string; value: number }>;
  claimIds: string[];
}

export interface ArticleSection {
  id: string;
  heading: string;
  answer: string;
  paragraphs: string[];
  steps: string[];
  claimIds: string[];
  charts: ChartSpec[];
  images: ArticleImage[];
  /** True when AI or an external imported package added/edited prose pending human approval. */
  needsReview?: boolean;
}

export interface ArticleFaqItem {
  question: string;
  answer: string;
}

export interface Article {
  schema: 'article/1';
  slug: string;
  language: string;
  title: string;
  metaDescription: string;
  primaryKeyword: string;
  author: string;
  updatedAt: string;
  sections: ArticleSection[];
  claims: ArticleClaim[];
  faq: ArticleFaqItem[];
  disclaimer: string;
}
