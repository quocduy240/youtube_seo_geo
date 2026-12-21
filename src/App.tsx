import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  FileSearch,
  FileText,
  Globe,
  Lock,
  LogOut,
  Menu,
  Network,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ChannelRecord, IngestJobRecord, VideoSummary } from './core/types';
import {
  apiClient,
  clearAdminToken,
  type AuthStatusInfo,
  type ExportFormatMeta,
} from './frontend/api';
import { KnowledgeLibraryView } from './frontend/components/KnowledgeLibraryView';

const AdminAuthModal = lazy(() =>
  import('./frontend/components/AdminAuthModal').then((m) => ({
    default: m.AdminAuthModal,
  })),
);
const ExportStudioView = lazy(() =>
  import('./frontend/components/ExportStudioView').then((m) => ({
    default: m.ExportStudioView,
  })),
);
const GeoEndpointsView = lazy(() =>
  import('./frontend/components/GeoEndpointsView').then((m) => ({
    default: m.GeoEndpointsView,
  })),
);
const IngestStudioView = lazy(() =>
  import('./frontend/components/IngestStudioView').then((m) => ({
    default: m.IngestStudioView,
  })),
);
const ResearchStudioView = lazy(() =>
  import('./frontend/components/ResearchStudioView').then((m) => ({
    default: m.ResearchStudioView,
  })),
);
const KnowledgeGraphView = lazy(() =>
  import('./frontend/components/KnowledgeGraphView').then((m) => ({
    default: m.KnowledgeGraphView,
  })),
);
const ArticleStudioView = lazy(() =>
  import('./frontend/components/ArticleStudioView').then((m) => ({
    default: m.ArticleStudioView,
  })),
);
const VideoDetailDrawer = lazy(() =>
  import('./frontend/components/VideoDetailDrawer').then((m) => ({
    default: m.VideoDetailDrawer,
  })),
);

type WorkspaceTab = 'library' | 'knowledge' | 'articles' | 'research' | 'ingest' | 'export' | 'geo';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'library', label: 'Kho tri thức', icon: BookOpen },
  { id: 'knowledge', label: 'Knowledge Graph & SVG', icon: Network },
  { id: 'articles', label: 'Bài viết', icon: FileText },
  { id: 'ingest', label: 'Thu thập YouTube', icon: Radio },
  { id: 'research', label: 'Deep Research', icon: FileSearch },
  { id: 'export', label: 'Xuất dữ liệu', icon: Download },
  { id: 'geo', label: 'GEO & AI Search', icon: Globe },
];

