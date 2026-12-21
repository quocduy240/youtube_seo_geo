import type { SvgTemplateId } from '../../core/geoTypes';

export interface SvgTemplateMetadata {
  id: SvgTemplateId;
  name: string;
  description: string;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultItems: string[];
}

export interface SvgRenderInput {
  title?: string;
  subtitle?: string;
  items?: string[];
  leftLabel?: string;
  rightLabel?: string;
  footerNote?: string;
}

const SVG_TEMPLATES: SvgTemplateMetadata[] = [
  {
    id: 'yin_yang_balance',
    name: 'Cân bằng Âm Dương',
    description: 'Biểu đồ đối xứng 2 trục giúp trực quan hóa nguyên lý cân bằng thực dưỡng.',
    defaultTitle: 'Nguyên lý Cân bằng Âm Dương trong Bữa ăn',
    defaultSubtitle: 'Kết hợp thực phẩm tự nhiên giúp cơ thể hài hòa mỗi ngày',
    defaultItems: [
      'Nhóm Dương: Gạo lứt, muối mè, củ rễ',
      'Nhóm Dương: Nấu chậm, hấp, nướng nhẹ',
      'Nhóm Âm: Rau xanh, canh dưỡng sinh, trà thảo mộc',
      'Nhóm Âm: Uống đủ nước ấm, nhai kỹ từng miếng',
    ],
  },
  {
    id: 'habit_loop',
    name: 'Vòng lặp Thói quen Sức khỏe',
    description: 'Sơ đồ 4 bước tuần hoàn: Tín hiệu → Thói quen → Phản hồi → Duy trì.',
    defaultTitle: 'Chu trình Xây dựng Thói quen Thực dưỡng',
    defaultSubtitle: 'Áp dụng bền bỉ 21 ngày để cảm nhận thay đổi tích cực',
    defaultItems: [
      'Tín hiệu: Thức dậy lúc 5h30 sáng',
      'Thực hành: Uống 1 ly trà bình minh ấm',
      'Quan sát: Nhịp tiêu hóa nhẹ nhàng hơn',
      'Duy trì: Ghi nhật ký bữa ăn hằng ngày',
    ],
  },
  {
    id: 'remedy_protocol',
    name: 'Quy trình 4 Bước Ứng dụng',
    description: 'Lưu đồ từng bước rõ ràng cho công thức thực phẩm hoặc lối sống lành mạnh.',
    defaultTitle: 'Quy trình Chuẩn bị Canh Dưỡng Sinh',
    defaultSubtitle: 'Hướng dẫn 4 bước chuẩn tỷ lệ giữ trọn dưỡng chất tự nhiên',
    defaultItems: [
      'Bước 1: Chọn 5 loại rau củ hữu cơ sạch',
      'Bước 2: Không gọt vỏ, rửa sạch thái miếng vừa',
      'Bước 3: Đun nhỏ lửa 60 phút bằng nồi thủy tinh/gốm',
      'Bước 4: Dùng ấm trước bữa ăn 15 phút',
    ],
  },
  {
    id: 'comparison_matrix',
    name: 'Bảng So sánh Trực quan',
    description: 'So sánh 2 phương pháp hoặc 2 nhóm thực phẩm theo tiêu chí rõ ràng.',
    defaultTitle: 'So sánh Gạo Lứt & Gạo Trắng Tinh Chế',
    defaultSubtitle: 'Góc nhìn dinh dưỡng dựa trên chất xơ, chỉ số đường huyết và vi chất',
    defaultItems: [
      'Lớp cám: Giữ nguyên cám & mầm | Đã xát bỏ lớp cám',
      'Chất xơ: Cao, hỗ trợ tiêu hóa | Thấp hơn đáng kể',
      'Năng lượng: Giải phóng chậm, no lâu | Tăng nhanh, dễ đói',
      'Cách dùng: Ngâm trước, nhai kỹ | Nấu nhanh, dễ ăn',
    ],
  },
];

/**
 * Normalizes to Unicode NFC and strictly escapes XML special characters
 * to prevent XSS injection and broken Vietnamese diacritics inside SVG payloads.
 */
