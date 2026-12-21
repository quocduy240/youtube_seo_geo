import { STANDARD_HEALTH_DISCLAIMER } from '../../../core/config';

/**
 * Unicode-aware replacement rules that neutralize absolute medical claims for
 * YMYL / E-E-A-T compliance across Vietnamese diacritic text (e.g. "đặc trị", "chữa khỏi ung thư").
 * Runs 100% deterministically (Zero-LLM) across every knowledge atom, brief, and export.
 */
const FORBIDDEN_CLAIM_REPLACEMENTS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /(?<![\p{L}\p{N}])chữa\s*khỏi\s*100%/giu,
    replacement: 'hỗ trợ cải thiện lối sống lành mạnh',
  },
  {
    pattern: /(?<![\p{L}\p{N}])chữa\s*(?:khỏi|được|hết)\s*ung\s*thư(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ dinh dưỡng lành mạnh (không thay thế điều trị y khoa)',
  },
  {
    pattern: /(?<![\p{L}\p{N}])(?:hết|khỏi\s*hẳn|chữa\s*(?:được|hết))\s*(?:bệnh\s*)?(?:tiểu\s*đường|đái\s*tháo\s*đường|cao\s*huyết\s*áp|tim\s*mạch|suy\s*thận)(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ chăm sóc lối sống và theo dõi chỉ số sức khỏe',
  },
  {
    pattern: /(?<![\p{L}\p{N}])(?:đẩy\s*lùi|tiêu\s*diệt|làm\s*tan|xóa\s*sổ)\s*(?:khối\s*u|tế\s*bào\s*ung\s*thư|bệnh\s*ung\s*thư)(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ nâng cao thể trạng theo hướng dẫn chuyên môn',
  },
  {
    pattern: /(?<![\p{L}\p{N}])(?:ngưng|ngừng|bỏ|dừng)\s*(?:uống\s*|dùng\s*|hẳn\s*)?(?:thuốc(?:\s*tây|\s*điều\s*trị|\s*bác\s*sĩ)?|insulin|hóa\s*trị)(?![\p{L}\p{N}])/giu,
    replacement: 'trao đổi trực tiếp với bác sĩ điều trị trước khi thay đổi phác đồ',
  },
  {
    pattern: /(?<![\p{L}\p{N}])(?:chữa|trị)\s*dứt\s*điểm(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ cân bằng và giảm triệu chứng',
  },
  {
    pattern: /(?<![\p{L}\p{N}])đặc\s*trị\s*tận\s*gốc(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ chăm sóc sức khỏe chủ động',
  },
  {
    pattern: /(?<![\p{L}\p{N}])đặc\s*trị(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ cải thiện',
  },
  {
    pattern: /(?<![\p{L}\p{N}])chữa\s*khỏi(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ cải thiện',
  },
  {
    pattern: /(?<![\p{L}\p{N}])thần\s*dược(?![\p{L}\p{N}])/giu,
    replacement: 'thực phẩm thực dưỡng hỗ trợ sức khỏe',
  },
  {
    pattern: /(?<![\p{L}\p{N}])khỏi\s*bệnh\s*hoàn\s*toàn(?![\p{L}\p{N}])/giu,
    replacement: 'hỗ trợ nâng cao thể trạng',
  },
  {
    pattern: /(?<![\p{L}\p{N}])thay\s*thế\s*thuốc(?:\s*chữa\s*bệnh|\s*tây)?(?![\p{L}\p{N}])/giu,
    replacement: 'kết hợp chế độ ăn uống lành mạnh bên cạnh phác đồ của bác sĩ',
  },
  {
    pattern: /(?<![\p{L}\p{N}])không\s*cần\s*(?:uống\s*thuốc|bác\s*sĩ|đi\s*bệnh\s*viện)(?![\p{L}\p{N}])/giu,
    replacement: 'nên tham khảo ý kiến bác sĩ chuyên khoa',
  },
  {
    pattern: /(?<![\p{L}\p{N}])cam\s*kết\s*khỏi(?![\p{L}\p{N}])/giu,
    replacement: 'hướng dẫn áp dụng tham khảo',
  },
  {
    pattern: /(?<![\p{L}\p{N}])100%\s*hiệu\s*quả(?![\p{L}\p{N}])/giu,
    replacement: 'được nhiều người áp dụng tham khảo',
  },
  {
    pattern: /(?<![\p{L}\p{N}])guaranteed\s+cure(?![\p{L}\p{N}])/giu,
    replacement: 'supportive lifestyle approach',
  },
  {
    pattern: /(?<![\p{L}\p{N}])miracle\s+cure(?![\p{L}\p{N}])/giu,
    replacement: 'traditional nutritional approach',
  },
];

/**
 * Checks whether a text string contains forbidden YMYL medical certainty claims.
 * Normalizes to Unicode NFC first so decomposed Vietnamese strings (NFD) are caught reliably.
 */
export function hasForbiddenYmylClaim(input: string): boolean {
  const normalized = input.normalize('NFC').trim();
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
  let result = input.normalize('NFC').replace(/\s+/g, ' ').trim();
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
  const trimmed = content.normalize('NFC').trim();
  const normalizedDisclaimer = disclaimer.normalize('NFC').trim();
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
    .normalize('NFC')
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
  const cleanPrefix = prefix.normalize('NFC').trim();
  const cleanLabel = label.normalize('NFC').trim();
  if (!cleanPrefix || !cleanLabel) {
    return cleanLabel;
  }
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const repeated = new RegExp(`^(?:${escaped}\\s*[:\\-]?\\s*)+`, 'iu');
  return `${cleanPrefix} ${cleanLabel.replace(repeated, '').trim()}`.trim();
}
