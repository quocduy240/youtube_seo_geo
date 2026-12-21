import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  Layers,
  Lock,
  Sparkles,
} from 'lucide-react';
import type {
  EntityRecord,
  KnowledgeAtom,
  SatelliteBriefRecord,
  SvgTemplateId,
} from '../../core/geoTypes';
import { apiClient } from '../api';

interface KnowledgeGraphViewProps {
  isAdmin: boolean;
  onRequireAdmin: () => void;
}

interface SvgTemplateOption {
  id: SvgTemplateId;
  name: string;
  description: string;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultItems: string[];
}

const ENTITY_TYPE_LABELS: Record<string, string> = {
  ingredient: 'Nguyên liệu',
  symptom: 'Triệu chứng',
  method: 'Phương pháp',
  concept: 'Khái niệm',
  product: 'Sản phẩm',
  expert: 'Chuyên gia',
  lifestyle: 'Lối sống',
};

const INTENT_LABELS: Record<string, string> = {
  thuc_duong: 'Thực dưỡng',
  dinh_duong: 'Dinh dưỡng',
  thao_duoc: 'Thảo dược',
  loi_song: 'Lối sống',
  cau_hoi_thuong_gap: 'FAQ',
  so_sanh: 'So sánh',
};

export function KnowledgeGraphView({
  isAdmin,
  onRequireAdmin,
}: KnowledgeGraphViewProps) {
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [atoms, setAtoms] = useState<KnowledgeAtom[]>([]);
  const [briefs, setBriefs] = useState<SatelliteBriefRecord[]>([]);
  const [templates, setTemplates] = useState<SvgTemplateOption[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<SvgTemplateId>('yin_yang_balance');
  const [svgTitle, setSvgTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [exportFormat, setExportFormat] = useState<'satellite_md' | 'sql_d1' | 'kv_bulk'>(
    'satellite_md',
  );
  const [exporting, setExporting] = useState(false);
  const [exportPreview, setExportPreview] = useState<{
    filename: string;
    content: string;
    recordCount: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      apiClient.listEntities(),
      apiClient.listAtoms(),
      apiClient.listBriefs(),
      apiClient.listSvgTemplates(),
    ])
      .then(([ent, at, br, tpl]) => {
        if (!active) return;
        setEntities(ent);
        setAtoms(at);
        setBriefs(br);
        setTemplates(tpl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Không tải được dữ liệu Knowledge Graph');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const svgUrl = `/api/v1/svg/${selectedTemplate}${
    svgTitle.trim() ? `?title=${encodeURIComponent(svgTitle.trim())}` : ''
  }`;

  const handleSatelliteExport = async () => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const result = await apiClient.runSatelliteExport(exportFormat);
      setExportPreview({
        filename: result.filename,
        content: result.content,
        recordCount: result.recordCount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xuất gói dữ liệu vệ tinh');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyExport = async () => {
    if (!exportPreview) return;
    await navigator.clipboard.writeText(exportPreview.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadExport = () => {
    if (!exportPreview) return;
    const blob = new Blob([exportPreview.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportPreview.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Knowledge Graph & Infographic SVG
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Hệ thực thể chuẩn hóa (Entities), Đơn vị tri thức nguyên tử (Knowledge Atoms) và bộ
              render SVG thuần xác định (Zero-LLM) phục vụ site vệ tinh.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="text-xl font-bold text-slate-900">{entities.length}</div>
              <div className="text-xs font-medium text-slate-500">Thực thể</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="text-xl font-bold text-slate-900">{atoms.length}</div>
              <div className="text-xs font-medium text-slate-500">Knowledge Atoms</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="text-xl font-bold text-slate-900">{briefs.length}</div>
              <div className="text-xs font-medium text-slate-500">Satellite Briefs</div>
            </div>
          </div>
        </div>
        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
      </section>

      <section className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <GitBranch className="h-4 w-4 text-orange-600" />
              <h2>Từ điển Thực thể (Canonical Entities)</h2>
            </div>

            {loading ? (
              <div className="mt-4 space-y-3">
                <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
              </div>
            ) : entities.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">Chưa có thực thể nào trong D1.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {entities.map((entity) => (
                  <article
                    key={entity.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-slate-900">{entity.canonicalName}</h3>
                      <span className="rounded-md bg-white px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
                        {ENTITY_TYPE_LABELS[entity.entityType] ?? entity.entityType}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {entity.summary}
                    </p>
                    {entity.aliases.length > 0 && (
                      <p className="mt-2 text-[11px] text-slate-500">
                        Đồng nghĩa: {entity.aliases.join(', ')}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Layers className="h-4 w-4 text-emerald-600" />
              <h2>Đơn vị Tri thức Nguyên tử (Knowledge Atoms)</h2>
            </div>

            {loading ? (
              <div className="mt-4 space-y-3">
                <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
                <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
              </div>
            ) : atoms.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">Chưa có Knowledge Atom nào.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {atoms.map((atom) => (
                  <article
                    key={atom.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{atom.title}</h3>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="rounded-md bg-orange-50 px-2 py-0.5 font-medium text-orange-700">
                          {INTENT_LABELS[atom.intentCluster] ?? atom.intentCluster}
                        </span>
                        <span>
                          {atom.startSec}s–{atom.endSec}s
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-700">
                      {atom.blufAnswer}
                    </p>
                    {atom.actionableSteps.length > 0 && (
                      <ol className="mt-2.5 list-decimal space-y-1 pl-4 text-xs text-slate-600">
                        {atom.actionableSteps.slice(0, 3).map((step, index) => (
                          <li key={index}>{step}</li>
                        ))}
                      </ol>
                    )}
                    {atom.svgTemplate && (
                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                        <span className="text-[11px] text-slate-500">
                          Diễn giả: {atom.speaker}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTemplate(atom.svgTemplate!);
                            setSvgTitle(atom.title);
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-100 px-3 text-xs font-medium text-slate-700 hover:bg-slate-200"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-orange-600" />
                          Xem sơ đồ SVG
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Trình dựng Infographic SVG Thuần Xác Định (Zero-LLM)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Render trực tiếp từ Edge qua <code className="rounded bg-slate-100 px-1.5 py-0.5">/api/v1/svg/:templateId</code> với cơ chế thoát XML chống XSS.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplate(tpl.id)}
                className={`h-10 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  selectedTemplate === tpl.id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <label className="block text-xs font-medium text-slate-700" htmlFor="svg-title-input">
              Tùy biến tiêu đề sơ đồ (tùy chọn)
            </label>
            <input
              id="svg-title-input"
              type="text"
              value={svgTitle}
              onChange={(e) => setSvgTitle(e.target.value)}
              placeholder="Để trống để dùng tiêu đề mặc định..."
              className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 outline-none focus:border-orange-500"
            />
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Đường dẫn nhúng trực tiếp:</p>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-700">{svgUrl}</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 p-3 lg:col-span-8">
            <img
              src={svgUrl}
              alt="Xem trước Infographic SVG thuần xác định"
              className="h-auto w-full rounded-lg"
            />
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-orange-600" />
              <h2 className="text-lg font-semibold text-slate-900">
                Xuất Dữ Liệu Vệ Tinh (Satellite Export Engine)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Xuất đồng bộ Knowledge Graph sang Markdown Brief chuẩn GEO, SQL thuần D1 hoặc KV Bulk v2.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Chọn định dạng xuất vệ tinh"
              value={exportFormat}
              onChange={(e) =>
                setExportFormat(e.target.value as 'satellite_md' | 'sql_d1' | 'kv_bulk')
              }
              className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="satellite_md">Satellite GEO Brief (.md)</option>
              <option value="sql_d1">Cloudflare D1 SQL (.sql)</option>
              <option value="kv_bulk">Cloudflare KV Bulk v2 (.json)</option>
            </select>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleSatelliteExport()}
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
            >
              {!isAdmin && <Lock className="h-4 w-4" />}
              <span>{exporting ? 'Đang tạo gói xuất...' : 'Xuất gói vệ tinh'}</span>
            </button>
          </div>
        </div>

        {exportPreview && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                {exportPreview.filename} ({exportPreview.recordCount} bản ghi)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyExport()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Đã sao chép' : 'Sao chép'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải tệp
                </button>
              </div>
            </div>
            <pre className="mt-3 max-h-72 overflow-auto rounded-lg bg-slate-900 p-3.5 text-xs text-slate-100">
              {exportPreview.content}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