function ViewSkeleton() {
  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
      <div className="h-6 w-1/3 animate-pulse rounded bg-slate-100" />
      <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
      <div className="h-48 w-full animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('library');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authStatus, setAuthStatus] = useState<AuthStatusInfo | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [videos, setVideos] = useState<VideoSummary[]>([]);
  const [totalVideos, setTotalVideos] = useState(0);
  const [channels, setChannels] = useState<ChannelRecord[]>([]);
  const [jobs, setJobs] = useState<IngestJobRecord[]>([]);
  const [exportFormats, setExportFormats] = useState<ExportFormatMeta[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const hasBootstrappedRef = useRef(false);

  const loadBootstrap = useCallback(async () => {
    setLoadingLibrary(true);
    setLibraryError(null);
    try {
      const boot = await apiClient.getBootstrap();
      setAuthStatus(boot.authStatus);
      setVideos(boot.videos);
      setTotalVideos(boot.totalVideos);
      setChannels(boot.channels);
      setJobs(boot.jobs);
      setExportFormats(boot.exportFormats);
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : 'Không thể tải dữ liệu khởi tạo hệ thống',
      );
    } finally {
      hasBootstrappedRef.current = true;
      setLoadingLibrary(false);
    }
  }, []);

  const loadVideos = useCallback(async (q: string, category: string) => {
    setLoadingLibrary(true);
    setLibraryError(null);
    try {
      const res = await apiClient.listVideos({
        q: q.trim() || undefined,
        category: category === 'all' ? undefined : category,
        limit: 50,
      });
      setVideos(res.items);
      setTotalVideos(res.total);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Không tải được danh sách video');
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!hasBootstrappedRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      void loadVideos(searchQuery, selectedCategory);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCategory, loadVideos]);

  const handleDataChanged = useCallback(() => {
    if (searchQuery.trim() || selectedCategory !== 'all') {
      void loadVideos(searchQuery, selectedCategory);
      void apiClient
        .getBootstrap()
        .then((boot) => {
          setAuthStatus(boot.authStatus);
          setChannels(boot.channels);
          setJobs(boot.jobs);
        })
        .catch(() => undefined);
    } else {
      void loadBootstrap();
    }
  }, [loadBootstrap, loadVideos, searchQuery, selectedCategory]);

  const handleLogout = () => {
    clearAdminToken();
    setAdminEmail(null);
  };

  const isAdmin = adminEmail !== null;
  const activeNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Kho tri thức';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-slate-200 px-6">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            YT-SEO Engine
          </span>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Điều hướng chính">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex h-11 w-full items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-orange-50 text-orange-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 px-5 py-4 text-xs text-slate-500">
          <p className="font-medium text-slate-700">ytgeo.duyvo.win</p>
          <p className="mt-0.5 truncate">
            {authStatus?.adminEmail ?? 'quocduy240@gmail.com'}
          </p>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="text-base font-bold tracking-tight text-slate-900">
                YT-SEO Engine
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Đóng menu điều hướng"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Điều hướng di động">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex h-11 w-full items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-orange-50 text-orange-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">
                ytseogep
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>Admin đang bật</span>
                <LogOut className="h-3.5 w-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Quản trị (Admin)</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {activeTab === 'library' && (
            <KnowledgeLibraryView
              videos={videos}
              totalVideos={totalVideos}
              channels={channels}
              jobs={jobs}
              searchQuery={searchQuery}
              selectedCategory={selectedCategory}
              loading={loadingLibrary}
              error={libraryError}
              onSearchChange={setSearchQuery}
              onCategoryChange={setSelectedCategory}
              onSelectVideo={setSelectedSlug}
              onGoToIngest={() => setActiveTab('ingest')}
            />
          )}

          {activeTab === 'knowledge' && (
            <Suspense fallback={<ViewSkeleton />}>
              <KnowledgeGraphView
                isAdmin={isAdmin}
                onRequireAdmin={() => setAuthModalOpen(true)}
              />
            </Suspense>
          )}

          {activeTab === 'articles' && (
            <Suspense fallback={<ViewSkeleton />}>
              <ArticleStudioView
                videos={videos}
                isAdmin={isAdmin}
                onRequireAdmin={() => setAuthModalOpen(true)}
              />
            </Suspense>
          )}

          {activeTab === 'ingest' && (
            <Suspense fallback={<ViewSkeleton />}>
              <IngestStudioView
                isAdmin={isAdmin}
                channels={channels}
                jobs={jobs}
                onRequireAdmin={() => setAuthModalOpen(true)}
                onDataUpdated={handleDataChanged}
              />
            </Suspense>
          )}

          {activeTab === 'research' && (
            <Suspense fallback={<ViewSkeleton />}>
              <ResearchStudioView
                isAdmin={isAdmin}
                onRequireAdmin={() => setAuthModalOpen(true)}
                onOpenKnowledge={() => setActiveTab('knowledge')}
                onOpenArticles={() => setActiveTab('articles')}
                onOpenExport={() => setActiveTab('export')}
              />
            </Suspense>
          )}

          {activeTab === 'export' && (
            <Suspense fallback={<ViewSkeleton />}>
              <ExportStudioView
                isAdmin={isAdmin}
                formats={exportFormats}
                onRequireAdmin={() => setAuthModalOpen(true)}
              />
            </Suspense>
          )}

          {activeTab === 'geo' && (
            <Suspense fallback={<ViewSkeleton />}>
              <GeoEndpointsView />
            </Suspense>
          )}
        </main>
      </div>

      {authModalOpen && (
        <Suspense fallback={null}>
          <AdminAuthModal
            open={authModalOpen}
            authStatus={authStatus}
            onClose={() => setAuthModalOpen(false)}
            onAuthenticated={(email) => {
              setAdminEmail(email);
              void loadBootstrap();
            }}
          />
        </Suspense>
      )}

      {selectedSlug && (
        <Suspense fallback={null}>
          <VideoDetailDrawer
            slug={selectedSlug}
            isAdmin={isAdmin}
            onClose={() => setSelectedSlug(null)}
            onRequireAdmin={() => setAuthModalOpen(true)}
            onChanged={handleDataChanged}
          />
        </Suspense>
      )}
    </div>
  );
}
