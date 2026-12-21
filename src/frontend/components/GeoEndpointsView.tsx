import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { apiClient } from '../api';

type GeoTab = '/llms.txt' | '/llms-full.txt' | '/sitemap.xml' | '/robots.txt';

/**
 * Live preview console for GEO AI Search endpoints (/llms.txt, /llms-full.txt, /sitemap.xml, /robots.txt)
 * alongside provisioned Cloudflare ytseogep binding details.
 */
export function GeoEndpointsView() {
  const [activeTab, setActiveTab] = useState<GeoTab>('/llms.txt');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadEndpoint = async (path: GeoTab) => {
    setLoading(true);
    setError(null);
    try {
      const text = await apiClient.fetchTextEndpoint(path);
      setContent(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Không thể tải ${path}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEndpoint(activeTab);
  }, [activeTab]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          GEO Endpoints &amp; Hạ tầng Cloudflare
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Kiểm tra trực tiếp phản hồi /llms.txt, /sitemap.xml, /robots.txt phục vụ AI Search và cấu hình Edge Cache cho dự án ytseogep.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Cloudflare Worker</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900">ytseogep</p>
          <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
            https://ytgeo.duyvo.win
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">D1 Database (DB)</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900">ytseogep-db</p>
          <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
            950d3dab-6480-4bd6-872d-691fb071619b
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">KV Edge Cache (KV)</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900">Namespace KV</p>
          <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
            f710677bd02b4264a60328e713cd0f8c
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">R2 Object Storage (R2)</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900">ytseogep-r2</p>
          <p className="mt-0.5 text-xs text-slate-500">Smart Placement · PoP Cache · R2</p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
            {(
              ['/llms.txt', '/llms-full.txt', '/sitemap.xml', '/robots.txt'] as GeoTab[]
            ).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className={`h-9 rounded-md px-3 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadEndpoint(activeTab)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!content}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Đã sao chép
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Sao chép nội dung
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-5">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          ) : (
            <pre className="max-h-[480px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {loading ? 'Đang tải dữ liệu GEO...' : content}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
