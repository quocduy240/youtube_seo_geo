import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import type { AuditReport } from '../../domain/article/ArticleAuditor';
import type { Article, ArticleImage } from '../../domain/article/article.types';
import type { ArticleDetailPayload } from '../articleApi';
import { articleApi } from '../articleApi';
import { ArticleAuditSidebar } from './ArticleAuditSidebar';

interface EditableSectionState {
  id: string;
  heading: string;
  answer: string;
  paragraphsText: string;
  stepsText: string;
  images: ArticleImage[];
  claimIds: string[];
}

interface ArticleEditorPanelProps {
  detail: ArticleDetailPayload;
  onBack: () => void;
  onSaved: (updated: ArticleDetailPayload) => void;
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function toEditableSections(article: Article): EditableSectionState[] {
  return article.sections.map((section) => ({
    id: section.id,
    heading: section.heading,
    answer: section.answer,
    paragraphsText: section.paragraphs.join('\n\n'),
    stepsText: section.steps.join('\n'),
    images: section.images.map((img) => ({ ...img })),
    claimIds: section.claimIds,
  }));
}

export function ArticleEditorPanel({
  detail,
  onBack,
  onSaved,
}: ArticleEditorPanelProps) {
  const [title, setTitle] = useState(detail.article.title);
  const [primaryKeyword, setPrimaryKeyword] = useState(detail.article.primaryKeyword);
  const [metaDescription, setMetaDescription] = useState(detail.article.metaDescription);
  const [author, setAuthor] = useState(detail.article.author);
  const [disclaimer, setDisclaimer] = useState(detail.article.disclaimer);
  const [sections, setSections] = useState<EditableSectionState[]>(() =>
    toEditableSections(detail.article),
  );
  const [revision, setRevision] = useState(detail.revision);
  const [audit, setAudit] = useState<AuditReport>(detail.audit);
  const [publicUrl, setPublicUrl] = useState<string | null>(detail.publicUrl);

  const [saving, setSaving] = useState(false);
  const [uploadingSectionId, setUploadingSectionId] = useState<string | null>(null);
  const [activeSectionHighlight, setActiveSectionHighlight] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadSectionRef = useRef<string | null>(null);

  const claimById = new Map(detail.article.claims.map((claim) => [claim.id, claim]));
  const blockingIssues = audit.issues.filter((issue) => issue.blocking);

  const updateSection = (
    sectionId: string,
    updater: (prev: EditableSectionState) => EditableSectionState,
  ) => {
    setSections((prev) =>
      prev.map((sec) => (sec.id === sectionId ? updater(sec) : sec)),
    );
  };

  const triggerImageUpload = (sectionId: string) => {
    pendingUploadSectionRef.current = sectionId;
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const sectionId = pendingUploadSectionRef.current;
    if (!file || !sectionId) return;

    setUploadingSectionId(sectionId);
    setFeedback(null);
    try {
      const uploaded = await articleApi.uploadArticleImage(file);
      updateSection(sectionId, (sec) => ({
        ...sec,
        images: [
          ...sec.images,
          {
            src: uploaded.url,
            alt: sec.heading,
            credit: author || 'Ảnh minh họa',
          },
        ],
      }));
      setFeedback({
        kind: 'success',
        text: `Đã tải ảnh lên Cloudflare R2 (${uploaded.url}). Nhấn "Lưu phiên bản mới" để áp dụng.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể tải ảnh lên R2',
      });
    } finally {
      setUploadingSectionId(null);
    }
  };

  const addManualImageRow = (sectionId: string) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      images: [
        ...sec.images,
        { src: 'https://', alt: sec.heading, credit: '' },
      ],
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        seenRevision: revision,
        title: title.trim(),
        primaryKeyword: primaryKeyword.trim(),
        metaDescription: metaDescription.trim(),
        author: author.trim(),
        disclaimer: disclaimer.trim(),
        sections: sections.map((sec) => ({
          id: sec.id,
          heading: sec.heading.trim(),
          answer: sec.answer.trim(),
          paragraphs: sec.paragraphsText
            .split(/\r?\n\s*\r?\n|\r?\n/)
            .map((p) => p.trim())
            .filter(Boolean),
          steps: sec.stepsText
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean),
          images: sec.images
            .filter((img) => img.src.trim().length > 0)
            .map((img) => ({
              src: img.src.trim(),
              alt: img.alt.trim(),
              credit: img.credit.trim(),
            })),
        })),
      };

      const saved = await articleApi.saveEditedArticle(detail.article.slug, payload);
      setRevision(saved.revision);
      setAudit(saved.audit);
      setPublicUrl(saved.publicUrl);
      setTitle(saved.article.title);
      setMetaDescription(saved.article.metaDescription);
      setSections(toEditableSections(saved.article));
      onSaved({
        article: saved.article,
        revision: saved.revision,
        videoId: detail.videoId,
        audit: saved.audit,
        publicUrl: saved.publicUrl,
      });
      setFeedback({
        kind: 'success',
        text: `Đã lưu phiên bản r${saved.revision} · Điểm kiểm định ${saved.audit.score}/100.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Không thể lưu chỉnh sửa bài viết',
      });
    } finally {
      setSaving(false);
    }
  };

  const jumpToSection = (sectionId?: string) => {
    if (!sectionId) return;
    setActiveSectionHighlight(sectionId);
    const el = document.getElementById(`editor-sec-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Danh sách</span>
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">
              Trình soạn & Kiểm định: {detail.article.slug}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Phiên bản r{revision} · Điểm {audit.score}/100 ·{' '}
              <span className={audit.publishable ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'}>
                {audit.publishable ? 'Đủ điều kiện xuất bản' : `Còn ${blockingIssues.length} lỗi chặn đăng`}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {publicUrl && (
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <ExternalLink className="h-4 w-4 text-emerald-700" />
              <span>Xem /bai/{detail.article.slug}</span>
            </a>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>{saving ? 'Đang lưu...' : 'Lưu phiên bản mới'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5 min-w-0">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Thông tin chung & SEO</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="block space-y-1.5 md:col-span-2">
                <span className="text-xs font-medium text-slate-600">Tiêu đề H1</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">Từ khóa chính</span>
                <input
                  type="text"
                  value={primaryKeyword}
                  onChange={(e) => setPrimaryKeyword(e.target.value)}
                  placeholder="Ví dụ: dưỡng sinh buổi sáng"
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">Tác giả / Diễn giả</span>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 md:col-span-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">Meta Description</span>
                  <span className="text-slate-400 tabular-nums">{metaDescription.length}/155 ký tự</span>
                </div>
                <textarea
                  rows={2}
                  value={metaDescription}
                  onChange={(e) => setMetaDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5 md:col-span-2">
                <span className="text-xs font-medium text-slate-600">
                  Miễn trừ trách nhiệm (bắt buộc cho nội dung sức khỏe YMYL)
                </span>
                <textarea
                  rows={2}
                  value={disclaimer}
                  onChange={(e) => setDisclaimer(e.target.value)}
                  placeholder="Nội dung chỉ mang tính tham khảo giáo dục, không thay thế tư vấn, chẩn đoán hoặc điều trị y khoa."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {sections.map((section, index) => {
            const sectionIssues = audit.issues.filter((i) => i.sectionId === section.id);
            const sectionClaims = section.claimIds
              .map((id) => claimById.get(id))
              .filter((c): c is NonNullable<typeof c> => Boolean(c));

            return (
              <div
                key={section.id}
                id={`editor-sec-${section.id}`}
                className={`rounded-xl border bg-white p-5 space-y-4 transition-colors ${
                  activeSectionHighlight === section.id
                    ? 'border-orange-500'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono text-xs text-slate-500">
                      #{index + 1} ({section.id})
                    </span>
                    <span>{section.heading || 'Mục chưa có tiêu đề'}</span>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {sectionIssues.length === 0
                      ? 'Không có lỗi'
                      : `${sectionIssues.length} điểm cần lưu ý`}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">Tiêu đề mục (H2)</span>
                  <input
                    type="text"
                    value={section.heading}
                    onChange={(e) =>
                      updateSection(section.id, (prev) => ({ ...prev, heading: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">
                    Câu trả lời nhanh (BLUF — tối ưu AI Overview)
                  </span>
                  <textarea
                    rows={2}
                    value={section.answer}
                    onChange={(e) =>
                      updateSection(section.id, (prev) => ({ ...prev, answer: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">
                      Các đoạn mở rộng (mỗi dòng 1 đoạn)
                    </span>
                    <textarea
                      rows={4}
                      value={section.paragraphsText}
                      onChange={(e) =>
                        updateSection(section.id, (prev) => ({
                          ...prev,
                          paragraphsText: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">
                      Các bước thực hiện (mỗi dòng 1 bước)
                    </span>
                    <textarea
                      rows={4}
                      value={section.stepsText}
                      onChange={(e) =>
                        updateSection(section.id, (prev) => ({
                          ...prev,
                          stepsText: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Ảnh minh họa mục này ({section.images.length})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={uploadingSectionId === section.id}
                        onClick={() => triggerImageUpload(section.id)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                      >
                        {uploadingSectionId === section.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ImagePlus className="h-3.5 w-3.5 text-orange-600" />
                        )}
                        <span>
                          {uploadingSectionId === section.id ? 'Đang tải...' : 'Tải ảnh lên R2'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addManualImageRow(section.id)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Thêm URL</span>
                      </button>
                    </div>
                  </div>

                  {section.images.length > 0 && (
                    <div className="space-y-3">
                      {section.images.map((image, imgIdx) => (
                        <div
                          key={`${section.id}-img-${imgIdx}`}
                          className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-start"
                        >
                          <img
                            src={image.src}
                            alt={image.alt || 'Xem trước ảnh'}
                            className="h-20 w-28 shrink-0 rounded-md border border-slate-200 object-cover bg-slate-100"
                          />
                          <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={image.src}
                              onChange={(e) =>
                                updateSection(section.id, (prev) => ({
                                  ...prev,
                                  images: prev.images.map((item, idx) =>
                                    idx === imgIdx ? { ...item, src: e.target.value } : item,
                                  ),
                                }))
                              }
                              placeholder="/api/files/uploads/... hoặc https://..."
                              className="h-9 rounded-md border border-slate-200 px-2.5 text-xs font-mono text-slate-700 sm:col-span-2"
                            />
                            <input
                              type="text"
                              value={image.alt}
                              onChange={(e) =>
                                updateSection(section.id, (prev) => ({
                                  ...prev,
                                  images: prev.images.map((item, idx) =>
                                    idx === imgIdx ? { ...item, alt: e.target.value } : item,
                                  ),
                                }))
                              }
                              placeholder="Mô tả ảnh (alt text)"
                              className="h-9 rounded-md border border-slate-200 px-2.5 text-xs text-slate-800"
                            />
                            <input
                              type="text"
                              value={image.credit}
                              onChange={(e) =>
                                updateSection(section.id, (prev) => ({
                                  ...prev,
                                  images: prev.images.map((item, idx) =>
                                    idx === imgIdx ? { ...item, credit: e.target.value } : item,
                                  ),
                                }))
                              }
                              placeholder="Nguồn ảnh / Credit"
                              className="h-9 rounded-md border border-slate-200 px-2.5 text-xs text-slate-800"
                            />
                          </div>
                          <button
                            type="button"
                            aria-label="Xóa ảnh"
                            onClick={() =>
                              updateSection(section.id, (prev) => ({
                                ...prev,
                                images: prev.images.filter((_, idx) => idx !== imgIdx),
                              }))
                            }
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {sectionClaims.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <span className="text-xs font-medium text-slate-500">
                      Trích dẫn gốc gắn với mục này
                    </span>
                    {sectionClaims.map((claim) => (
                      <div
                        key={claim.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                      >
                        <span className="font-mono font-semibold text-slate-900">{claim.id}</span> ·{' '}
                        <span className={claim.verified ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                          {claim.verified ? 'Đã đối chiếu lời thoại' : 'Chưa khớp lời thoại'}
                        </span>{' '}
                        ·{' '}
                        <a
                          href={`https://www.youtube.com/watch?v=${encodeURIComponent(claim.videoId)}&t=${claim.startSec}s`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-orange-700 underline underline-offset-2"
                        >
                          {formatTime(claim.startSec)}
                        </a>
                        <p className="mt-1 italic text-slate-600">“{claim.quote}”</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <ArticleAuditSidebar audit={audit} onJumpToSection={jumpToSection} />
      </div>
    </div>
  );
}
