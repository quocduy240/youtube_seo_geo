import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  Loader2,
  Lock,
  Network,
  Sparkles,
  Upload,
} from 'lucide-react';
import { getAuthHeaders } from '../api';

interface ResearchItem {
  id: string;
  title: string;
  filename: string;
  status: 'uploaded' | 'extracting' | 'partial' | 'extracted' | 'failed' | string;
  charCount: number;
  chunkCount: number;
  nextChunk: number;
  atomCount: number;
  unverifiedQuotes: number;
  lastError: string | null;
  updatedAt: string;
}

interface ExtractSummary {
  atomsAdded: number;
  unverifiedQuotes: number;
  remainingChunks: number;
  warning: string | null;
}

interface Props {
  isAdmin: boolean;
  onRequireAdmin: () => void;
  onOpenKnowledge: () => void;
  onOpenArticles: () => void;
  onOpenExport: () => void;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  uploaded: { label: 'Chờ tách', cls: 'bg-slate-100 text-slate-700 ring-slate-200' },
  extracting: { label: 'Đang tách', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
  partial: { label: 'Tách dở', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  extracted: { label: 'Hoàn tất', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  failed: { label: 'Lỗi tách', cls: 'bg-rose-50 text-rose-700 ring-rose-200' },
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: getAuthHeaders(init?.headers as Record<string, string> | undefined),
  });
  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
    data?: T;
    meta?: { reused?: boolean };
    error?: { message?: string };
  } | null;
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error?.message ?? `Yêu cầu thất bại (HTTP ${response.status})`);
  }
  return payload.data as T;
}

