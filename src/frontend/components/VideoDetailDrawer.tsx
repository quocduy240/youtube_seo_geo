import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { VideoRecord } from '../../core/types';
import { apiClient } from '../api';
import { compilerApi } from '../compilerApi';

interface VideoDetailDrawerProps {
  slug: string | null;
  isAdmin: boolean;
  onClose: () => void;
  onRequireAdmin: () => void;
  onChanged: () => void;
}

/**
 * Slide-over detail drawer inspecting SEO Title, Meta Description, TL;DR, Timeline,
 * FAQ, Schema.org VideoObject+FAQPage JSON-LD, inline edit, R2 cover upload, and AI enrichment.
 */
export function VideoDetailDrawer({
  slug,
  isAdmin,
  onClose,
  onRequireAdmin,
  onChanged,
}: VideoDetailDrawerProps) {
  const [video, setVideo] = useState<VideoRecord | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [transcriptNotice, setTranscriptNotice] = useState<string | null>(null);
  const [copiedJsonLd, setCopiedJsonLd] = useState(false);

  const [seoTitle, setSeoTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [speaker, setSpeaker] = useState('');
  const [category, setCategory] = useState('');
  const [tldrSummary, setTldrSummary] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');

  useEffect(() => {
    if (!slug) {
      setVideo(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEditing(false);
    setConfirmDelete(false);

    apiClient
      .getVideoBySlug(slug)
      .then(({ video: loaded, cached }) => {
        if (cancelled) return;
        setVideo(loaded);
        setFromCache(cached);
        setSeoTitle(loaded.seoTitle);
        setMetaDescription(loaded.metaDescription ?? '');
        setSpeaker(loaded.speaker ?? '');
        setCategory(loaded.category ?? '');
        setTldrSummary(loaded.tldrSummary ?? '');
        setKeywordsText(loaded.keywords.join(', '));
        setThumbnailUrl(loaded.thumbnailUrl ?? '');
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Không tải được chi tiết video');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!slug) {
    return null;
  }

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!video) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }

    setBusyAction('save');
    setError(null);
    try {
      const updated = await apiClient.updateVideo(video.id, {
        seoTitle: seoTitle.trim(),
        metaDescription: metaDescription.trim(),
        speaker: speaker.trim() || null,
        category: category.trim() || null,
        tldrSummary: tldrSummary.trim() || null,
        thumbnailUrl: thumbnailUrl.trim() || null,
        keywords: keywordsText
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      setVideo(updated);
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu cập nhật thất bại');
    } finally {
      setBusyAction(null);
    }
  };

  const handleThumbnailUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }

    setBusyAction('upload');
    setError(null);
    try {
      const uploaded = await apiClient.uploadToR2(file);
      setThumbnailUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải ảnh lên R2 thất bại');
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleTranscriptUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !video) return;
    if (!isAdmin) return onRequireAdmin();
    setBusyAction('transcript');
    setError(null);
    setTranscriptNotice(null);
    try {
      const res = await compilerApi.uploadVideoTranscript(video.id, file);
      setTranscriptNotice(
        `Đã lưu phụ đề thủ công lên R2 (${res.r2TranscriptKey}, ${res.characterCount} ký tự) và đưa vào hàng đợi tự làm giàu.`,
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải phụ đề lên R2 thất bại');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnrichAi = async () => {
    if (!video) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setBusyAction('enrich');
    setError(null);
    try {
      const updated = await apiClient.enrichVideoWithAi(video.id);
      setVideo(updated);
      setSeoTitle(updated.seoTitle);
      setMetaDescription(updated.metaDescription ?? '');
      setTldrSummary(updated.tldrSummary ?? '');
      setKeywordsText(updated.keywords.join(', '));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể chạy Gemini SEO/GEO');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    if (!video) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setBusyAction('delete');
    setError(null);
    try {
      await apiClient.deleteVideo(video.id);
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xóa video thất bại');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyJsonLd = async () => {
    if (!video?.schemaJsonLd) return;
    await navigator.clipboard.writeText(JSON.stringify(video.schemaJsonLd, null, 2));
    setCopiedJsonLd(true);
    setTimeout(() => setCopiedJsonLd(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết tri thức SEO và GEO"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {video ? video.seoTitle : 'Chi tiết video'}
            </h2>
            {video && (
              <p className="mt-0.5 truncate font-mono text-xs text-slate-500">
                /{video.slug} · {fromCache ? 'KV Edge Cache' : 'D1 Database'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết video"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && (
            <div className="space-y-4">
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" />
              <div className="h-20 w-full animate-pulse rounded bg-slate-100" />
              <div className="h-40 w-full animate-pulse rounded bg-slate-100" />
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {!loading && video && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>{video.category || 'Chưa phân loại'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{video.speaker || 'Chưa rõ diễn giả'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {(video.publishedAt || video.createdAt).slice(0, 10)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/video/${encodeURIComponent(video.slug)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Trang SEO/SSR
                  </a>
                  <a
                    href={video.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    YouTube
                  </a>
                  <button
                    type="button"
                    onClick={() => (isAdmin ? setEditing((prev) => !prev) : onRequireAdmin())}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {editing ? 'Xem chỉ đọc' : 'Chỉnh sửa'}
                  </button>
                  <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5" />
                    {busyAction === 'transcript' ? 'Đang tải phụ đề...' : 'Nạp .srt/.vtt'}
                    <input
                      type="file"
                      accept=".srt,.vtt,.txt"
                      onChange={handleTranscriptUpload}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleEnrichAi}
                    disabled={busyAction !== null}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {busyAction === 'enrich' ? 'Đang chạy Gemini...' : 'Tối ưu AI'}
                  </button>
                </div>
              </div>

              {transcriptNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                  {transcriptNotice}
                </div>
              )}

              {video.thumbnailUrl && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                  <img
                    src={video.thumbnailUrl}
                    alt={video.seoTitle}
                    referrerPolicy="no-referrer"
                    className="h-48 w-full object-cover"
                  />
                </div>
              )}

              {editing ? (
                <form onSubmit={handleSaveEdit} className="space-y-4">
                  <div>
                    <label htmlFor="edit-seo-title" className="block text-xs font-medium text-slate-700">
                      SEO Title ({seoTitle.length}/65 ký tự)
                    </label>
                    <input
                      id="edit-seo-title"
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      maxLength={80}
                      className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-meta-desc" className="block text-xs font-medium text-slate-700">
                      Meta Description ({metaDescription.length}/160 ký tự)
                    </label>
                    <textarea
                      id="edit-meta-desc"
                      rows={3}
                      value={metaDescription}
                      onChange={(e) => setMetaDescription(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="edit-speaker" className="block text-xs font-medium text-slate-700">
                        Diễn giả / Kênh
                      </label>
                      <input
                        id="edit-speaker"
                        value={speaker}
                        onChange={(e) => setSpeaker(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-category" className="block text-xs font-medium text-slate-700">
                        Danh mục
                      </label>
                      <input
                        id="edit-category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="edit-tldr" className="block text-xs font-medium text-slate-700">
                      TL;DR Summary (GEO cho AI trích dẫn)
                    </label>
                    <textarea
                      id="edit-tldr"
                      rows={3}
                      value={tldrSummary}
                      onChange={(e) => setTldrSummary(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-keywords" className="block text-xs font-medium text-slate-700">
                      Từ khóa (phân tách bởi dấu phẩy)
                    </label>
                    <input
                      id="edit-keywords"
                      value={keywordsText}
                      onChange={(e) => setKeywordsText(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-orange-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-thumb" className="block text-xs font-medium text-slate-700">
                      Ảnh bìa (URL hoặc tải trực tiếp lên Cloudflare R2)
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="edit-thumb"
                        value={thumbnailUrl}
                        onChange={(e) => setThumbnailUrl(e.target.value)}
                        placeholder="/api/files/uploads/..."
                        className="h-11 flex-1 rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-orange-600 focus:outline-none"
                      />
                      <label className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                        <Upload className="h-4 w-4" />
                        {busyAction === 'upload' ? 'Đang tải...' : 'Upload R2'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleThumbnailUpload}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="h-11 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction !== null}
                      className="h-11 rounded-lg bg-orange-600 px-5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
                    >
                      {busyAction === 'save' ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <section className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-500">
                      Tóm tắt GEO (AI Citation TL;DR)
                    </h3>
                    <p className="text-sm leading-relaxed text-slate-800">
                      {video.tldrSummary || video.metaDescription || 'Chưa có tóm tắt.'}
                    </p>
                  </section>

                  <section className="space-y-1.5 border-t border-slate-200 pt-4">
                    <h3 className="text-xs font-semibold text-slate-500">Meta Description</h3>
                    <p className="text-sm text-slate-700">
                      {video.metaDescription || 'Chưa thiết lập.'}
                    </p>
                  </section>

                  {video.timeline.length > 0 && (
                    <section className="space-y-2 border-t border-slate-200 pt-4">
                      <h3 className="text-xs font-semibold text-slate-500">
                        Mục lục thời gian ({video.timeline.length} mốc)
                      </h3>
                      <ul className="divide-y divide-slate-100">
                        {video.timeline.map((item, idx) => (
                          <li key={`${item.time}-${idx}`} className="flex items-baseline gap-4 py-2 text-sm">
                            <span className="w-16 shrink-0 font-mono text-xs font-medium text-orange-700 tabular-nums">
                              {item.time}
                            </span>
                            <span className="text-slate-800">{item.topic}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {video.keyTakeaways.length > 0 && (
                    <section className="space-y-2 border-t border-slate-200 pt-4">
                      <h3 className="text-xs font-semibold text-slate-500">Điểm chính cần nhớ</h3>
                      <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
                        {video.keyTakeaways.map((point, idx) => (
                          <li key={idx}>{point}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {video.faq.length > 0 && (
                    <section className="space-y-3 border-t border-slate-200 pt-4">
                      <h3 className="text-xs font-semibold text-slate-500">
                        Câu hỏi thường gặp (FAQPage Schema)
                      </h3>
                      <div className="space-y-3">
                        {video.faq.map((qa, idx) => (
                          <div key={idx} className="space-y-1">
                            <p className="text-sm font-semibold text-slate-900">{qa.q}</p>
                            <p className="text-sm leading-relaxed text-slate-600">{qa.a}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {video.keywords.length > 0 && (
                    <section className="space-y-1.5 border-t border-slate-200 pt-4">
                      <h3 className="text-xs font-semibold text-slate-500">Từ khóa mục tiêu</h3>
                      <p className="text-sm text-slate-700">{video.keywords.join(' · ')}</p>
                    </section>
                  )}

                  {video.schemaJsonLd && (
                    <section className="space-y-2 border-t border-slate-200 pt-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-slate-500">
                          JSON-LD (VideoObject + FAQPage)
                        </h3>
                        <button
                          type="button"
                          onClick={handleCopyJsonLd}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {copiedJsonLd ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-700" />
                              Đã sao chép
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Sao chép JSON-LD
                            </>
                          )}
                        </button>
                      </div>
                      <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                        {JSON.stringify(video.schemaJsonLd, null, 2)}
                      </pre>
                    </section>
                  )}

                  <section className="flex items-center justify-between border-t border-slate-200 pt-4">
                    <div className="font-mono text-xs text-slate-500">
                      ID: {video.id}
                      {video.r2RawKey ? ` · R2: ${video.r2RawKey}` : ''}
                    </div>
                    {confirmDelete ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="h-10 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={handleDelete}
                          disabled={busyAction !== null}
                          className="h-10 rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
                        >
                          {busyAction === 'delete' ? 'Đang xóa...' : 'Xác nhận xóa'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (isAdmin ? setConfirmDelete(true) : onRequireAdmin())}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa bản ghi
                      </button>
                    )}
                  </section>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
