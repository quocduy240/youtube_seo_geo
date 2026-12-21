import { STANDARD_HEALTH_DISCLAIMER } from '../../../core/config';

/**
 * Replacement rules that neutralize absolute medical claims for YMYL / E-E-A-T compliance.
 * Runs 100% deterministically (Zero-LLM) across every knowledge atom, brief, and export.
 */
const FORBIDDEN_CLAIM_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /\bchữa\s*khỏi\s*100%/gi,
    replacement: 'hỗ trợ cải thiện lối sống lành mạnh',
  },
  {
    pattern: /\bchữa\s*dứt\s*điểm\b/gi,
    replacement: 'hỗ trợ cân bằng và giảm triệu chứng',
  },
  {
    pattern: /\bđặc\s*trị\s*tận\s*gốc\b/gi,
    replacement: 'hỗ trợ chăm sóc sức khỏe chủ động',
  },
  {
    pattern: /\bđặc\s*trị\b/gi,
    replacement: 'hỗ trợ cải thiện',
  },
  {
    pattern: /\bchữa\s*khỏi\s*ung\s*thư\b/gi,
    replacement: 'hỗ trợ dinh dưỡng lành mạnh (không thay thế điều trị y khoa)',
  },
  {
    pattern: /\bchữa\s*khỏi\b/gi,
    replacement: 'hỗ trợ cải thiện',
  },
  {
    pattern: /\bthần\s*dược\b/gi,
    replacement: 'thực phẩm thực dưỡng hỗ trợ sức khỏe',
  },
  {
    pattern: /\bkhỏi\s*bệnh\s*hoàn\s*toàn\b/gi,
    replacement: 'hỗ trợ nâng cao thể trạng',
  },
  {
    pattern: /\bthay\s*thế\s*thuốc\s*chữa\s*bệnh\b/gi,
    replacement: 'kết hợp chế độ ăn uống lành mạnh bên cạnh phác đồ của bác sĩ',
  },
  {
    pattern: /\bcam\s*kết\s*khỏi\b/gi,
    replacement: 'hướng dẫn áp dụng tham khảo',
  },
  {
    pattern: /\b100%\s*hiệu\s*quả\b/gi,
    replacement: 'được nhiều người áp dụng tham khảo',
  },
  {
    pattern: /\bguaranteed\s+cure\b/gi,
    replacement: 'supportive lifestyle approach',
  },
  {
    pattern: /\bmiracle\s+cure\b/gi,
    replacement: 'traditional nutritional approach',
  },
];

/**
 * Checks whether a text string contains forbidden YMYL medical certainty claims.
 */
export function hasForbiddenYmylClaim(input: string): boolean {
  const normalized = input.trim();
  if (!normalized) {
    return false;
  }
  return FORBIDDEN_CLAIM_REPLACEMENTS.some((rule) => {
    rule.pattern.lastIndex = 0;
    return rule.pattern.test(normalized);
  });
}

/**
 * Deterministically neutralizes absolute medical promises into E-E-A-T compliant language.
 */
export function sanitizeYmylText(input: string): string {
  let result = input.replace(/\s+/g, ' ').trim();
  for (const rule of FORBIDDEN_CLAIM_REPLACEMENTS) {
    rule.pattern.lastIndex = 0;
    result = result.replace(rule.pattern, rule.replacement);
  }
  return result;
}

/**
 * Ensures every health/YMYL knowledge output includes the mandatory editorial disclaimer.
 */
export function appendHealthDisclaimer(
  content: string,
  disclaimer: string = STANDARD_HEALTH_DISCLAIMER,
): string {
  const trimmed = content.trim();
  const normalizedDisclaimer = disclaimer.trim();
  if (!trimmed) {
    return normalizedDisclaimer;
  }
  if (trimmed.includes('không thay thế chẩn đoán') || trimmed.includes(normalizedDisclaimer)) {
    return trimmed;
  }
  return `${trimmed}\n\n${normalizedDisclaimer}`;
}

/**
 * Converts Vietnamese text with diacritics into a clean SEO/Entity URL slug.
 */
export function slugifyVietnamese(input: string, maxLength = 72): string {
  const slug = input
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || 'entity';
}

/**
 * Normalizes repeated prefix labels (e.g. "Phòng Phòng 101" -> "Phòng 101") before rendering.
 */
export function stripDuplicatePrefix(label: string, prefix: string): string {
  const cleanPrefix = prefix.trim();
  const cleanLabel = label.trim();
  if (!cleanPrefix || !cleanLabel) {
    return cleanLabel;
  }
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const repeated = new RegExp(`^(?:${escaped}\\s*[:\\-]?\\s*)+`, 'i');
  return `${cleanPrefix} ${cleanLabel.replace(repeated, '').trim()}`.trim();
}