export function escapeXml(value: string): string {
  return value
    .normalize('NFC')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(value: string, maxLen: number): string {
  const cleaned = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export function listSvgTemplates(): SvgTemplateMetadata[] {
  return SVG_TEMPLATES;
}

export function isValidSvgTemplateId(value: string): value is SvgTemplateId {
  return SVG_TEMPLATES.some((tpl) => tpl.id === value);
}

function renderHeader(title: string, subtitle: string, badge: string): string {
  return [
    `<rect x="0" y="0" width="800" height="460" rx="20" fill="#0B1220"/>`,
    `<rect x="16" y="16" width="768" height="428" rx="16" fill="#111A2E" stroke="#1E293B" stroke-width="1.5"/>`,
    `<rect x="36" y="34" width="160" height="26" rx="13" fill="#0F2E28" stroke="#10B981" stroke-opacity="0.4"/>`,
    `<text x="116" y="51" text-anchor="middle" fill="#34D399" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="700" letter-spacing="0.8">${escapeXml(badge.toUpperCase())}</text>`,
    `<text x="36" y="92" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">${escapeXml(truncateText(title, 58))}</text>`,
    `<text x="36" y="116" fill="#94A3B8" font-family="system-ui, -apple-system, sans-serif" font-size="13">${escapeXml(truncateText(subtitle, 82))}</text>`,
  ].join('\n');
}

function renderFooter(footerNote: string): string {
  return [
    `<line x1="36" y1="408" x2="764" y2="408" stroke="#1E293B" stroke-width="1"/>`,
    `<text x="36" y="428" fill="#64748B" font-family="system-ui, -apple-system, sans-serif" font-size="11">${escapeXml(truncateText(footerNote, 98))}</text>`,
  ].join('\n');
}

function renderYinYangBody(items: string[], leftLabel: string, rightLabel: string): string {
  const leftItems = items.slice(0, 2);
  const rightItems = items.slice(2, 4);

  return [
    `<rect x="36" y="142" width="270" height="242" rx="14" fill="#16223A" stroke="#F59E0B" stroke-opacity="0.4"/>`,
    `<text x="56" y="172" fill="#FBBF24" font-family="system-ui, sans-serif" font-size="15" font-weight="700">${escapeXml(truncateText(leftLabel, 24))}</text>`,
    leftItems
      .map(
        (item, idx) =>
          `<rect x="52" y="${194 + idx * 82}" width="238" height="66" rx="10" fill="#0F172A"/>` +
          `<text x="66" y="${232 + idx * 82}" fill="#E2E8F0" font-family="system-ui, sans-serif" font-size="12.5">${escapeXml(truncateText(item, 32))}</text>`,
      )
      .join('\n'),
    `<circle cx="400" cy="263" r="64" fill="#0F172A" stroke="#38BDF8" stroke-width="2"/>`,
    `<path d="M400 199 A64 64 0 0 1 400 327 A32 32 0 0 1 400 263 A32 32 0 0 0 400 199 Z" fill="#F59E0B" fill-opacity="0.9"/>`,
    `<circle cx="400" cy="231" r="9" fill="#0F172A"/>`,
    `<circle cx="400" cy="295" r="9" fill="#F59E0B"/>`,
    `<rect x="494" y="142" width="270" height="242" rx="14" fill="#16223A" stroke="#38BDF8" stroke-opacity="0.4"/>`,
    `<text x="514" y="172" fill="#38BDF8" font-family="system-ui, sans-serif" font-size="15" font-weight="700">${escapeXml(truncateText(rightLabel, 24))}</text>`,
    rightItems
      .map(
        (item, idx) =>
          `<rect x="510" y="${194 + idx * 82}" width="238" height="66" rx="10" fill="#0F172A"/>` +
          `<text x="524" y="${232 + idx * 82}" fill="#E2E8F0" font-family="system-ui, sans-serif" font-size="12.5">${escapeXml(truncateText(item, 32))}</text>`,
      )
      .join('\n'),
  ].join('\n');
}

function renderHabitLoopBody(items: string[]): string {
  const coords = [
    { x: 48, y: 146, accent: '#38BDF8', step: '01' },
    { x: 422, y: 146, accent: '#10B981', step: '02' },
    { x: 422, y: 278, accent: '#F59E0B', step: '03' },
    { x: 48, y: 278, accent: '#A78BFA', step: '04' },
  ];

  const connectors = [
    `<line x1="378" y1="196" x2="416" y2="196" stroke="#334155" stroke-width="2.5"/>`,
    `<line x1="586" y1="246" x2="586" y2="274" stroke="#334155" stroke-width="2.5"/>`,
    `<line x1="416" y1="328" x2="378" y2="328" stroke="#334155" stroke-width="2.5"/>`,
    `<line x1="214" y1="274" x2="214" y2="246" stroke="#334155" stroke-width="2.5"/>`,
  ];

  const cards = coords.map((pos, idx) => {
    const label = items[idx] ?? `Bước ${idx + 1}`;
    return [
      `<rect x="${pos.x}" y="${pos.y}" width="330" height="100" rx="14" fill="#16223A" stroke="${pos.accent}" stroke-opacity="0.45"/>`,
      `<circle cx="${pos.x + 28}" cy="${pos.y + 30}" r="14" fill="${pos.accent}" fill-opacity="0.2"/>`,
      `<text x="${pos.x + 28}" y="${pos.y + 35}" text-anchor="middle" fill="${pos.accent}" font-family="system-ui, sans-serif" font-size="12" font-weight="700">${pos.step}</text>`,
      `<text x="${pos.x + 54}" y="${pos.y + 35}" fill="#F8FAFC" font-family="system-ui, sans-serif" font-size="13.5" font-weight="700">${escapeXml(truncateText(label, 34))}</text>`,
      `<text x="${pos.x + 20}" y="${pos.y + 72}" fill="#94A3B8" font-family="system-ui, sans-serif" font-size="12">${escapeXml(truncateText(label, 46))}</text>`,
    ].join('\n');
  });

  return [...connectors, ...cards].join('\n');
}

function renderRemedyProtocolBody(items: string[]): string {
  return items
    .slice(0, 4)
    .map((item, idx) => {
      const x = 36 + idx * 186;
      const arrow =
        idx < 3
          ? `<path d="M${x + 174} 262 L${x + 184} 262" stroke="#10B981" stroke-width="2.5"/>`
          : '';
      return [
        `<rect x="${x}" y="148" width="170" height="232" rx="14" fill="#16223A" stroke="#10B981" stroke-opacity="0.38"/>`,
        `<rect x="${x + 16}" y="166" width="52" height="24" rx="12" fill="#0F2E28"/>`,
        `<text x="${x + 42}" y="182" text-anchor="middle" fill="#34D399" font-family="system-ui, sans-serif" font-size="11" font-weight="700">BƯỚC ${idx + 1}</text>`,
        `<text x="${x + 16}" y="228" fill="#F8FAFC" font-family="system-ui, sans-serif" font-size="13" font-weight="600">${escapeXml(truncateText(item, 21))}</text>`,
        `<text x="${x + 16}" y="256" fill="#94A3B8" font-family="system-ui, sans-serif" font-size="11.5">${escapeXml(truncateText(item.slice(20) || 'Thực hiện đều đặn', 24))}</text>`,
        arrow,
      ].join('\n');
    })
    .join('\n');
}

function renderComparisonMatrixBody(
  items: string[],
  leftLabel: string,
  rightLabel: string,
): string {
  const header = [
    `<rect x="36" y="142" width="728" height="38" rx="10" fill="#1E293B"/>`,
    `<text x="56" y="166" fill="#94A3B8" font-family="system-ui, sans-serif" font-size="12" font-weight="700">TIÊU CHÍ</text>`,
    `<text x="240" y="166" fill="#34D399" font-family="system-ui, sans-serif" font-size="12" font-weight="700">${escapeXml(truncateText(leftLabel, 26))}</text>`,
    `<text x="512" y="166" fill="#FBBF24" font-family="system-ui, sans-serif" font-size="12" font-weight="700">${escapeXml(truncateText(rightLabel, 26))}</text>`,
  ];

  const rows = items.slice(0, 4).map((raw, idx) => {
    const y = 190 + idx * 50;
    const [criterionPart, rest = ''] = raw.includes(':') ? raw.split(':', 2) : [`Tiêu chí ${idx + 1}`, raw];
    const [leftVal, rightVal = 'Tùy nhu cầu'] = rest.includes('|')
      ? rest.split('|', 2)
      : [rest.trim(), 'Tham khảo thêm'];
    return [
      `<rect x="36" y="${y}" width="728" height="42" rx="8" fill="${idx % 2 === 0 ? '#16223A' : '#121D33'}"/>`,
      `<text x="56" y="${y + 25}" fill="#F8FAFC" font-family="system-ui, sans-serif" font-size="12.5" font-weight="600">${escapeXml(truncateText(criterionPart, 22))}</text>`,
      `<text x="240" y="${y + 25}" fill="#E2E8F0" font-family="system-ui, sans-serif" font-size="12">${escapeXml(truncateText(leftVal, 32))}</text>`,
      `<text x="512" y="${y + 25}" fill="#CBD5E1" font-family="system-ui, sans-serif" font-size="12">${escapeXml(truncateText(rightVal, 32))}</text>`,
    ].join('\n');
  });

  return [...header, ...rows].join('\n');
}

/**
 * Deterministically renders an XSS-safe SVG diagram without any LLM calls.
 */
export function renderSvgTemplate(
  templateId: SvgTemplateId,
  input?: SvgRenderInput,
): string {
  const meta = SVG_TEMPLATES.find((tpl) => tpl.id === templateId) ?? SVG_TEMPLATES[0];
  const title = input?.title?.trim() || meta.defaultTitle;
  const subtitle = input?.subtitle?.trim() || meta.defaultSubtitle;
  const items =
    input?.items && input.items.length > 0 ? input.items : meta.defaultItems;
  const footerNote =
    input?.footerNote?.trim() ||
    'ytgeo.duyvo.win • Infographic SVG thuần xác định (Zero-LLM) • Nội dung giáo dục tham khảo';

  let body = '';
  switch (templateId) {
    case 'yin_yang_balance':
      body = renderYinYangBody(
        items,
        input?.leftLabel?.trim() || 'Tính Dương (Ấm / Khô)',
        input?.rightLabel?.trim() || 'Tính Âm (Mát / Nhuận)',
      );
      break;
    case 'habit_loop':
      body = renderHabitLoopBody(items);
      break;
    case 'comparison_matrix':
      body = renderComparisonMatrixBody(
        items,
        input?.leftLabel?.trim() || 'Phương án Khuyến nghị',
        input?.rightLabel?.trim() || 'Phương án So sánh',
      );
      break;
    case 'remedy_protocol':
    default:
      body = renderRemedyProtocolBody(items);
      break;
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 460" width="800" height="460" role="img" aria-label="${escapeXml(title)}">`,
    renderHeader(title, subtitle, meta.name),
    body,
    renderFooter(footerNote),
    `</svg>`,
  ].join('\n');
}
