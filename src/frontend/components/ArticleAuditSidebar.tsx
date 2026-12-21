import type { AuditIssue, AuditReport } from '../../domain/article/ArticleAuditor';

const OWNER_LABELS: Record<AuditIssue['fix'], string> = {
  code: 'Tự sửa bằng mã',
  ai: 'Cần AI hoặc viết thêm',
  human: 'Biên tập viên xử lý',
};

interface ArticleAuditSidebarProps {
  audit: AuditReport;
  onJumpToSection: (sectionId?: string) => void;
}

export function ArticleAuditSidebar({
  audit,
  onJumpToSection,
}: ArticleAuditSidebarProps) {
  const blockingIssues = audit.issues.filter((issue) => issue.blocking);
  const advisoryIssues = audit.issues.filter((issue) => !issue.blocking);

  return (
    <aside className="space-y-4">
      <div className="sticky top-20 space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-slate-900">Báo cáo kiểm định chi tiết</h3>
          <span className="text-lg font-bold text-slate-900 tabular-nums">{audit.score}/100</span>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-700">
            Lỗi chặn đăng ({blockingIssues.length})
          </div>
          {blockingIssues.length === 0 ? (
            <p className="text-xs text-emerald-700">
              Không có lỗi chặn đăng. Bài viết sẵn sàng xuất bản công khai.
            </p>
          ) : (
            <ul className="space-y-2">
              {blockingIssues.map((issue, idx) => (
                <li
                  key={`block-${issue.code}-${idx}`}
                  className="rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 text-xs text-rose-950"
                >
                  <div className="font-medium">{issue.message}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-rose-700">
                    <span>{OWNER_LABELS[issue.fix]}</span>
                    {issue.sectionId && (
                      <button
                        type="button"
                        onClick={() => onJumpToSection(issue.sectionId)}
                        className="font-mono underline underline-offset-2 hover:text-rose-900"
                      >
                        Đi tới {issue.sectionId}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-2.5 border-t border-slate-100 pt-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Đề xuất cải thiện ({advisoryIssues.length})
          </div>
          {advisoryIssues.length === 0 ? (
            <p className="text-xs text-slate-500">Tất cả chỉ số gợi ý đều đạt chuẩn.</p>
          ) : (
            <ul className="space-y-2">
              {advisoryIssues.map((issue, idx) => (
                <li
                  key={`adv-${issue.code}-${idx}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800"
                >
                  <div>{issue.message}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{OWNER_LABELS[issue.fix]}</span>
                    {issue.sectionId && (
                      <button
                        type="button"
                        onClick={() => onJumpToSection(issue.sectionId)}
                        className="font-mono text-orange-700 underline underline-offset-2"
                      >
                        Đi tới {issue.sectionId}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
