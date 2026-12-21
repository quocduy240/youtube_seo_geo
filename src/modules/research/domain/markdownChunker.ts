/** Vừa với giới hạn 6000 ký tự mà GeminiAtomExtractor gửi cho model. */
export const MAX_CHUNK_CHARS = 5800;

export interface MarkdownChunk {
  index: number;
  heading: string;
  content: string;
}

interface Section {
  heading: string;
  content: string;
}

const HEADING = /^ {0,3}(#{1,3})\s+(.+?)\s*#*\s*$/;
const FENCE = /^ {0,3}(```|~~~)/;

function splitByHeading(markdown: string): Section[] {
  const sections: Section[] = [];
  const path: string[] = [];
  let lines: string[] = [];
  let heading = '';
  let fence = '';

  const flush = (): void => {
    const content = lines.join('\n').trim();
    const hasBody = lines.some((line) => line.trim() && !HEADING.test(line));
    if (content && hasBody) sections.push({ heading, content });
    lines = [];
  };

  for (const line of markdown.split('\n')) {
    const marker = line.match(FENCE)?.[1];
    if (marker) fence = fence === '' ? marker : fence === marker ? '' : fence;
    const match = fence ? null : line.match(HEADING);
    if (match) {
      flush();
      const level = match[1].length;
      path.length = level - 1;
      path[level - 1] = match[2];
      heading = path.filter(Boolean).join(' > ');
    }
    lines.push(line);
  }
  flush();
  return sections;
}

function splitLongText(text: string, maxChars: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    const boundary = [
      window.lastIndexOf('\n\n'),
      window.lastIndexOf('\n'),
      window.lastIndexOf('. ') + 1,
      window.lastIndexOf(' '),
    ].find((position) => position > maxChars / 2);
    const cut = boundary ?? maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Cắt báo cáo theo Heading H1-H3 và gộp các mục ngắn liền nhau để tiết kiệm lượt gọi AI.
 * Hàm thuần, cùng đầu vào luôn cho cùng kết quả (cần cho việc tách tiếp từ đoạn dang dở).
 */
export function chunkMarkdown(markdown: string, maxChars = MAX_CHUNK_CHARS): MarkdownChunk[] {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').normalize('NFC');
  const merged: Section[] = [];
  for (const section of splitByHeading(normalized)) {
    for (const content of splitLongText(section.content, maxChars)) {
      const last = merged[merged.length - 1];
      if (last && last.content.length + content.length + 2 <= maxChars) {
        last.content = `${last.content}\n\n${content}`;
      } else {
        merged.push({ heading: section.heading, content });
      }
    }
  }
  return merged.map((section, index) => ({ index, ...section }));
}
