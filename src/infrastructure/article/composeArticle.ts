import { resolveKvBinding } from '../../core/config';
import { ExternalServiceError } from '../../core/errors';
import type { Env } from '../../core/types';
import { UpgradeArticle, type ArticleRepository } from '../../use-cases/upgradeArticle';
import { D1TranscriptLedgerRepository } from '../transcript/D1TranscriptLedgerRepository';
import { GeminiSectionWriter, KvAiCache, KvTokenLedger, sha256Hasher } from './aiAdapters';
import { D1ArticleRepository } from './D1ArticleRepository';

const DEFAULT_LIGHT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_DAILY_TOKENS = 60_000;

export function composeArticleServices(env: Env): {
  repo: ArticleRepository;
  upgrade: UpgradeArticle;
  transcripts: {
    segmentsOf(
      videoId: string,
    ): ReturnType<D1TranscriptLedgerRepository['listActiveSegmentsByVideo']>;
  };
} {
  const kv = resolveKvBinding(env);
  if (!kv) {
    throw new ExternalServiceError('cloudflare', 'Thiếu binding KV cho Article Studio.');
  }

  const repo = new D1ArticleRepository(env.DB);
  const ledger = new D1TranscriptLedgerRepository(env.DB);

  return {
    repo,
    transcripts: {
      segmentsOf: (videoId) => ledger.listActiveSegmentsByVideo(videoId, 2000),
    },
    upgrade: new UpgradeArticle({
      repo,
      writer: new GeminiSectionWriter(
        env.GEMINI_API_KEY,
        env.ARTICLE_AI_MODEL?.trim() || DEFAULT_LIGHT_MODEL,
      ),
      cache: new KvAiCache(kv),
      ledger: new KvTokenLedger(kv, Number(env.ARTICLE_DAILY_TOKENS) || DEFAULT_DAILY_TOKENS),
      hasher: sha256Hasher,
      now: () => new Date().toISOString(),
    }),
  };
}

/** Optional nightly cron hook; disabled by default unless ARTICLE_NIGHTLY_UPGRADE === '1'. */
export async function runNightlyArticleUpgrades(env: Env, limit = 100): Promise<number> {
  if (env.ARTICLE_NIGHTLY_UPGRADE !== '1') {
    return 0;
  }
  const { repo, upgrade } = composeArticleServices(env);
  let upgraded = 0;
  for (const stored of await repo.list(limit)) {
    const result = await upgrade.execute(stored.article.slug);
    if (result.revision > stored.revision) {
      upgraded += 1;
    }
  }
  return upgraded;
}
