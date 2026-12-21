import { useEffect, useState } from 'react';
import { Globe, Lock, Merge, Plus, Send, Trash2 } from 'lucide-react';
import type {
  EntityRecord,
  SatelliteBriefRecord,
  SatelliteTargetRecord,
} from '../../core/geoTypes';
import { compilerApi } from '../compilerApi';

interface CompilerOpsPanelProps {
  isAdmin: boolean;
  onRequireAdmin: () => void;
  entities: EntityRecord[];
  briefs: SatelliteBriefRecord[];
  onDataChanged: () => void;
}

export default function CompilerOpsPanel({
  isAdmin,
  onRequireAdmin,
  entities,
  briefs,
  onDataChanged,
}: CompilerOpsPanelProps) {
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [merging, setMerging] = useState(false);

  const [targets, setTargets] = useState<SatelliteTargetRecord[]>([]);
  const [siteName, setSiteName] = useState('');
  const [domain, setDomain] = useState('');
  const [toneProfile, setToneProfile] = useState('giao-duc-am-ap');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);
  const [pushingTargetId, setPushingTargetId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setTargets([]);
      return;
    }
    compilerApi
      .listTargets()
      .then(setTargets)
      .catch(() => undefined);
  }, [isAdmin]);

  const handleMerge = async () => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!sourceId || !targetId || sourceId === targetId) {
      setError('Vui lòng chọn hai thực thể khác nhau để gộp.');
      return;
    }
    setMerging(true);
    setError(null);
    setNotice(null);
    try {
      const res = await compilerApi.mergeEntities(sourceId, targetId);
      setNotice(
        `Đã gộp thành công (${res.movedLinks} liên kết atom, ${res.updatedBriefs} brief được đồng bộ).`,
      );
      setSourceId('');
      setTargetId('');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gộp thực thể thất bại');
    } finally {
      setMerging(false);
    }
  };

  const handleSaveTarget = async () => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!siteName.trim() || !domain.trim()) {
      setError('Cần nhập tên site vệ tinh và tên miền.');
      return;
    }
    setSavingTarget(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await compilerApi.upsertTarget({
        siteName: siteName.trim(),
        domain: domain.trim(),
        toneProfile: toneProfile.trim(),
        webhookUrl: webhookUrl.trim() || undefined,
      });
      setTargets((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      setSiteName('');
      setDomain('');
      setWebhookUrl('');
      setNotice(`Đã lưu site vệ tinh ${saved.domain}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu site vệ tinh');
    } finally {
      setSavingTarget(false);
    }
  };

  const handleDeleteTarget = async (id: string) => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setError(null);
    try {
      await compilerApi.deleteTarget(id);
      setTargets((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa site vệ tinh');
    }
  };

  const handlePushFirstBrief = async (target: SatelliteTargetRecord) => {
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    const brief = briefs[0];
    if (!brief) {
      setError('Chưa có Satellite Brief để đẩy webhook.');
      return;
    }
    setPushingTargetId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await compilerApi.pushBriefToTarget(brief.id, { targetId: target.id });
      setNotice(
        `Đã đẩy brief "${brief.slug}" tới ${target.domain} (HTTP ${res.statusCode}, HMAC: ${res.signatureHeader.slice(0, 18)}...).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đẩy webhook thất bại');
    } finally {
      setPushingTargetId(null);
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5">
        <div className="flex items-center gap-2">
          <Merge className="h-4 w-4 text-orange-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Gộp Thực thể Trùng lặp (Entity Merge)
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Chuyển toàn bộ liên kết Knowledge Atoms & Satellite Briefs từ thực thể nguồn sang thực thể đích bằng <code className="rounded bg-slate-100 px-1">db.batch()</code>.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="merge-source">
              Thực thể nguồn (sẽ được gộp & xóa)
            </label>
            <select
              id="merge-source"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="">-- Chọn thực thể nguồn --</option>
              {entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.canonicalName} ({e.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="merge-target">
              Thực thể đích (giữ lại & nhận thêm tên đồng nghĩa)
            </label>
            <select
              id="merge-target"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="">-- Chọn thực thể đích --</option>
              {entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.canonicalName} ({e.slug})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={merging}
            onClick={() => void handleMerge()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {!isAdmin && <Lock className="h-4 w-4" />}
            <span>{merging ? 'Đang gộp thực thể...' : 'Gộp thực thể'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Quản lý Site Vệ Tinh & HMAC Webhook Push
            </h2>
          </div>
          <span className="font-mono text-[11px] text-slate-500">RPC: KnowledgeHubService</span>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Cấu hình danh sách site vệ tinh nhận tri thức qua Service Bindings hoặc đẩy bài ký chữ ký HMAC-SHA256.
        </p>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            value={siteName}
            onChange={(e) => setSiteName(e.target.value)}
            placeholder="Tên site (VD: Thực Dưỡng Phúc Thọ)"
            className="h-11 rounded-lg border border-slate-200 px-3 text-sm text-slate-900 outline-none focus:border-orange-500"
          />
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="Tên miền (VD: thucduongphuctho.net)"
            className="h-11 rounded-lg border border-slate-200 px-3 text-sm text-slate-900 outline-none focus:border-orange-500"
          />
          <input
            type="text"
            value={toneProfile}
            onChange={(e) => setToneProfile(e.target.value)}
            placeholder="Giọng văn (giao-duc-am-ap)"
            className="h-11 rounded-lg border border-slate-200 px-3 text-sm text-slate-900 outline-none focus:border-orange-500"
          />
          <input
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="Webhook HTTPS (tùy chọn)"
            className="h-11 rounded-lg border border-slate-200 px-3 text-sm text-slate-900 outline-none focus:border-orange-500"
          />
        </div>
        <button
          type="button"
          disabled={savingTarget}
          onClick={() => void handleSaveTarget()}
          className="mt-3 inline-flex h-11 items-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
        >
          {!isAdmin ? <Lock className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          <span>{savingTarget ? 'Đang lưu...' : 'Lưu site vệ tinh'}</span>
        </button>

        {isAdmin && targets.length > 0 && (
          <div className="mt-4 space-y-2.5">
            {targets.map((target) => (
              <div
                key={target.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{target.siteName}</div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {target.domain} · {target.toneProfile}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {target.webhookUrl && (
                    <button
                      type="button"
                      disabled={pushingTargetId === target.id}
                      onClick={() => void handlePushFirstBrief(target)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {pushingTargetId === target.id ? 'Đang đẩy...' : 'Push Brief'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Xóa ${target.domain}`}
                    onClick={() => void handleDeleteTarget(target.id)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
