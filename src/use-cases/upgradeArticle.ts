import { auditArticle, numbersIn, type AuditReport } from '../domain/article/ArticleAuditor';
import { ArticleNotFoundError } from '../domain/article/article.errors';
import type {
  Article,
  ArticleClaim,
  ArticleOrigin,
  ArticleSection,
} from '../domain/article/article.types';
import { autoFix } from '../domain/article/autoFix';
import { planWithinBudget, type AiTask } from '../domain/article/tokenBudget';

export interface StoredArticle {
  article: Article;
  revision: number;
  videoId: string;
}

export interface ArticleRepository {
  latest(slug: string): Promise<StoredArticle | null>;
  list(limit: number): Promise<StoredArticle[]>;
  append(article: Article, videoId: string, origin: ArticleOrigin): Promise<number>;
}

export interface SectionRequest {
  heading: string;
  answer: string;
  claims: Array<Pick<ArticleClaim, 'id' | 'quote' | 'context'>>;
}

export interface SectionWriter {
  readonly promptVersion: string;
  write(
    request: SectionRequest,
    maxOutputTokens: number,
  ): Promise<{ paragraphs: string[]; tokensUsed: number }>;
}

export interface AiCache {
  get(key: string): Promise<string[] | null>;
  put(key: string, value: string[]): Promise<void>;
}

export interface TokenLedger {
  remaining(): Promise<number>;
  spend(tokens: number): Promise<void>;
}

export interface Hasher {
  hash(text: string): Promise<string>;
}

export interface UpgradeResult {
  dryRun: boolean;
  revision: number;
  estimatedTokens: number;
  usedTokens: number;
  planned: string[];
  deferred: string[];
  rejected: string[];
  audit: AuditReport;
}

const MAX_OUTPUT_TOKENS = 900;

export class UpgradeArticle {
  constructor(
    private readonly deps: {
      repo: ArticleRepository;
      writer: SectionWriter;
      cache: AiCache;
      ledger: TokenLedger;
      hasher: Hasher;
      now: () => string;
    },
  ) {}

  async execute(slug: string, options: { dryRun?: boolean } = {}): Promise<UpgradeResult> {
    const stored = await this.deps.repo.latest(slug);
    if (!stored) {
      throw new ArticleNotFoundError(slug);
    }

    const fixed = autoFix(stored.article);
    const tasks = await this.tasksFor(fixed);
    const fresh: AiTask<ArticleSection>[] = [];
    const written = new Map<string, string[]>();

    for (const task of tasks) {
      const hit = await this.deps.cache.get(task.key);
      if (hit) {
        written.set(task.payload.id, hit);
      } else {
        fresh.push(task);
      }
    }

    const plan = planWithinBudget(fresh, await this.deps.ledger.remaining());
    const base = {
      dryRun: options.dryRun === true,
      estimatedTokens: plan.estimated,
      planned: plan.run.map((task) => task.payload.id),
      deferred: plan.deferred.map((task) => task.payload.id),
    };

    if (options.dryRun) {
      return {
        ...base,
        revision: stored.revision,
        usedTokens: 0,
        rejected: [],
        audit: auditArticle(fixed),
      };
    }

    let usedTokens = 0;
    const rejected: string[] = [];

    for (const task of plan.run) {
      try {
        const output = await this.deps.writer.write(
          this.requestFor(fixed, task.payload),
          task.maxOutputTokens,
        );
        usedTokens += output.tokensUsed;
        await this.deps.ledger.spend(output.tokensUsed);

        if (this.isGrounded(fixed, task.payload, output.paragraphs)) {
          written.set(task.payload.id, output.paragraphs);
          await this.deps.cache.put(task.key, output.paragraphs);
        } else {
          await this.deps.cache.put(task.key, []);
          rejected.push(task.payload.id);
        }
      } catch {
        rejected.push(task.payload.id);
      }
    }

    const next: Article = {
      ...fixed,
      sections: fixed.sections.map((section) => {
        const paragraphs = written.get(section.id);
        return paragraphs && paragraphs.length > 0
          ? { ...section, paragraphs, needsReview: true }
          : section;
      }),
    };

    const changed = JSON.stringify(next) !== JSON.stringify(stored.article);
    const revision = changed
      ? await this.deps.repo.append(
          { ...next, updatedAt: this.deps.now() },
          stored.videoId,
          'upgrade',
        )
      : stored.revision;

    return {
      ...base,
      revision,
      usedTokens,
      rejected,
      audit: auditArticle(next),
    };
  }

  private requestFor(article: Article, section: ArticleSection): SectionRequest {
    const claims = article.claims.filter(
      (claim) => section.claimIds.includes(claim.id) && claim.verified,
    );
    return {
      heading: section.heading,
      answer: section.answer,
      claims: claims.map(({ id, quote, context }) => ({ id, quote, context })),
    };
  }

  private async tasksFor(article: Article): Promise<AiTask<ArticleSection>[]> {
    const thinIds = new Set(
      auditArticle(article)
        .issues.filter((issue) => issue.code === 'section_thin')
        .map((issue) => issue.sectionId),
    );
    const tasks: AiTask<ArticleSection>[] = [];

    for (const section of article.sections) {
      const request = this.requestFor(article, section);
      if (!thinIds.has(section.id) || section.paragraphs.length > 0 || request.claims.length === 0) {
        continue;
      }
      const serialized = JSON.stringify(request);
      tasks.push({
        key: await this.deps.hasher.hash(`${this.deps.writer.promptVersion}:${serialized}`),
        inputChars: serialized.length + 600,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        payload: section,
      });
    }

    return tasks;
  }

  private isGrounded(article: Article, section: ArticleSection, paragraphs: string[]): boolean {
    const sourceText = article.claims
      .filter((claim) => section.claimIds.includes(claim.id))
      .map((claim) => `${claim.quote} ${claim.context}`)
      .join(' ');
    const allowedNumbers = new Set(numbersIn(sourceText));
    return (
      paragraphs.length > 0 &&
      paragraphs.every((paragraph) => numbersIn(paragraph).every((num) => allowedNumbers.has(num)))
    );
  }
}
