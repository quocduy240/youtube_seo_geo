import { normalizeVietnameseSearchText } from '../services/vietnameseSearch';

export type TranscriptSource = 'manual' | 'owner_caption' | 'gemini';
export type TranscriptFormat = 'srt' | 'vtt' | 'timedtext_xml' | 'plain';

export interface TranscriptSegmentDraft {
  seq: number;
  startMs: number;
  endMs: number;
  text: string;
  searchText: string;
}

export interface ParsedTranscriptResult {
  format: TranscriptFormat;
  segments: TranscriptSegmentDraft[];
  plainText: string;
}

const CUE_TIME_REGEX =
  /(\d{1,2}:)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s*-->\s*(\d{1,2}:)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/;

const PLAIN_LINE_TIME_REGEX =
  /^(?:\[)?(\d{1,2}:)?(\d{1,2}):(\d{2})(?:\])?\s*[-–—:|]?\s+(.+)$/;

function parseTimePartsToMs(
  hoursRaw: string | undefined,
  minutesRaw: string,
  secondsRaw: string,
  millisRaw: string | undefined,
): number {
  const hours = hoursRaw ? Number.parseInt(hoursRaw.replace(':', ''), 10) || 0 : 0;
  const minutes = Number.parseInt(minutesRaw, 10) || 0;
  const seconds = Number.parseInt(secondsRaw, 10) || 0;
  const millisStr = (millisRaw ?? '0').padEnd(3, '0').slice(0, 3);
  const millis = Number.parseInt(millisStr, 10) || 0;
  return ((hours * 3600 + minutes * 60 + seconds) * 1000) + millis;
}

function decodeHtmlXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function cleanCueText(raw: string): string {
  return decodeHtmlXmlEntities(raw)
    .normalize('NFC')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes a deterministic SHA-256 hex content hash for transcript idempotency.
 */
export async function computeTranscriptHash(rawContent: string): Promise<string> {
  const normalized = rawContent.normalize('NFC').replace(/\r\n/g, '\n').trim();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Parses SRT, WebVTT, YouTube TimedText XML, or timestamped/plain `.txt` transcripts
 * while preserving exact millisecond timestamps (`startMs`/`endMs`) and Vietnamese `đ -> d`
 * normalized `searchText`.
 */
export function parseTranscriptToSegments(
  rawContent: string,
  filenameHint = '',
): ParsedTranscriptResult {
  const normalized = rawContent
    .replace(/^\uFEFF/, '')
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) {
    return { format: 'plain', segments: [], plainText: '' };
  }

  if (/<text\s+[^>]*start=/i.test(normalized)) {
    return parseTimedTextSegments(normalized);
  }

  const isVtt = /^WEBVTT\b/i.test(normalized) || /\.vtt$/i.test(filenameHint);
  if (isVtt || CUE_TIME_REGEX.test(normalized)) {
    return parseSrtOrVttSegments(normalized, isVtt ? 'vtt' : 'srt');
  }

  return parsePlainTextSegments(normalized);
}

function parseSrtOrVttSegments(
  content: string,
  format: 'srt' | 'vtt',
): ParsedTranscriptResult {
  const body = content
    .replace(/^WEBVTT[^\n]*\n*/i, '')
    .replace(/^NOTE[\s\S]*?(?:\n\n|$)/gim, '');
  const blocks = body.split(/\n{2,}/);
  const segments: TranscriptSegmentDraft[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeIdx = lines.findIndex((line) => CUE_TIME_REGEX.test(line));
    if (timeIdx === -1) continue;

    const match = lines[timeIdx].match(CUE_TIME_REGEX);
    if (!match) continue;

    const startMs = parseTimePartsToMs(match[1], match[2], match[3], match[4]);
    const rawEndMs = parseTimePartsToMs(match[5], match[6], match[7], match[8]);
    const endMs = Math.max(startMs, rawEndMs);
    const text = cleanCueText(lines.slice(timeIdx + 1).join(' '));
    if (!text) continue;

    segments.push({
      seq: segments.length,
      startMs,
      endMs,
      text,
      searchText: normalizeVietnameseSearchText(text),
    });
  }

  return {
    format,
    segments,
    plainText: segments.map((seg) => seg.text).join('\n'),
  };
}

function parseTimedTextSegments(xml: string): ParsedTranscriptResult {
  const segments: TranscriptSegmentDraft[] = [];
  const regex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(xml)) !== null) {
    const attrs = match[1] ?? '';
    const startMatch = attrs.match(/\bstart="([^"]+)"/i);
    const durMatch = attrs.match(/\bdur="([^"]+)"/i);
    const startSec = Number.parseFloat(startMatch?.[1] ?? '0');
    const durSec = Number.parseFloat(durMatch?.[1] ?? '3');
    const startMs = Math.max(0, Math.round((Number.isFinite(startSec) ? startSec : 0) * 1000));
    const endMs = Math.max(
      startMs,
      startMs + Math.round((Number.isFinite(durSec) && durSec > 0 ? durSec : 3) * 1000),
    );
    const text = cleanCueText(match[2] ?? '');
    if (!text) continue;

    segments.push({
      seq: segments.length,
      startMs,
      endMs,
      text,
      searchText: normalizeVietnameseSearchText(text),
    });
  }

  return {
    format: 'timedtext_xml',
    segments,
    plainText: segments.map((seg) => seg.text).join('\n'),
  };
}

function parsePlainTextSegments(content: string): ParsedTranscriptResult {
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const segments: TranscriptSegmentDraft[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(PLAIN_LINE_TIME_REGEX);
    if (match) {
      const startMs = parseTimePartsToMs(match[1], match[2], match[3], undefined);
      const text = cleanCueText(match[4]);
      if (!text) continue;
      segments.push({
        seq: segments.length,
        startMs,
        endMs: startMs + 5000,
        text,
        searchText: normalizeVietnameseSearchText(text),
      });
    } else {
      const text = cleanCueText(line);
      if (!text) continue;
      const startMs = segments.length * 5000;
      segments.push({
        seq: segments.length,
        startMs,
        endMs: startMs + 5000,
        text,
        searchText: normalizeVietnameseSearchText(text),
      });
    }
  }

  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i + 1].startMs > segments[i].startMs) {
      segments[i].endMs = segments[i + 1].startMs;
    }
  }

  return {
    format: 'plain',
    segments,
    plainText: segments.map((seg) => seg.text).join('\n'),
  };
}
