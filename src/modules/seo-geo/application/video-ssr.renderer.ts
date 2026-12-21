import type { VideoRecord } from '../../../core/types';
import { buildVideoJsonLd, buildVideoPageUrl } from '../domain/seo-geo.schema';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

/**
 * Generates `/robots.txt` tuned for both Search Engines (Googlebot/Bingbot)
 * and Generative AI Crawlers (GPTBot, PerplexityBot, ClaudeBot, Google-Extended).
 */
export function generateRobotsTxt(siteUrl: string): string {
  const baseUrl = siteUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/auth/',
    'Disallow: /api/ingest',
    'Disallow: /api/export',
    'Disallow: /api/upload',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /video/',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /video/',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /llms-full.txt',
    'Allow: /video/',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /video/',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    `# AI Knowledge Directory: ${baseUrl}/llms.txt`,
    `# Full AI Corpus: ${baseUrl}/llms-full.txt`,
    '',
  ].join('\n');
}

/**
 * Renders a lightweight, semantic Edge-SSR HTML landing page for `/video/:slug`
 * embedding Schema.org `VideoObject` + `Clip[]` + `FAQPage` JSON-LD for Google Rich Results
 * and AI Search bots, with strict HTML escaping against XSS.
 */
export function renderVideoSeoHtmlPage(video: VideoRecord, siteUrl: string): string {
  const baseUrl = siteUrl.replace(/\/+$/, '');
  const canonicalUrl = buildVideoPageUrl(baseUrl, video.slug);
  const storedJsonLd = video.schemaJsonLd;
  const hasStaleLegacyPath =
    storedJsonLd !== null && JSON.stringify(storedJsonLd).includes('/videos/');
  const jsonLd =
    storedJsonLd && !hasStaleLegacyPath
      ? storedJsonLd
      : buildVideoJsonLd(
          {
            videoId: video.id,
            slug: video.slug,
            title: video.title,
            seoTitle: video.seoTitle,
            metaDescription: video.metaDescription || video.tldrSummary || video.title,
            thumbnailUrl: video.thumbnailUrl,
            publishedAt: video.publishedAt,
            durationIso: video.durationIso,
            youtubeUrl: video.youtubeUrl,
            embedUrl: video.embedUrl,
            speaker: video.speaker,
            timeline: video.timeline,
            faq: video.faq,
          },
          baseUrl,
        );

  const safeTitle = escapeHtml(video.seoTitle || video.title);
  const safeOriginalTitle = escapeHtml(video.title);
  const safeDesc = escapeHtml(
    video.metaDescription || video.tldrSummary || video.title,
  );
  const safeSpeaker = escapeHtml(video.speaker || 'YT-SEO & GEO Knowledge Engine');
  const safeCategory = escapeHtml(video.category || 'Kho tri thức');
  const safeSummary = escapeHtml(video.tldrSummary || video.metaDescription || '');
  const safeYoutubeUrl = escapeHtml(video.youtubeUrl);
  const safeThumb = video.thumbnailUrl ? escapeHtml(video.thumbnailUrl) : '';

  const timelineHtml =
    video.timeline.length > 0
      ? `<section class="card"><h2>Mục lục nội dung (Timeline)</h2><ol class="timeline">${video.timeline
          .map(
            (item) =>
              `<li><span class="time">${escapeHtml(item.time)}</span><span>${escapeHtml(item.topic)}</span></li>`,
          )
          .join('')}</ol></section>`
      : '';

  const takeawaysHtml =
    video.keyTakeaways.length > 0
      ? `<section class="card"><h2>Điểm nhấn chính</h2><ul class="list">${video.keyTakeaways
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join('')}</ul></section>`
      : '';

  const faqHtml =
    video.faq.length > 0
      ? `<section class="card"><h2>Câu hỏi thường gặp (FAQ)</h2><dl class="faq">${video.faq
          .map(
            (item) =>
              `<div><dt>${escapeHtml(item.q)}</dt><dd>${escapeHtml(item.a)}</dd></div>`,
          )
          .join('')}</dl></section>`
      : '';

  const keywordsMeta =
    video.keywords.length > 0
      ? `<meta name="keywords" content="${escapeHtml(video.keywords.join(', '))}" />`
      : '';
  const ogImageMeta = safeThumb
    ? `<meta property="og:image" content="${safeThumb}" />`
    : '';

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} | YT-SEO &amp; GEO Engine</title>
  <meta name="description" content="${safeDesc}" />
  ${keywordsMeta}
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="video.other" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDesc}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  ${ogImageMeta}
  <meta name="twitter:card" content="summary_large_image" />
  <script type="application/ld+json">${safeJsonLdScript(jsonLd)}</script>
  <style>
    :root{color-scheme:light;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
    body{margin:0;background:#f8fafc;color:#0f172a;line-height:1.6}
    .wrap{max-width:860px;margin:0 auto;padding:28px 20px 64px}
    .top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:24px;font-size:14px}
    .top a{color:#ea580c;text-decoration:none;font-weight:600}
    .meta{font-size:13px;color:#475569;margin:8px 0 18px}
    h1{font-size:28px;line-height:1.25;margin:0;color:#0f172a}
    h2{font-size:18px;margin:0 0 12px;color:#0f172a}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:20px 22px;margin-top:16px}
    .cta{display:inline-block;margin-top:14px;padding:10px 16px;border-radius:8px;background:#0f172a;color:#fff;text-decoration:none;font-size:14px;font-weight:600}
    .timeline{list-style:none;padding:0;margin:0}
    .timeline li{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9}
    .timeline li:last-child{border-bottom:0}
    .time{font-family:ui-monospace,monospace;font-size:13px;color:#ea580c;min-width:52px}
    .list{margin:0;padding-left:20px}
    .list li{margin-bottom:6px}
    .faq dt{font-weight:600;color:#0f172a;margin-top:12px}
    .faq dd{margin:4px 0 0;color:#334155}
  </style>
</head>
<body>
  <main class="wrap">
    <nav class="top" aria-label="Điều hướng">
      <a href="${escapeHtml(baseUrl)}/">&larr; Quay lại Kho tri thức ytgeo.duyvo.win</a>
      <a href="${escapeHtml(baseUrl)}/llms.txt">llms.txt</a>
    </nav>
    <article class="card">
      <div class="meta">${safeCategory} &middot; ${safeSpeaker}${video.publishedAt ? ` &middot; ${escapeHtml(video.publishedAt.slice(0, 10))}` : ''}</div>
      <h1>${safeTitle}</h1>
      <p style="margin-top:10px;color:#475569;font-size:14px">${safeOriginalTitle}</p>
      <p style="margin-top:14px">${safeSummary}</p>
      <a class="cta" href="${safeYoutubeUrl}" rel="noopener noreferrer" target="_blank">Xem video gốc trên YouTube</a>
    </article>
    ${timelineHtml}
    ${takeawaysHtml}
    ${faqHtml}
  </main>
</body>
</html>`;
}
