import { useState, type ChangeEvent, type FormEvent } from 'react';
import { CheckCircle2, CloudUpload, Play, Youtube } from 'lucide-react';
import type { ChannelRecord, IngestJobRecord } from '../../core/types';
import { apiClient } from '../api';

interface IngestStudioViewProps {
  isAdmin: boolean;
  channels: ChannelRecord[];
  jobs: IngestJobRecord[];
  onRequireAdmin: () => void;
  onDataUpdated: () => void;
}

/**
 * Dual-mode YouTube ingestion & manual entry studio with direct Cloudflare R2 asset upload.
 */
export function IngestStudioView({
  isAdmin,
  channels,
  jobs,
  onRequireAdmin,
  onDataUpdated,
}: IngestStudioViewProps) {
  const [mode, setMode] = useState<'youtube' | 'manual'>('youtube');

  const [youtubeInputUrl, setYoutubeInputUrl] = useState('');
  const [maxVideos, setMaxVideos] = useState(5);
  const [enrichWithAi, setEnrichWithAi] = useState(false);

  const [title, setTitle] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [category, setCategory] = useState('Cloudflare Edge');
  const [tldrSummary, setTldrSummary] = useState('');
  const [keywords, setKeywords] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleIngestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!youtubeInputUrl.trim()) {
      setError('Vui lòng nhập URL kênh, /streams, playlist hoặc video YouTube.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const result = await apiClient.ingestYouTubeUrl({
        url: youtubeInputUrl.trim(),
        maxVideos,
        enrichWithAi,
      });
      setSuccessMsg(
        `Đã xử lý xong tiến trình ${result.job.id}: ${result.videos.length}/${result.job.totalVideos} video đã lưu vào D1 & R2.`,
      );
      setYoutubeInputUrl('');
      onDataUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thu thập YouTube thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!title.trim() || !youtubeUrl.trim()) {
      setError('Vui lòng nhập tiêu đề video và liên kết YouTube.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const created = await apiClient.createVideo({
        title: title.trim(),
        youtubeUrl: youtubeUrl.trim(),
        speaker: speaker.trim() || undefined,
        category: category.trim() || undefined,
        tldrSummary: tldrSummary.trim() || undefined,
        thumbnailUrl: thumbnailUrl.trim() || undefined,
        keywords: keywords
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      setSuccessMsg(`Đã lưu "${created.seoTitle}" với slug /${created.slug} và JSON-LD tự động.`);
      setTitle('');
      setYoutubeUrl('');
      setSpeaker('');
      setTldrSummary('');
      setKeywords('');
      setThumbnailUrl('');
      onDataUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo bản ghi video');
    } finally {
      setSubmitting(false);
    }
  };

  const handleR2Upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const res = await apiClient.uploadToR2(file);
      setThumbnailUrl(res.url);
      setSuccessMsg(`Đã tải ảnh lên R2 (${res.key}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải ảnh lên R2 thất bại');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Thu thập YouTube &amp; Nhập tri thức
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Hỗ trợ kênh (@handle), tab /streams, playlist, video lẻ và tải ảnh bìa trực tiếp lên Cloudflare R2.
        </p>
      </div>

      {!isAdmin && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-amber-900">
            Chế độ chỉ đọc. Mở khóa quyền Quản trị (Admin Token) để chạy thu thập YouTube, thêm video hoặc tải tệp lên R2.
          </p>
          <button
            type="button"
            onClick={onRequireAdmin}
            className="h-10 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Mở khóa Quản trị
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div
            className="inline-flex rounded-lg bg-slate-100 p-1"
            role="tablist"
            aria-label="Chế độ nhập dữ liệu"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'youtube'}
              onClick={() => {
                setMode('youtube');
                setError(null);
              }}
              className={`h-9 rounded-md px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'youtube'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Thu thập từ URL YouTube
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              onClick={() => {
                setMode('manual');
                setError(null);
              }}
              className={`h-9 rounded-md px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'manual'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Thêm bản ghi thủ công + Upload R2
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'youtube' ? (
            <form onSubmit={handleIngestSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="yt-ingest-url" className="block text-sm font-medium text-slate-700">
                  Liên kết YouTube (Kênh, /streams, Playlist hoặc Video)
                </label>
                <div className="relative mt-1.5">
                  <Youtube className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="yt-ingest-url"
                    type="url"
                    value={youtubeInputUrl}
                    onChange={(e) => setYoutubeInputUrl(e.target.value)}
                    placeholder="https://www.youtube.com/@handle/streams hoặc https://youtu.be/..."
                    className="h-11 w-full rounded-lg border border-slate-300 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-600/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="yt-max-videos" className="block text-sm font-medium text-slate-700">
                    Số video tối đa mỗi đợt
                  </label>
                  <input
                    id="yt-max-videos"
                    type="number"
                    min={1}
                    max={30}
                    value={maxVideos}
                    onChange={(e) => setMaxVideos(Number(e.target.value) || 5)}
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-sm text-slate-900 tabular-nums focus:border-orange-600 focus:outline-none"
                  />
                </div>

                <div className="flex items-end">
                  <label className="flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3.5 text-sm text-slate-700 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={enrichWithAi}
                      onChange={(e) => setEnrichWithAi(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-orange-600"
                    />
                    <span>Tối ưu SEO/GEO bằng Gemini AI</span>
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-orange-600 px-5 text-sm font-medium text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
              >
                <Play className="h-4 w-4" />
                {submitting ? 'Đang thu thập & lập chỉ mục...' : 'Bắt đầu thu thập'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleManualSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="manual-title" className="block text-sm font-medium text-slate-700">
                  Tiêu đề video
                </label>
                <input
                  id="manual-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ví dụ: Hướng dẫn cấu hình Cloudflare D1 FTS5 cho web tiếng Việt"
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="manual-yt-url" className="block text-sm font-medium text-slate-700">
                  URL YouTube gốc
                </label>
                <input
                  id="manual-yt-url"
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 font-mono text-xs text-slate-900 focus:border-orange-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="manual-speaker" className="block text-sm font-medium text-slate-700">
                    Diễn giả / Kênh
                  </label>
                  <input
                    id="manual-speaker"
                    value={speaker}
                    onChange={(e) => setSpeaker(e.target.value)}
                    placeholder="Kỹ sư Quốc Duy"
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="manual-category" className="block text-sm font-medium text-slate-700">
                    Danh mục
                  </label>
                  <input
                    id="manual-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="manual-tldr" className="block text-sm font-medium text-slate-700">
                  Tóm tắt 2 câu cho AI trích dẫn (TL;DR GEO)
                </label>
                <textarea
                  id="manual-tldr"
                  rows={3}
                  value={tldrSummary}
                  onChange={(e) => setTldrSummary(e.target.value)}
                  placeholder="Tóm tắt ngắn gọn giá trị cốt lõi của video..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="manual-keywords" className="block text-sm font-medium text-slate-700">
                  Từ khóa SEO (phân tách bởi dấu phẩy)
                </label>
                <input
                  id="manual-keywords"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="cloudflare d1, seo geo, youtube knowledge"
                  className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="manual-thumb" className="block text-sm font-medium text-slate-700">
                  Ảnh bìa (Cloudflare R2 Bucket: ytseogep-r2)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="manual-thumb"
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                    placeholder="Tự động điền sau khi tải lên R2 hoặc dán URL..."
                    className="h-11 flex-1 rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-orange-600 focus:outline-none"
                  />
                  <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                    <CloudUpload className="h-4 w-4" />
                    {uploading ? 'Đang tải...' : 'Tải lên R2'}
                    <input
                      type="file"
                      accept="image/*,.pdf,.txt"
                      onChange={handleR2Upload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-orange-600 px-5 text-sm font-medium text-white transition-colors hover:bg-orange-700 disabled:opacity-60"
              >
                {submitting ? 'Đang lưu vào D1...' : 'Lưu bản ghi SEO/GEO'}
              </button>
            </form>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              Kênh tự động đồng bộ (Cron 02:00 UTC)
            </h2>
            {channels.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">Chưa có kênh YouTube nào được đăng ký.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {channels.map((ch) => (
                  <li key={ch.id} className="py-3">
                    <p className="text-sm font-medium text-slate-900">{ch.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{ch.handle}</span>
                      {' · '}
                      <span>{ch.autoSync ? 'Tự đồng bộ' : 'Thủ công'}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Lịch sử tiến trình thu thập</h2>
            {jobs.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">Chưa có tiến trình thu thập nào.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {jobs.slice(0, 6).map((job) => (
                  <li key={job.id} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-slate-800">
                        {job.id}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          job.status === 'completed'
                            ? 'text-emerald-700'
                            : job.status === 'failed'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {job.status === 'completed'
                          ? 'Hoàn tất'
                          : job.status === 'failed'
                            ? 'Lỗi'
                            : 'Đang chạy'}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">{job.targetUrl}</p>
                    <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                      {job.processedVideos}/{job.totalVideos} video · {job.inputType}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
