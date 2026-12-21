import { normalizeVietnameseSearchText, tokenizeNormalizedWords } from './vietnameseSearch';

export interface VerifiableSegment {
  id: string;
  seq: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface EvidenceVerificationInput {
  quote: string;
  citedSegments: VerifiableSegment[];
  minWordCount?: number;
}

export interface EvidenceVerificationResult {
  verified: boolean;
  reason?: 'EMPTY_QUOTE' | 'QUOTE_TOO_SHORT' | 'NO_SEGMENTS' | 'QUOTE_NOT_FOUND_IN_SEGMENTS';
  startMs: number;
  endMs: number;
  matchedSegmentIds: string[];
  riskFlag: 'normal' | 'high';
  precedingNegationWord?: string;
}

const DEFAULT_MIN_QUOTE_WORDS = 6;

const NEGATION_TOKENS = new Set<string>([
  'khong',
  'chua',
  'dung',
  'chang',
  'tranh',
  'cam',
  'never',
  'not',
  'dont',
  'avoid',
]);

/**
 * Pure deterministic Evidence Verifier (Domain Layer — Zero-LLM).
 *
 * Enforces the Evidence Gate invariant:
 * 1. Every factual quote must contain at least `minWordCount` (default 6) normalized words.
 * 2. The normalized quote must match verbatim (substring on normalized words) across the
 *    ordered concatenation of its cited transcript segments.
 * 3. `startMs` and `endMs` are derived strictly from the exact matched segment span — never
 *    trusted from AI guesses.
 * 4. If a Vietnamese/English negation token (`không`, `chưa`, `đừng`, `chẳng`, `tránh`, `cấm`)
 *    appears immediately before the quote boundary (within 2 words), flags `riskFlag: 'high'`
 *    to prevent dangerous out-of-context quote inversion ("không nên uống..." -> "nên uống...").
 */
export function verifyEvidenceQuote(
  input: EvidenceVerificationInput,
): EvidenceVerificationResult {
  const minWords = Math.max(1, input.minWordCount ?? DEFAULT_MIN_QUOTE_WORDS);
  const quoteNorm = normalizeVietnameseSearchText(input.quote);
  if (!quoteNorm) {
    return {
      verified: false,
      reason: 'EMPTY_QUOTE',
      startMs: 0,
      endMs: 0,
      matchedSegmentIds: [],
      riskFlag: 'normal',
    };
  }

  const quoteWords = tokenizeNormalizedWords(quoteNorm);
  if (quoteWords.length < minWords) {
    return {
      verified: false,
      reason: 'QUOTE_TOO_SHORT',
      startMs: 0,
      endMs: 0,
      matchedSegmentIds: [],
      riskFlag: 'normal',
    };
  }

  const ordered = [...input.citedSegments].sort((a, b) => a.seq - b.seq);
  if (ordered.length === 0) {
    return {
      verified: false,
      reason: 'NO_SEGMENTS',
      startMs: 0,
      endMs: 0,
      matchedSegmentIds: [],
      riskFlag: 'normal',
    };
  }

  const wordTokens: Array<{ word: string; segIndex: number }> = [];
  for (let segIdx = 0; segIdx < ordered.length; segIdx += 1) {
    const words = tokenizeNormalizedWords(ordered[segIdx].text);
    for (const word of words) {
      wordTokens.push({ word, segIndex: segIdx });
    }
  }

  let matchStartWordIdx = -1;
  for (let i = 0; i <= wordTokens.length - quoteWords.length; i += 1) {
    let matched = true;
    for (let j = 0; j < quoteWords.length; j += 1) {
      if (wordTokens[i + j].word !== quoteWords[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      matchStartWordIdx = i;
      break;
    }
  }

  if (matchStartWordIdx === -1) {
    return {
      verified: false,
      reason: 'QUOTE_NOT_FOUND_IN_SEGMENTS',
      startMs: 0,
      endMs: 0,
      matchedSegmentIds: [],
      riskFlag: 'normal',
    };
  }

  const matchEndWordIdx = matchStartWordIdx + quoteWords.length - 1;
  const firstSegIdx = wordTokens[matchStartWordIdx].segIndex;
  const lastSegIdx = wordTokens[matchEndWordIdx].segIndex;

  const matchedSegmentIds: string[] = [];
  for (let idx = firstSegIdx; idx <= lastSegIdx; idx += 1) {
    matchedSegmentIds.push(ordered[idx].id);
  }

  const startMs = ordered[firstSegIdx].startMs;
  const endMs = Math.max(startMs, ordered[lastSegIdx].endMs);

  let precedingNegationWord: string | undefined;
  const lookbackStart = Math.max(0, matchStartWordIdx - 2);
  for (let idx = matchStartWordIdx - 1; idx >= lookbackStart; idx -= 1) {
    const candidate = wordTokens[idx].word;
    if (NEGATION_TOKENS.has(candidate)) {
      precedingNegationWord = candidate;
      break;
    }
  }

  return {
    verified: true,
    startMs,
    endMs,
    matchedSegmentIds,
    riskFlag: precedingNegationWord ? 'high' : 'normal',
    ...(precedingNegationWord ? { precedingNegationWord } : {}),
  };
}
