import { NoApprovedKnowledgeError } from '../domain/article/article.errors';
import type { Article, ArticleClaim } from '../domain/article/article.types';
import { autoFix, clampWords } from '../domain/article/autoFix';
import {
  verifyEvidenceQuote,
  type VerifiableSegment,
} from '../domain/services/EvidenceVerifier';

export interface SourceAtom {
  id: string;
  title: string;
  blufAnswer: string;
  actionableSteps: string[];
  evidenceQuote: string;
  status: string;
  speaker: string;
}

export interface SourceVideo {
  id: string;
  slug: string;
  title: string;
}

const CONTEXT_SEGMENTS = 4;

export function verifyClaim(
  quote: string,
  segments: VerifiableSegment[],
): Pick<ArticleClaim, 'verified' | 'startSec' | 'context'> {
  const result = verifyEvidenceQuote({ quote, citedSegments: segments });
  if (!result.verified || result.riskFlag === 'high') {
    return {
      verified: false,
      startSec: Math.floor(result.startMs / 1000),
      context: '',
    };
  }
  const firstIndex = segments.findIndex((segment) => segment.id === result.matchedSegmentIds[0]);
  const lastIndex = firstIndex + result.matchedSegmentIds.length;
  const context = segments
    .slice(Math.max(0, firstIndex - CONTEXT_SEGMENTS), lastIndex + CONTEXT_SEGMENTS)
    .map((segment) => segment.text)
    .join(' ');

  return {
    verified: true,
    startSec: Math.floor(result.startMs / 1000),
    context,
  };
}

/** Deterministic 0-token article assembly from approved knowledge atoms and verified segments. */
export function buildArticle(input: {
  video: SourceVideo;
  atoms: SourceAtom[];
  segments: VerifiableSegment[];
  primaryKeyword: string;
  disclaimer: string;
  now: string;
}): Article {
  const approvedAtoms = input.atoms.filter((atom) => atom.status === 'approved');
  if (approvedAtoms.length === 0) {
    throw new NoApprovedKnowledgeError();
  }

  const verifiedList = approvedAtoms.map((atom) => ({
    atom,
    check: verifyClaim(atom.evidenceQuote, input.segments),
  }));
  verifiedList.sort((a, b) => a.check.startSec - b.check.startSec);

  const claims: ArticleClaim[] = verifiedList.map(({ atom, check }, index) => ({
    id: `C${index + 1}`,
    videoId: input.video.id,
    quote: atom.evidenceQuote,
    ...check,
  }));

  return autoFix({
    schema: 'article/1',
    slug: input.video.slug,
    language: 'vi',
    title: clampWords(input.video.title, 65),
    metaDescription: '',
    primaryKeyword: input.primaryKeyword,
    author: verifiedList[0].atom.speaker,
    updatedAt: input.now,
    claims,
    faq: [],
    disclaimer: input.disclaimer,
    sections: verifiedList.map(({ atom }, index) => ({
      id: `s${index + 1}`,
      heading: atom.title,
      answer: atom.blufAnswer,
      paragraphs: [],
      steps: atom.actionableSteps,
      claimIds: [`C${index + 1}`],
      images: [],
      charts:
        index === 0 && claims.length > 1
          ? [
              {
                kind: 'timeline' as const,
                title: 'Các ý chính theo mốc thời gian trong video',
                claimIds: claims.map((claim) => claim.id),
                items: verifiedList
                  .map((entry, idx) => ({
                    label: entry.atom.title,
                    value: claims[idx].startSec,
                  }))
                  .sort((a, b) => a.value - b.value),
              },
            ]
          : [],
    })),
  });
}
