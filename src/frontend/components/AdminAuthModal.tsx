import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { apiClient, type AuthStatusInfo } from '../api';

interface AdminAuthModalProps {
  open: boolean;
  authStatus: AuthStatusInfo | null;
  onClose: () => void;
  onAuthenticated: (email: string) => void;
}

/**
 * Modal for unlocking Admin write operations (Ingest, CRUD, AI Enrich, Export, R2 Upload).
 * Supports both pre-configured ADMIN_TOKEN verification and first-run preview claim.
 */
export function AdminAuthModal({
  open,
  authStatus,
  onClose,
  onAuthenticated,
}: AdminAuthModalProps) {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const isFirstRunSetup = authStatus !== null && !authStatus.initialized;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError('Vui lòng nhập Admin Token.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = isFirstRunSetup
        ? await apiClient.setupAdminToken(trimmed)
        : await apiClient.verifyAdminToken(trimmed);
      setToken('');
      onAuthenticated(result.adminEmail);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực thất bại');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
              {isFirstRunSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="admin-auth-title" className="text-base font-semibold text-slate-900">
                {isFirstRunSetup ? 'Thiết lập Admin Token (Preview)' : 'Đăng nhập Quản trị (Admin)'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Quyền khóa riêng cho {authStatus?.adminEmail ?? 'quocduy240@gmail.com'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại quản trị"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {isFirstRunSetup
            ? 'Môi trường preview chưa gắn biến ADMIN_TOKEN. Đặt một mã khóa tạm tối thiểu 6 ký tự cho phiên làm việc này (khi deploy Cloudflare hãy chạy wrangler secret put ADMIN_TOKEN).'
            : 'Nhập ADMIN_TOKEN đã cấu hình trên Cloudflare Worker để mở khóa tính năng thu thập YouTube, chỉnh sửa kho tri thức, xuất dữ liệu và tải tệp lên R2.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="admin-token-input"
              className="block text-sm font-medium text-slate-700"
            >
              {isFirstRunSetup ? 'Tạo Admin Token cho phiên này' : 'Admin Token'}
            </label>
            <input
              id="admin-token-input"
              type="password"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={isFirstRunSetup ? 'Ví dụ: ytseogep-admin-2026' : 'Nhập mã Bearer Admin Token'}
              className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-600/20"
            />
          </div>

          {error && (
            <p className="text-sm font-medium text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={loading}
              className="h-11 rounded-lg bg-orange-600 px-5 text-sm font-medium text-white transition-colors hover:bg-orange-700 disabled:opacity-60 whitespace-nowrap"
            >
              {loading
                ? 'Đang xác thực...'
                : isFirstRunSetup
                  ? 'Thiết lập & Mở khóa'
                  : 'Xác thực Admin'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
