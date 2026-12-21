/**
 * Deterministic YMYL Health Risk Classifier (Domain Layer — Zero-LLM).
 *
 * Classifies Vietnamese & English health statements into three strict editorial tiers:
 * - `blocked`: Absolute cure claims, instructions to stop/replace medical treatment,
 *              or dangerous anti-cancer/diabetes cure promises. MUST NEVER be approved
 *              or auto-published.
 * - `high`: Sensitive dosage/supplement, pregnancy/lactation, pediatric, acute emergency,
 *           or drug-interaction topics requiring mandatory human clinical review.
 * - `normal`: Educational lifestyle, general nutrition, sleep, movement, and mindset guidance.
 */

export type YmylRiskLevel = 'blocked' | 'high' | 'normal';

export interface RiskClassificationResult {
  level: YmylRiskLevel;
  reasons: string[];
}

const BLOCKED_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'absolute_cure_cancer',
    pattern:
      /(?<![\p{L}\p{N}])(?:chữa\s*(?:khỏi|được|hết|lành|dứt\s*điểm)|đẩy\s*lùi|tiêu\s*diệt|làm\s*tan|xóa\s*sổ|đặc\s*trị)\s*(?:bệnh\s*|tế\s*bào\s*)?(?:ung\s*thư|khối\s*u|u\s*ác\s*tính)(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'absolute_cure_chronic',
    pattern:
      /(?<![\p{L}\p{N}])(?:chữa\s*(?:khỏi|được|hết|dứt\s*điểm)|hết\s*(?:hẳn\s*)?(?:bệnh\s*)?|khỏi\s*hẳn\s*(?:bệnh\s*)?|đặc\s*trị(?:\s*tận\s*gốc)?)\s*(?:tiểu\s*đường|đái\s*tháo\s*đường|cao\s*huyết\s*áp|suy\s*thận|suy\s*tim|đột\s*quỵ|xơ\s*gan|viêm\s*gan\s*b|hen\s*suyễn|bệnh\s*mạn\s*tính)(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'stop_or_replace_medication',
    pattern:
      /(?<![\p{L}\p{N}])(?:ngưng|ngừng|bỏ|dừng|vứt\s*bỏ|từ\s*bỏ)\s*(?:uống\s*|dùng\s*|tiêm\s*|hẳn\s*|ngay\s*)?(?:thuốc(?:\s*tây|\s*điều\s*trị|\s*huyết\s*áp|\s*tiểu\s*đường|\s*bác\s*sĩ)?|insulin|hóa\s*trị|xạ\s*trị|kháng\s*sinh)(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'replace_doctor_or_hospital',
    pattern:
      /(?<![\p{L}\p{N}])(?:thay\s*thế\s*(?:thuốc(?:\s*chữa\s*bệnh|\s*tây)?|phác\s*đồ\s*y\s*khoa|bác\s*sĩ|hóa\s*trị)|không\s*cần\s*(?:uống\s*thuốc|bác\s*sĩ|đi\s*bệnh\s*viện|phẫu\s*thuật|xạ\s*trị))(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'miracle_or_guaranteed_cure',
    pattern:
      /(?<![\p{L}\p{N}])(?:chữa\s*khỏi\s*(?:100%|hoàn\s*toàn|tận\s*gốc)|khỏi\s*(?:bệnh\s*)?(?:100%|hoàn\s*toàn)|trị\s*tận\s*gốc|đặc\s*trị\s*tận\s*gốc|thần\s*dược|cam\s*kết\s*(?:khỏi|hết\s*bệnh|chữa\s*lành)|100%\s*hiệu\s*quả|guaranteed\s+cure|miracle\s+cure)(?![\p{L}\p{N}])/giu,
  },
];

const HIGH_RISK_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'pregnancy_or_lactation',
    pattern:
      /(?<![\p{L}\p{N}])(?:phụ\s*nữ\s*(?:mang\s*thai|có\s*thai|cho\s*con\s*bú)|bà\s*bầu|thai\s*kỳ|thai\s*nhi)(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'pediatric_population',
    pattern:
      /(?<![\p{L}\p{N}])(?:trẻ\s*sơ\s*sinh|trẻ\s*nhỏ\s*dưới|trẻ\s*dưới\s*\d+\s*(?:tuổi|tháng))(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'dosage_or_drug_interaction',
    pattern:
      /(?<![\p{L}\p{N}])(?:liều\s*lượng\s*(?:\d+|cao|tối\s*đa)|uống\s*\d+\s*(?:viên|mg|ml|gam|g)\s*\/\s*ngày|tương\s*tác\s*thuốc|chống\s*chỉ\s*định|tác\s*dụng\s*phụ\s*nghiêm\s*trọng|thuốc\s*chống\s*đông\s*máu|warfarin|metformin|insulin)(?![\p{L}\p{N}])/giu,
  },
  {
    label: 'acute_or_severe_condition',
    pattern:
      /(?<![\p{L}\p{N}])(?:cấp\s*cứu|nhồi\s*máu\s*cơ\s*tim|đột\s*quỵ|xuất\s*huyết\s*tiêu\s*hóa|hôn\s*mê|co\s*giật|suy\s*thận\s*giai\s*đoạn|ung\s*thư\s*giai\s*đoạn|nhịn\s*ăn\s*kéo\s*dài\s*(?:\d+\s*ngày|trên\s*3\s*ngày))(?![\p{L}\p{N}])/giu,
  },
];

/**
 * Classifies one or more text segments into `blocked`, `high`, or `normal` YMYL risk.
 */
export function classifyYmylRisk(
  input: string | string[],
): RiskClassificationResult {
  const combined = (Array.isArray(input) ? input.join(' ') : input)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();

  if (!combined) {
    return { level: 'normal', reasons: [] };
  }

  const blockedReasons: string[] = [];
  for (const rule of BLOCKED_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(combined)) {
      blockedReasons.push(rule.label);
    }
  }
  if (blockedReasons.length > 0) {
    return { level: 'blocked', reasons: blockedReasons };
  }

  const highReasons: string[] = [];
  for (const rule of HIGH_RISK_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(combined)) {
      highReasons.push(rule.label);
    }
  }
  if (highReasons.length > 0) {
    return { level: 'high', reasons: highReasons };
  }

  return { level: 'normal', reasons: [] };
}
