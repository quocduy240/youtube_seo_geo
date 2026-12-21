import { useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { ExportFormat } from '../../core/types';
import { apiClient, type ExportApiResult, type ExportFormatMeta } from '../api';

interface ExportStudioViewProps {
  isAdmin: boolean;
  formats: ExportFormatMeta[];
  onRequireAdmin: () => void;
}

const FORMAT_LABELS: Record<ExportFormat, { name: string; purpose: string }> = {
  d1_sql: {
    name: 'Cloudflare D1 SQL (.sql)',
    purpose: 'Câu lệnh INSERT OR REPLACE sạch, nạp thẳng vào ytseogep-db',
  },
  kv_bulk: {
    name: 'Cloudflare KV Bulk (.json)',
    purpose: 'Mảng [{ key, value }] tương thích wrangler kv bulk put',
  },
  geo_llms_txt: {
    name: 'GEO llms.txt (.txt)',
    purpose: 'Tài liệu Markdown chuẩn hóa cho AI Search & LLM đọc trực tiếp',
  },
  ai_jsonl: {
    name: 'AI RAG / Fine-tune (.jsonl)',
    purpose: 'Cặp prompt/completion kèm metadata cho Vector DB và RAG',
  },
  blog_md: {
    name: 'Blog / CMS Markdown (.md)',
    purpose: 'Frontmatter SEO, Timeline và FAQ sẵn sàng đăng CMS/Notion',
  },
  analytics_csv: {
    name: 'Analytics CSV (.csv)',
    purpose: 'Bảng cột tùy chọn mở trên Excel, Google Sheets hoặc Looker',
  },
  json: {
    name: 'Full JSON + JSON-LD (.json)',
    purpose: 'Toàn bộ cấu trúc tri thức video và Schema.org JSON-LD',
  },
};

const SELECTABLE_CSV_FIELDS = [
  'id',
  'slug',
  'seoTitle',
  'speaker',
  'category',
  'publishedAt',
  'youtubeUrl',
  'tldrSummary',
  'keywords',
];

/**
 * Interactive Strategy Pattern Export Engine workspace supporting all 7 output formats.
 */
export function ExportStudioView({
  isAdmin,
  formats,
  onRequireAdmin,
}: ExportStudioViewProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('d1_sql');
  const [selectedFields, setSelectedFields] = useState<string[]>([
    'id',
    'slug',
    'seoTitle',
    'speaker',
    'category',
    'youtubeUrl',
  ]);
  const [archiveToR2, setArchiveToR2] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artifact, setArtifact] = useState<ExportApiResult | null>(null);
  const [copied, setCopied] = useState(false);

  const toggleField = (field: string) => {
    setSelectedFields((prev) =>
      prev.includes(field) ? prev.filter((item) => item !== field) : [...prev, field],
    );
  };

  const handleRunExport = async () => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.runExport({
        format: selectedFormat,
        fields: selectedFormat === 'analytics_csv' ? selectedFields : undefined,
        includeFullContent: true,
        archiveToR2,
      });
      setArtifact(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xuất dữ liệu thất bại');
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    const blob = new Blob([artifact.content], { type: artifact.contentType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = artifact.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    if (!artifact) return;
    await navigator.clipboard.writeText(artifact.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const formatList: ExportFormat[] =
    formats.length > 0
      ? formats.map((f) => f.format)
      : ['d1_sql', 'kv_bulk', 'geo_llms_txt', 'ai_jsonl', 'blog_md', 'analytics_csv', 'json'];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Multi-Purpose Export Engine
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Áp dụng Strategy Pattern xuất toàn bộ kho tri thức ra 7 định dạng chuẩn cho D1, KV, RAG, CMS và phân tích bảng tính.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div>
            <p className="text-xs font-semibold text-slate-500">Chọn định dạng Strategy</p>
            <div className="mt-2.5 space-y-2" role="radiogroup" aria-label="Định dạng xuất dữ liệu">
              {formatList.map((fmt) => {
                const active = selectedFormat === fmt;
                const info = FORMAT_LABELS[fmt];
                return (
                  <button
                    key={fmt}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSelectedFormat(fmt)}
                    className={`w-full rounded-lg border px-4 py-3 text-left transition-colors ${
                      active
                        ? 'border-orange-600 bg-orange-50/50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{info.name}</span>
                      <span className="font-mono text-xs text-slate-500">{fmt}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{info.purpose}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedFormat === 'analytics_csv' && (
            <div className="border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-500">Chọn cột CSV cần xuất</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {SELECTABLE_CSV_FIELDS.map((field) => {
                  const checked = selectedFields.includes(field);
                  return (
                    <button
                      key={field}
                      type="button"
                      onClick={() => toggleField(field)}
                      className={`h-9 rounded-md border px-2.5 font-mono text-xs transition-colors ${
                        checked
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {field}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2.5 border-t border-slate-200 pt-4 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={archiveToR2}
              onChange={(e) => setArchiveToR2(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-orange-600"
            />
            <span>Lưu thêm bản sao lưu lên Cloudflare R2 (ytseogep-r2)</span>
          </label>

          {error && (
            <p className="text-sm font-medium text-red-700" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleRunExport}
            disabled={loading}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-orange-600 px-5 text-sm font-medium text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
          >
            <FileCode2 className="h-4 w-4" />
            {loading ? 'Đang kết xuất...' : 'Tạo bản xuất dữ liệu'}
          </button>
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {artifact ? artifact.filename : 'Xem trước kết quả xuất'}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                {artifact
                  ? `${artifact.recordCount} bản ghi · ${artifact.content.length} ký tự${artifact.r2Key ? ` · R2: ${artifact.r2Key}` : ''}`
                  : 'Chọn định dạng bên trái và bấm "Tạo bản xuất dữ liệu"'}
              </p>
            </div>

            {artifact && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      Đã chép
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Sao chép
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải tệp xuống
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-1 flex-col p-5">
            {artifact ? (
              <pre className="min-h-[460px] max-h-[600px] flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {artifact.content || '(Không có bản ghi nào để xuất)'}
              </pre>
            ) : (
              <div className="flex min-h-[460px] flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-6 text-center">
                <p className="text-sm font-medium text-slate-800">
                  Sẵn sàng kết xuất đa định dạng
                </p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
                  Mọi bản xuất được sinh trực tiếp từ kho D1 với định dạng chuẩn hóa không phụ thuộc mã cứng.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
