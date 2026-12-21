import { STANDARD_HEALTH_DISCLAIMER } from '../../core/config';
import { buildGeoSchemaGraph } from '../knowledge/application/geoSchemaBuilder';
import { appendHealthDisclaimer, sanitizeYmylText } from '../knowledge/domain/ymylGuard';
import type {
  KnowledgeExportArtifact,
  KnowledgeExportInput,
  KnowledgeExportStrategy,
} from './exportStrategy';

/**
 * Exports an Astro / Next.js / Satellite-ready GEO Markdown brief containing:
 * - YAML Frontmatter
 * - BLUF Executive Summary
 * - Canonical Entity Glossary
 * - Actionable Knowledge Atoms with Timestamps & Evidence Quotes
 * - Deterministic SVG Infographic URL reference
 * - Schema.org JSON-LD `@graph`
 * - Mandatory YMYL Health Disclaimer
 */
export class SatelliteBriefMdStrategy implements KnowledgeExportStrategy {
  readonly format = 'satellite_md' as const;
  readonly label = 'Satellite GEO Brief (Markdown + JSON-LD)';
  readonly description =
    'Xuất bài viết Markdown chuẩn SEO/GEO kèm Frontmatter, BLUF, SVG URL và cảnh báo YMYL cho site vệ tinh.';

  export(input: KnowledgeExportInput): KnowledgeExportArtifact {
    const baseUrl = input.siteUrl.replace(/\/+$/, '');
    const selectedBrief =
      (input.targetSlug
        ? input.briefs.find((b) => b.slug === input.targetSlug)
        : input.briefs[0]) ?? null;

    const title = sanitizeYmylText(
      selectedBrief?.title ||
        input.atoms[0]?.title ||
        'Tổng hợp Tri thức Chuẩn SEO & GEO',
    );
    const slug = selectedBrief?.slug || input.atoms[0]?.slug || 'satellite-geo-brief';
    const targetKeyword = selectedBrief?.targetKeyword || title;
    const intentCluster = selectedBrief?.intentCluster || input.atoms[0]?.intentCluster || 'dinh_duong';
    const svgTemplate = selectedBrief?.svgTemplate || input.atoms[0]?.svgTemplate || 'remedy_protocol';
    const bluf = sanitizeYmylText(
      selectedBrief?.blufSummary ||
        input.atoms[0]?.blufAnswer ||
        'Bản tổng hợp tri thức nguyên tử hóa chuẩn GEO, tối ưu trích dẫn AI Search và công cụ tìm kiếm.',
    );

    const schemaGraph = buildGeoSchemaGraph({
      siteUrl: baseUrl,
      atoms: input.atoms,
      entities: input.entities,
      brief: selectedBrief,
    });

    const svgEndpoint = `${baseUrl}/api/v1/svg/${svgTemplate}?title=${encodeURIComponent(title)}`;

    const lines: string[] = [
      '---',
      `title: "${title.replace(/"/g, '\\"')}"`,
      `slug: "${slug}"`,
      `target_keyword: "${targetKeyword.replace(/"/g, '\\"')}"`,
      `intent_cluster: "${intentCluster}"`,
      `svg_template: "${svgTemplate}"`,
      `canonical_source: "${baseUrl}"`,
      `updated_at: "${new Date().toISOString()}"`,
      'ymyl_compliant: true',
      '---',
      '',
      `# ${title}`,
      '',
      '## Tóm tắt nhanh (BLUF)',
      '',
      bluf,
      '',
      '## Sơ đồ trực quan (Deterministic SVG)',
      '',
      `![${title}](${svgEndpoint})`,
      '',
    ];

    if (input.entities.length > 0) {
      lines.push('## Từ điển Thực thể Chuẩn hóa (Entity Glossary)', '');
      for (const entity of input.entities) {
        const aliasBadge =
          entity.aliases.length > 0 ? ` *(Tên khác: ${entity.aliases.join(', ')})*` : '';
        lines.push(
          `- **${entity.canonicalName}** \`${entity.entityType}\`${aliasBadge}: ${sanitizeYmylText(entity.summary)}`,
        );
      }
      lines.push('');
    }

    if (input.atoms.length > 0) {
      lines.push('## Đơn vị Tri thức Cốt lõi (Knowledge Atoms)', '');
      for (const atom of input.atoms) {
        lines.push(`### ${sanitizeYmylText(atom.title)}`);
        lines.push('');
        lines.push(sanitizeYmylText(atom.blufAnswer));
        lines.push('');
        if (atom.actionableSteps.length > 0) {
          lines.push('**Các bước áp dụng tham khảo:**');
          for (const step of atom.actionableSteps) {
            lines.push(`1. ${sanitizeYmylText(step)}`);
          }
          lines.push('');
        }
        if (atom.evidenceQuote) {
          lines.push(
            `> "${sanitizeYmylText(atom.evidenceQuote)}" — *${atom.speaker}* (${atom.startSec}s–${atom.endSec}s)`,
          );
          lines.push('');
        }
      }
    }

    lines.push('## Dữ liệu có cấu trúc Schema.org (JSON-LD)', '');
    lines.push('```json');
    lines.push(JSON.stringify(schemaGraph, null, 2));
    lines.push('```');

    const finalMarkdown = appendHealthDisclaimer(lines.join('\n'), STANDARD_HEALTH_DISCLAIMER);

    return {
      format: this.format,
      filename: `${slug}.md`,
      contentType: 'text/markdown; charset=utf-8',
      content: finalMarkdown,
      recordCount: input.atoms.length + input.entities.length,
      generatedAt: new Date().toISOString(),
    };
  }
}
