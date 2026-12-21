import { STANDARD_HEALTH_DISCLAIMER } from '../../core/config';
import { sanitizeYmylText } from '../knowledge/domain/ymylGuard';
import type {
  KnowledgeExportArtifact,
  KnowledgeExportInput,
  KnowledgeExportStrategy,
} from './exportStrategy';

export interface VideoScriptScene {
  sceneIndex: number;
  timeRangeSec: string;
  role: 'hook_bluf' | 'problem' | 'action_steps' | 'eeat_quote' | 'ymyl_disclaimer';
  voiceover: string;
  onScreenText: string;
  visualAssetUrl: string;
}

export interface ShortVideoScriptPayload {
  schemaVersion: '1.0';
  format: 'vertical_short_60s';
  targetAspectRatio: '9:16';
  fps: 30;
  durationSec: 60;
  slug: string;
  title: string;
  speaker: string;
  canonicalSource: string;
  svgVisualUrl: string;
  ogThumbnailUrl: string;
  ymylCompliant: true;
  scenes: VideoScriptScene[];
  disclaimer: string;
  generatedAt: string;
}

/**
 * Deterministic Strategy Pattern exporter generating a Remotion/FFmpeg-ready
 * 60-second short video script JSON (TikTok / YouTube Shorts / Reels) from
 * approved Knowledge Atoms, including mandatory E-E-A-T quote and YMYL disclaimer.
 */
export class VideoScriptJsonStrategy implements KnowledgeExportStrategy {
  readonly format = 'video_script_json' as const;
  readonly label = 'Short Video Script JSON (Shorts / Reels / Remotion)';
  readonly description =
    'Sinh kịch bản video ngắn 60 giây theo từng phân cảnh (Hook, Vấn đề, 3 bước, Trích dẫn E-E-A-T, Miễn trừ YMYL).';

  export(input: KnowledgeExportInput): KnowledgeExportArtifact {
    const baseUrl = input.siteUrl.replace(/\/+$/, '');
    const selectedAtom =
      (input.targetSlug
        ? input.atoms.find((a) => a.slug === input.targetSlug)
        : input.atoms.find((a) => a.status === 'approved') ?? input.atoms[0]) ?? null;

    const title = sanitizeYmylText(
      selectedAtom?.title || input.briefs[0]?.title || 'Kiến thức Dưỡng sinh Chuẩn GEO',
    );
    const slug = selectedAtom?.slug || input.briefs[0]?.slug || 'short-video-script';
    const bluf = sanitizeYmylText(
      selectedAtom?.blufAnswer ||
        input.briefs[0]?.blufSummary ||
        'Tổng hợp tri thức thực hành ngắn gọn, an toàn và có thể áp dụng hằng ngày.',
    );
    const speaker = selectedAtom?.speaker || 'Chuyên gia';
    const svgTemplate = selectedAtom?.svgTemplate || input.briefs[0]?.svgTemplate || 'remedy_protocol';
    const svgVisualUrl = `${baseUrl}/api/v1/svg/${svgTemplate}?title=${encodeURIComponent(title)}`;
    const ogThumbnailUrl = `${baseUrl}/api/v1/og/${svgTemplate}.png?title=${encodeURIComponent(title)}`;

    const steps = (selectedAtom?.actionableSteps ?? [])
      .map((s) => sanitizeYmylText(s))
      .filter(Boolean)
      .slice(0, 3);
    while (steps.length < 3) {
      steps.push(
        steps.length === 0
          ? 'Quan sát tín hiệu cơ thể và ghi nhận thói quen sinh hoạt hiện tại.'
          : steps.length === 1
            ? 'Áp dụng từng bước nhỏ, đều đặn mỗi ngày và không thay đổi đột ngột.'
            : 'Tham khảo ý kiến chuyên gia y tế khi có triệu chứng kéo dài.',
      );
    }

    const quote = sanitizeYmylText(
      selectedAtom?.evidenceQuote ||
        'Lắng nghe cơ thể và điều chỉnh lối sống bền vững là nền tảng chăm sóc sức khỏe chủ động.',
    );
    const quoteRange = selectedAtom
      ? `${selectedAtom.startSec}s–${selectedAtom.endSec}s`
      : '0s–60s';

    const scenes: VideoScriptScene[] = [
      {
        sceneIndex: 1,
        timeRangeSec: '0-5s',
        role: 'hook_bluf',
        voiceover: `${title}. ${bluf.slice(0, 140)}`,
        onScreenText: title,
        visualAssetUrl: ogThumbnailUrl,
      },
      {
        sceneIndex: 2,
        timeRangeSec: '5-15s',
        role: 'problem',
        voiceover: `Nhiều người thường áp dụng theo cảm tính nên chưa đạt hiệu quả ổn định. Điểm cốt lõi cần hiểu rõ là: ${bluf}`,
        onScreenText: 'Điểm cốt lõi cần nắm rõ',
        visualAssetUrl: svgVisualUrl,
      },
      {
        sceneIndex: 3,
        timeRangeSec: '15-45s',
        role: 'action_steps',
        voiceover: `3 bước thực hành tham khảo: Bước 1: ${steps[0]}. Bước 2: ${steps[1]}. Bước 3: ${steps[2]}.`,
        onScreenText: steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n'),
        visualAssetUrl: svgVisualUrl,
      },
      {
        sceneIndex: 4,
        timeRangeSec: '45-55s',
        role: 'eeat_quote',
        voiceover: `Trích dẫn từ ${speaker} (${quoteRange}): "${quote}"`,
        onScreenText: `"${quote}" — ${speaker}`,
        visualAssetUrl: ogThumbnailUrl,
      },
      {
        sceneIndex: 5,
        timeRangeSec: '55-60s',
        role: 'ymyl_disclaimer',
        voiceover: STANDARD_HEALTH_DISCLAIMER,
        onScreenText: STANDARD_HEALTH_DISCLAIMER,
        visualAssetUrl: ogThumbnailUrl,
      },
    ];

    const payload: ShortVideoScriptPayload = {
      schemaVersion: '1.0',
      format: 'vertical_short_60s',
      targetAspectRatio: '9:16',
      fps: 30,
      durationSec: 60,
      slug,
      title,
      speaker,
      canonicalSource: baseUrl,
      svgVisualUrl,
      ogThumbnailUrl,
      ymylCompliant: true,
      scenes,
      disclaimer: STANDARD_HEALTH_DISCLAIMER,
      generatedAt: new Date().toISOString(),
    };

    return {
      format: this.format,
      filename: `${slug}-short-script.json`,
      contentType: 'application/json; charset=utf-8',
      content: JSON.stringify(payload, null, 2),
      recordCount: scenes.length,
      generatedAt: payload.generatedAt,
    };
  }
}