export function ResearchStudioView({
  isAdmin,
  onRequireAdmin,
  onOpenKnowledge,
  onOpenArticles,
  onOpenExport,
}: Props) {
  const [items, setItems] = useState<ResearchItem[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [filename, setFilename] = useState('pasted-report.md');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setItems(await request<ResearchItem[]>('/api/v1/research'));
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      await action();
    } catch (error) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : 'Lỗi không xác định');
    } finally {
      setBusy(false);
      setExtractingId(null);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void run(load);
  }, [isAdmin, load, run]);

  if (!isAdmin) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-orange-700">
              <FileSearch className="h-4 w-4" />
              <span>Deep Research Topic Extractor</span>
            </div>
            <h1 className="text-lg font-bold text-slate-900">
              Nạp báo cáo nghiên cứu (.md / .txt) & Tách chủ đề SEO/GEO
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              Tệp gốc được lưu riêng tư trên Cloudflare R2 (<code className="text-xs">research/…</code>). Mọi
              Knowledge Atom và Brief sinh ra đều ở trạng thái nháp kèm cảnh báo YMYL cho tới khi quản trị viên duyệt.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAdmin}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <Lock className="h-4 w-4" />
            <span>Đăng nhập quản trị để dùng Deep Research</span>
          </button>
        </div>
      </section>
    );
  }

  const upload = () =>
    run(async () => {
      const saved = await request<ResearchItem>('/api/v1/research/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, filename, title: title.trim() || undefined }),
      });
      setTitle('');
      setContent('');
      setFilename('pasted-report.md');
      setMessage(`Đã lưu báo cáo "${saved.title}" (${saved.chunkCount} đoạn sẵn sàng tách).`);
      await load();
    });

  const extract = (id: string) =>
    run(async () => {
      setExtractingId(id);
      try {
        const result = await request<ExtractSummary>(
          `/api/v1/research/${encodeURIComponent(id)}/extract`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
        );
        setMessage(
          `Thêm ${result.atomsAdded} chủ đề nháp, ${result.unverifiedQuotes} trích dẫn không khớp đã bỏ, còn ${result.remainingChunks} đoạn.${result.warning ? ` ${result.warning}` : ''}`,
        );
      } finally {
        await load();
      }
    });

  const secondaryBtn =
    'inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap';

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Nạp báo cáo Deep Research (.md, .txt)
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Tối đa 500 KB · Tự động cắt theo tiêu đề H1–H3 (≤ 5.800 ký tự/đoạn), chống trùng lặp bằng SHA-256 và lưu bảo mật trên R2.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={secondaryBtn} onClick={onOpenKnowledge}>
              <Network className="h-3.5 w-3.5" />
              <span>Duyệt trong Knowledge Graph</span>
            </button>
            <button type="button" className={secondaryBtn} onClick={onOpenArticles}>
              <FileText className="h-3.5 w-3.5" />
              <span>Mở Bài viết</span>
            </button>
            <button type="button" className={secondaryBtn} onClick={onOpenExport}>
              <Download className="h-3.5 w-3.5" />
              <span>Mở Xuất dữ liệu</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="research-title" className="block text-xs font-medium text-slate-700">
              Tiêu đề báo cáo (tuỳ chọn, mặc định lấy H1)
            </label>
            <input
              id="research-title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ví dụ: Nghiên cứu Gạo Lứt & Nhịp sinh học 2026"
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-slate-700">Chọn tệp từ máy (.md, .markdown, .txt)</span>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.markdown,.txt"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  void run(async () => {
                    setFilename(file.name);
                    setContent(await file.text());
                    setMessage(`Đã đọc tệp "${file.name}" sẵn sàng tải lên.`);
                  });
                }}
              />
              <button
                type="button"
                className={secondaryBtn}
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Chọn tệp Markdown / TXT</span>
              </button>
              <span className="truncate text-xs text-slate-500">{filename}</span>
            </div>
          </div>
        </div>

        <div className="mt-3 space-y-1">
          <label htmlFor="research-content" className="block text-xs font-medium text-slate-700">
            Nội dung báo cáo Markdown
          </label>
          <textarea
            id="research-content"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={7}
            placeholder="Hoặc dán trực tiếp nội dung báo cáo Deep Research vào đây (hỗ trợ # H1, ## H2, ### H3)..."
            className="w-full rounded-lg border border-slate-300 p-3 text-xs leading-relaxed text-slate-900 focus:border-orange-500 focus:outline-none"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {content.trim()
              ? `${content.trim().length.toLocaleString('vi-VN')} ký tự`
              : 'Chưa có nội dung báo cáo'}
          </span>
          <button
            type="button"
            disabled={busy || !content.trim()}
            onClick={() => void upload()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-orange-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-50 whitespace-nowrap"
          >
            {busy && !extractingId ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>Tải lên R2 & Chia đoạn</span>
          </button>
        </div>
      </section>

      {message && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
            isError
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {isError ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          )}
          <p className="leading-relaxed">{message}</p>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Báo cáo đã lưu ({items.length})
          </h2>
          <span className="text-xs text-slate-500">Mỗi lượt tách xử lý 3 đoạn để bảo vệ hạn mức AI</span>
        </div>

        {items.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            Chưa có báo cáo Deep Research nào. Tải lên tệp .md/.txt hoặc dán nội dung ở trên để bắt đầu.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {items.map((item) => {
              const badge = STATUS_META[item.status] ?? STATUS_META.uploaded;
              const isRunning = extractingId === item.id;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 sm:truncate">{item.title}</p>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {item.filename} · {item.nextChunk}/{item.chunkCount} đoạn · {item.atomCount} chủ đề nháp · {item.unverifiedQuotes} trích dẫn đã bỏ
                    </p>
                    {item.lastError && <p className="text-xs text-rose-600">{item.lastError}</p>}
                  </div>
                  {item.nextChunk < item.chunkCount ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void extract(item.id)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{item.nextChunk === 0 ? 'Tách chủ đề SEO/GEO' : 'Tách tiếp'}</span>
                    </button>
                  ) : (
                    <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-50 px-3 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Đã tách đủ đoạn</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
