/**
 * Pure Vietnamese search & comparison normalization helpers (Domain layer).
 * Solves SQLite FTS5 `unicode61 remove_diacritics 2` blind spot for `đ`/`Đ` (U+0111/U+0110)
 * and provides canonical word tokenization for evidence verification and search indexing.
 */

/**
 * Replaces Vietnamese `đ`/`Đ` with ASCII `d`/`D` while preserving Unicode NFC.
 * Used for FTS5 query terms where SQLite handles other combining diacritics.
 */
export function replaceVietnameseD(input: string): string {
  return input.normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/**
 * Full lowercase accent-insensitive & punctuation-stripped normalization for Vietnamese text.
 * Maps both `đ` and `Đ` -> `d`, strips all combining diacritics, and collapses whitespace.
 */
export function normalizeVietnameseSearchText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits normalized Vietnamese text into clean word tokens.
 */
export function tokenizeNormalizedWords(input: string): string[] {
  const normalized = normalizeVietnameseSearchText(input);
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}
