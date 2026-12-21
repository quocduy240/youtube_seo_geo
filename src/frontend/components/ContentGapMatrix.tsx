import { AlertTriangle, Grid3X3 } from 'lucide-react';
import type { ContentGapRow } from '../../core/geoTypes';

interface ContentGapMatrixProps {
  rows: ContentGapRow[];
  loading: boolean;
}

const STAGES: Array<{
  key: keyof ContentGapRow['counts'];
  label: string;
  shortLabel: string;
}> = [
  { key: 'unaware', label: 'Nhận thức (Unaware)', shortLabel: 'Unaware' },
  { key: 'problem_aware', label: 'Hiểu vấn đề (Problem)', shortLabel: 'Problem' },
  { key: 'solution_aware', label: 'So sánh giải pháp (Solution)', shortLabel: 'Solution' },
  { key: 'product_aware', label: 'Hành động (Product)', shortLabel: 'Product' },
];

export default function ContentGapMatrix({ rows, loading }: ContentGapMatrixProps) {
  const totalGaps = rows.reduce((sum, row) => sum + row.missingStages.length, 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Grid3X3 className="h-4 w-4 text-orange-600" />
            <h2 className="text-lg font-semibold text-slate-900">
              Ma trận Lỗ hổng Tri thức (Content Gap Heatmap)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Thống kê Zero-LLM số lượng Knowledge Atoms theo từng Thực thể × 4 tầng nhận thức để ưu tiên sản xuất nội dung còn thiếu.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>{totalGaps} ô lỗ hổng cần bổ sung</span>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 h-36 animate-pulse rounded-xl bg-slate-100" />
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Chưa có dữ liệu thực thể để phân tích ma trận.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2.5 font-semibold">Thực thể chuẩn hóa</th>
                {STAGES.map((stage) => (
                  <th key={stage.key} className="px-3 py-2.5 text-center font-semibold">
                    <span className="hidden md:inline">{stage.label}</span>
                    <span className="md:hidden">{stage.shortLabel}</span>
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right font-semibold">Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.entityId} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{row.canonicalName}</div>
                    <div className="font-mono text-[11px] text-slate-500">{row.entitySlug}</div>
                  </td>
                  {STAGES.map((stage) => {
                    const count = row.counts[stage.key];
                    const isGap = count === 0;
                    return (
                      <td key={stage.key} className="px-2 py-2.5 text-center">
                        <span
                          className={`inline-flex min-w-[44px] items-center justify-center rounded-lg px-2.5 py-1.5 font-semibold ${
                            isGap
                              ? 'border border-amber-300 bg-amber-50 text-amber-800'
                              : count >= 2
                                ? 'bg-emerald-600 text-white'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isGap ? '0 (Thiếu)' : count}
                        </span>
                      </td>
                    );
                  })}
                  <td className="px-3 py-3 text-right font-bold text-slate-900">
                    {row.totalAtoms}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
