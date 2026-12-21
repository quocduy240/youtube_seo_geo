import type { ChartSpec } from './article.types';

export const escapeHtml = (input: string): string =>
  input.normalize('NFC').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const wrapLines = (text: string, maxChars: number): string[] => {
  const lines: string[] = [''];
  for (const word of text.normalize('NFC').split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last && `${last} ${word}`.length > maxChars) {
      lines.push(word);
    } else {
      lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
  }
  return lines;
};

const renderTextBlock = (x: number, y: number, lines: string[]): string =>
  `<text x="${x}" y="${y}" fill="currentColor" font-size="14">${lines
    .map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : 18}">${escapeHtml(line)}</tspan>`)
    .join('')}</text>`;

export function renderChart(chart: ChartSpec): string {
  const maxVal = Math.max(1, ...chart.items.map((item) => item.value));
  let y = 0;

  const rows = chart.items.map((item, index) => {
    const isBar = chart.kind === 'bar';
    const label =
      chart.kind === 'timeline'
        ? `${Math.floor(item.value / 60)}:${String(item.value % 60).padStart(2, '0')}  ${item.label}`
        : item.label;
    const lines = wrapLines(label, isBar ? 34 : 64);
    const height = Math.max(36, lines.length * 18 + 18);
    const top = y;
    y += height + 8;

    if (isBar) {
      const width = Math.round((Math.max(0, item.value) / maxVal) * 280);
      return `${renderTextBlock(0, top + 20, lines)}<rect x="290" y="${top + 6}" width="${width}" height="22" rx="4" fill="#2f7d5b"/><text x="${296 + width}" y="${top + 22}" fill="currentColor" font-size="14">${escapeHtml(String(item.value))}</text>`;
    }

    return `<rect x="1" y="${top}" width="638" height="${height}" rx="8" fill="none" stroke="#2f7d5b"/><circle cx="24" cy="${top + height / 2}" r="12" fill="#2f7d5b"/><text x="24" y="${top + height / 2 + 5}" text-anchor="middle" fill="#fff" font-size="13">${index + 1}</text>${renderTextBlock(48, top + 23, lines)}`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${Math.max(y, 40)}" width="100%" role="img" aria-label="${escapeHtml(chart.title)}">${rows.join('')}</svg>`;
}
