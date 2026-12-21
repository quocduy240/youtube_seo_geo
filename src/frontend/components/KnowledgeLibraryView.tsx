import { useMemo } from 'react';
import { ArrowUpRight, Plus, Search } from 'lucide-react';
import type { ChannelRecord, IngestJobRecord, VideoSummary } from '../../core/types';

interface KnowledgeLibraryViewProps {
  videos: VideoSummary[];
  totalVideos: number;
  channels: ChannelRecord[];
  jobs: IngestJobRecord[];
  searchQuery: string;
  selectedCategory: string;
  loading: boolean;
  error: string | null;
  onSearchChange: (q: string) => void;
  onCategoryChange: (category: string) => void;
  onSelectVideo: (slug: string) => void;
  onGoToIngest: () => void;
}

/**
 * High-density searchable Vietnamese FTS5 video knowledge library with clean unboxed metadata.
 */
export function KnowledgeLibraryView({
  videos,
  totalVideos,
  channels,
  jobs,
  searchQuery,
  selectedCategory,
  loading,
  error,
  onSearchChange,
  onCategoryChange,
  onSelectVideo,
  onGoToIngest,
}: KnowledgeLibraryViewProps) {
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const v of videos) {
      if (v.category) set.add(v.category);
    }
    return ['all', ...Array.from(set).sort()];
  }, [videos]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Kho tri thức Video SEO &amp; GEO
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tra cứu toàn văn tiếng Việt qua Cloudflare D1 FTS5 và kiểm tra dữ liệu cấu trúc JSON-LD.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToIngest}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white transition-colors hover:bg-orange-700 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Thêm hoặc Thu thập Video
        </button>
      </div>

      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Video đã lập chỉ mục</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {totalVideos}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Kênh YouTube theo dõi</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {channels.length}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Tiến trình đồng bộ gần đây</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {jobs.length}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-xl">
          <label htmlFor="library-fts-search" className="sr-only">
            Tìm kiếm toàn văn tiếng Việt
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="library-fts-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm kiếm tiếng Việt có dấu hoặc không dấu (vd: thien dinh, cloudflare d1, json-ld)..."
            className="h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-600/20"
          />
        </div>

        <div
          className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1"
          role="group"
          aria-label="Lọc theo danh mục"
        >
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onCategoryChange(cat)}
                className={`h-9 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat === 'all' ? 'Tất cả danh mục' : cat}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between px-5 py-4">
                <div className="w-2/3 space-y-2">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                </div>
                <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-base font-semibold text-slate-900">
              Không tìm thấy bản ghi video phù hợp
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Thử đổi từ khóa tìm kiếm hoặc thu thập video YouTube đầu tiên vào Cloudflare D1.
            </p>
            <button
              type="button"
              onClick={onGoToIngest}
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
            >
              Mở trình thu thập YouTube
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                  <th className="px-5 py-3">Tiêu đề SEO &amp; Slug</th>
                  <th className="hidden px-4 py-3 md:table-cell">Danh mục / Diễn giả</th>
                  <th className="hidden px-4 py-3 text-right sm:table-cell">Ngày xuất bản</th>
                  <th className="px-5 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {videos.map((video) => (
                  <tr
                    key={video.id}
                    className="transition-colors hover:bg-slate-50/90"
                  >
                    <td className="px-5 py-3.5 align-top">
                      <button
                        type="button"
                        onClick={() => onSelectVideo(video.slug)}
                        className="text-left font-semibold text-slate-900 transition-colors hover:text-orange-700"
                      >
                        {video.seoTitle}
                      </button>
                      <p className="mt-1 line-clamp-2 max-w-2xl text-xs leading-relaxed text-slate-600">
                        {video.tldrSummary || video.title}
                      </p>
                      <p className="mt-1 font-mono text-xs text-slate-400">
                        /{video.slug}
                      </p>
                    </td>
                    <td className="hidden px-4 py-3.5 align-top md:table-cell">
                      <div className="text-xs font-medium text-slate-800">
                        {video.category || 'Chưa phân loại'}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {video.speaker || 'Không rõ diễn giả'}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3.5 text-right align-top font-mono text-xs text-slate-500 tabular-nums sm:table-cell whitespace-nowrap">
                      {(video.publishedAt || '').slice(0, 10) || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectVideo(video.slug)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-950"
                      >
                        Chi tiết
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
