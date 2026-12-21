import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { UpgradeResult } from '../../use-cases/upgradeArticle';

export type ArticleModalState =
  | {
      kind: 'upgrade';
      slug: string;
      title: string;
      preview: UpgradeResult;
    }
  | {
      kind: 'approve';
      slug: string;
      title: string;
      revision: number;
      score: number;
      blockingCount: number;
    };

interface ArticleConfirmModalProps {
  modal: ArticleModalState | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ArticleConfirmModal({
  modal,
  busy,
  onClose,
  onConfirm,
}: ArticleConfirmModalProps) {
  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, busy, onClose]);

  if (!modal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="article-confirm-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {modal.kind === 'upgrade' ? (
              <Sparkles className="h-5 w-5 text-orange-600 shrink-0" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
            )}
            <h3
              id="article-confirm-title"
              className="text-base font-semibold text-slate-900"
            >
              {modal.kind === 'upgrade'
                ? 'Xác nhận nâng cấp bài viết bằng AI'
                : `Xác nhận duyệt phiên bản r${modal.revision}`}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm font-medium text-slate-800">{modal.title}</p>

        {modal.kind === 'upgrade' ? (
          <div className="mt-4 space-y-3 text-sm text-slate-600">
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
              <div>
                <div className="text-xs text-slate-500">Mục nâng cấp</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {modal.preview.planned.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Hoãn lại</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {modal.preview.deferred.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Ước tính tối đa</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {modal.preview.estimatedTokens.toLocaleString('vi-VN')} tok
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Hệ thống tự động kiểm tra lại số liệu sau khi AI viết. Các phần có số liệu không nằm trong trích dẫn gốc sẽ bị loại bỏ và giữ nguyên bản gốc an toàn.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3 text-sm text-slate-600">
            <p className="text-xs leading-relaxed text-slate-600">
              Phiên bản hiện tại: <span className="font-mono font-semibold text-slate-900">r{modal.revision}</span> · Điểm kiểm định:{' '}
              <span className="font-semibold text-slate-900 tabular-nums">{modal.score}/100</span>.
            </p>
            {modal.blockingCount > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Bài viết vẫn còn {modal.blockingCount} lỗi chặn đăng (ví dụ số liệu chưa kiểm chứng hoặc thiếu miễn trừ). Cần xử lý trong mục Soạn & Lỗi trước khi xuất bản công khai.
                </span>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-500">
                Sau khi duyệt, bài viết đạt trạng thái sẵn sàng đăng và sẽ tự động xuất hiện công khai tại đường dẫn{' '}
                <span className="font-mono text-slate-800">/bai/{modal.slug}</span> cùng <span className="font-mono text-slate-800">/sitemap.xml</span>.
              </p>
            )}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy || (modal.kind === 'upgrade' && modal.preview.planned.length === 0)}
            onClick={onConfirm}
            className="h-10 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {busy
              ? 'Đang xử lý...'
              : modal.kind === 'upgrade'
                ? 'Chạy nâng cấp ngay'
                : `Duyệt bản r${modal.revision}`}
          </button>
        </div>
      </div>
    </div>
  );
}
