import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { VideoSummary } from '../../core/types';
import {
  articleApi,
  type ArticleDetailPayload,
  type ArticleSummaryItem,
} from '../articleApi';
import { ArticleConfirmModal, type ArticleModalState } from './ArticleConfirmModal';
import { ArticleEditorPanel } from './ArticleEditorPanel';

interface ArticleStudioViewProps {
  videos: VideoSummary[];
  isAdmin: boolean;
  onRequireAdmin: () => void;
}

const DEFAULT_YMYL_DISCLAIMER =
  'Nội dung bài viết được tổng hợp từ nguồn video giáo dục, chỉ mang tính chất tham khảo và không thay thế cho tư vấn, chẩn đoán hoặc điều trị y khoa của bác sĩ.';

function triggerBrowserDownload(content: string, filename: string, contentType: string): void {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ArticleStudioView({
  videos,
  isAdmin,
  onRequireAdmin,
}: ArticleStudioViewProps) {
  const [articles, setArticles] = useState<ArticleSummaryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [selectedVideoId, setSelectedVideoId] = useState(videos[0]?.id ?? '');
  const [manualVideoId, setManualVideoId] = useState('');
  const [primaryKeyword, setPrimaryKeyword] = useState('');
  const [includeYmylDisclaimer, setIncludeYmylDisclaimer] = useState(true);

  const [editingDetail, setEditingDetail] = useState<ArticleDetailPayload | null>(null);
  const [previewState, setPreviewState] = useState<{ slug: string; html: string } | null>(null);
  const [modalState, setModalState] = useState<ArticleModalState | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedVideoId && videos.length > 0) {
      setSelectedVideoId(videos[0].id);
    }
  }, [videos, selectedVideoId]);

  const loadArticles = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const list = await articleApi.listArticles();
      setArticles(list);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không tải được danh sách bài viết',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  const handleBuildFromVideo = async () => {
    const targetVideoId = (manualVideoId.trim() || selectedVideoId).trim();
    if (!targetVideoId) {
      setFeedback({ kind: 'error', text: 'Vui lòng chọn hoặc nhập mã video YouTube.' });
      return;
    }

    setBusyAction('build');
    setFeedback(null);
    try {
      const created = await articleApi.createFromVideo(targetVideoId, {
        primaryKeyword: primaryKeyword.trim(),
        disclaimer: includeYmylDisclaimer ? DEFAULT_YMYL_DISCLAIMER : '',
      });
      await loadArticles();
      setEditingDetail(created);
      setFeedback({
        kind: 'success',
        text: `Đã tạo bài viết ${created.article.slug} (r${created.revision}) bằng 0 token.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể tạo bài từ video này',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusyAction('import');
    setFeedback(null);
    try {
      const text = await file.text();
      const imported = await articleApi.importArticlePackage(text);
      await loadArticles();
      setFeedback({
        kind: 'success',
        text: `Đã nhập bài ${imported.slug} (r${imported.revision}) · Điểm ${imported.audit.score}/100 · Đã đối chiếu lại trích dẫn gốc.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể nhập tệp bài viết',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenEditor = async (slug: string) => {
    setBusyAction(`edit:${slug}`);
    setFeedback(null);
    try {
      const detail = await articleApi.getArticle(slug);
      setPreviewState(null);
      setEditingDetail(detail);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không mở được trình soạn bài viết',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreview = async (slug: string) => {
    setBusyAction(`preview:${slug}`);
    setFeedback(null);
    try {
      const exported = await articleApi.exportArticleText(slug, 'html');
      setPreviewState({ slug, html: exported.content });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không tải được bản xem trước',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = async (slug: string, format: 'html' | 'md') => {
    setBusyAction(`export:${format}:${slug}`);
    setFeedback(null);
    try {
      const exported = await articleApi.exportArticleText(slug, format);
      triggerBrowserDownload(exported.content, exported.filename, exported.contentType);
      setFeedback({
        kind: 'success',
        text: `Đã tải xuống tệp ${exported.filename}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể xuất tệp bài viết',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestUpgrade = async (item: ArticleSummaryItem) => {
    setBusyAction(`upgrade:${item.slug}`);
    setFeedback(null);
    try {
      const preview = await articleApi.upgradeArticle(item.slug, true);
      setModalState({
        kind: 'upgrade',
        slug: item.slug,
        title: item.title,
        preview,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không ước tính được chi phí nâng cấp AI',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmModal = async () => {
    if (!modalState) return;
    setBusyAction('modal');
    setFeedback(null);
    try {
      if (modalState.kind === 'upgrade') {
        const result = await articleApi.upgradeArticle(modalState.slug, false);
        setModalState(null);
        await loadArticles();
        const acceptedCount = Math.max(0, result.planned.length - result.rejected.length);
        setFeedback({
          kind: 'success',
          text: `Đã nâng cấp ${acceptedCount}/${result.planned.length} mục cho ${modalState.slug} (r${result.revision}, tiêu thụ ${result.usedTokens} token).`,
        });
      } else {
        const approved = await articleApi.approveArticle(
          modalState.slug,
          modalState.revision,
        );
        setModalState(null);
        await loadArticles();
        setFeedback({
          kind: 'success',
          text: approved.audit.publishable
            ? `Đã duyệt bản r${approved.revision}. Bài viết đã mở công khai tại ${approved.publicUrl}.`
            : `Đã ghi nhận duyệt bản r${approved.revision} (vẫn còn lỗi chặn đăng cần xử lý).`,
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Thao tác không thành công',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">
          Khu vực Article Studio yêu cầu quyền Quản trị
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
          Đăng nhập tài khoản quản trị để tạo bài viết SEO/GEO 0-token từ video đã duyệt, gắn ảnh R2, kiểm định trích dẫn và xuất bản lên /bai/:slug.
        </p>
        <button
          type="button"
          onClick={onRequireAdmin}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Lock className="h-4 w-4" />
          <span>Đăng nhập Quản trị</span>
        </button>
      </div>
    );
  }

  if (editingDetail) {
    return (
      <ArticleEditorPanel
        detail={editingDetail}
        onBack={() => {
          setEditingDetail(null);
          void loadArticles();
        }}
        onSaved={(updated) => {
          setEditingDetail(updated);
          void loadArticles();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <input
        ref={importInputRef}
        type="file"
        accept=".html,.json,text/html,application/json"
        className="hidden"
        onChange={handleImportFile}
      />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Article Studio (SEO / GEO)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tạo bài chuẩn cấu trúc 0 token từ Knowledge Atoms đã duyệt, kiểm định bằng chứng tự động và xuất bản công khai tại <span className="font-mono text-slate-800">/bai/:slug</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction === 'import'}
            onClick={() => importInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {busyAction === 'import' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 text-slate-600" />
            )}
            <span>Nhập .html / .json</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadArticles()}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Đóng thông báo"
            className="text-slate-500 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Tạo bài viết mới từ Video (0 token)
          </h2>
          <span className="text-xs text-slate-500">
            Chỉ ghép các Knowledge Atom đã duyệt (approved)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <label className="block space-y-1 md:col-span-5">
            <span className="text-xs font-medium text-slate-600">Chọn video trong kho</span>
            <select
              value={selectedVideoId}
              onChange={(e) => setSelectedVideoId(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            >
              {videos.length === 0 ? (
                <option value="">Chưa có video trong kho</option>
              ) : (
                videos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.id})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="block space-y-1 md:col-span-3">
            <span className="text-xs font-medium text-slate-600">Hoặc nhập Video ID</span>
            <input
              type="text"
              value={manualVideoId}
              onChange={(e) => setManualVideoId(e.target.value)}
              placeholder="Ví dụ: ytSEO202601"
              className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-mono text-slate-900 focus:border-orange-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1 md:col-span-4">
            <span className="text-xs font-medium text-slate-600">Từ khóa chính SEO</span>
            <input
              type="text"
              value={primaryKeyword}
              onChange={(e) => setPrimaryKeyword(e.target.value)}
              placeholder="Ví dụ: tối ưu seo youtube 2026"
              className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={includeYmylDisclaimer}
              onChange={(e) => setIncludeYmylDisclaimer(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
            />
            <span>Tự động gắn tuyên bố miễn trừ trách nhiệm YMYL</span>
          </label>

          <button
            type="button"
            disabled={busyAction === 'build'}
            onClick={handleBuildFromVideo}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {busyAction === 'build' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>{busyAction === 'build' ? 'Đang lắp ghép...' : 'Tạo bài từ video'}</span>
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Danh sách bài viết ({articles.length})
          </h2>
          <span className="text-xs text-slate-500">
            Chỉ bài đạt kiểm định mới xuất hiện công khai tại /bai/:slug
          </span>
        </div>

        {loading && articles.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách bài viết...</div>
        ) : articles.length === 0 ? (
          <div className="p-8 text-center">
            <FileText className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-800">Chưa có bài viết nào</p>
            <p className="mt-1 text-xs text-slate-500">
              Chọn một video đã có Knowledge Atom được duyệt ở khung trên hoặc nhập tệp .html / .json từ AI Studio.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {articles.map((item) => (
              <div
                key={item.slug}
                className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                    {item.publishable && item.publicUrl && (
                      <a
                        href={item.publicUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>/bai/{item.slug}</span>
                      </a>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    <span className="font-mono text-slate-700">{item.slug}</span> · r{item.revision} ·{' '}
                    <span className="font-semibold text-slate-800">{item.score}/100</span> ·{' '}
                    <span
                      className={
                        item.publishable
                          ? 'font-medium text-emerald-700'
                          : 'font-medium text-amber-700'
                      }
                    >
                      {item.publishable ? 'Sẵn sàng đăng' : 'Bản nháp'}
                    </span>{' '}
                    · {item.blockingCount} lỗi chặn · {item.sectionCount} mục
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button type="button" disabled={busyAction === `edit:${item.slug}`} onClick={() => void handleOpenEditor(item.slug)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50">
                    <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                    <span>Soạn & Lỗi</span>
                  </button>
                  <button type="button" disabled={busyAction === `preview:${item.slug}`} onClick={() => void handlePreview(item.slug)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Eye className="h-3.5 w-3.5" />
                    <span>Xem trước</span>
                  </button>
                  <button type="button" disabled={busyAction === `export:html:${item.slug}`} onClick={() => void handleExport(item.slug, 'html')} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Download className="h-3.5 w-3.5" />
                    <span>HTML</span>
                  </button>
                  <button type="button" disabled={busyAction === `export:md:${item.slug}`} onClick={() => void handleExport(item.slug, 'md')} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>AI Studio</span>
                  </button>
                  <button type="button" disabled={busyAction === `upgrade:${item.slug}`} onClick={() => void handleRequestUpgrade(item)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3 text-xs font-medium text-orange-800 hover:bg-orange-100">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Nâng cấp 1 chạm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setModalState({
                        kind: 'approve',
                        slug: item.slug,
                        title: item.title,
                        revision: item.revision,
                        score: item.score,
                        blockingCount: item.blockingCount,
                      })
                    }
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Duyệt</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {previewState && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Xem trước HTML: <span className="font-mono">{previewState.slug}</span>
            </h3>
            <button
              type="button"
              onClick={() => setPreviewState(null)}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              <span>Đóng xem trước</span>
            </button>
          </div>
          <iframe
            sandbox=""
            title={`Xem trước bài viết ${previewState.slug}`}
            srcDoc={previewState.html}
            className="h-[680px] w-full rounded-lg border border-slate-200 bg-white"
          />
        </section>
      )}

      <ArticleConfirmModal
        modal={modalState}
        busy={busyAction === 'modal'}
        onClose={() => setModalState(null)}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
