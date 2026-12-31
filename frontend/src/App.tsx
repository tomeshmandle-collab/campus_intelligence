import React, { useState, useEffect } from 'react';
import { checkHealth, fetchBriefing, HealthResponse } from './services/api';
import { PublicLayout } from './components/layout';
import { NoticeFeed, ErrorReportModal } from './components/notices';
import { NoticeDetailPage, SearchAndAskPage, AboutPage } from './pages/public';
import { LoginPage } from './pages/admin/LoginPage';
import { ReviewQueuePage } from './pages/admin/ReviewQueuePage';
import { NoticeReviewDetailPage } from './pages/admin/NoticeReviewDetailPage';
import { NoticeManagementPage } from './pages/admin/NoticeManagementPage';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { BriefingResponse, NoticeDetail } from './types/notice';

export const App: React.FC = () => {
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<BriefingResponse | null>(null);
  const [reportedNotice, setReportedNotice] = useState<NoticeDetail | null>(null);

  const fetchHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const data = await checkHealth();
      setHealth(data);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'message' in err) {
        setHealthError(String((err as { message: string }).message));
      } else {
        setHealthError('Failed to reach backend health endpoint.');
      }
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  useEffect(() => {
    if (!health) return;
    let isMounted = true;
    fetchBriefing(undefined, 3)
      .then((data) => {
        if (isMounted) setBriefing(data);
      })
      .catch(() => {
        // Silently omit briefing strip if endpoint is unavailable
      });
    return () => {
      isMounted = false;
    };
  }, [health]);

  // Listen to browser navigation popstate (Back/Forward buttons)
  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Determine current route: Admin vs Public routes
  const isLogin = currentPath === '/login' || currentPath.startsWith('/login/');
  const adminReviewDetailMatch = currentPath.match(/^\/admin\/review\/([^/?#]+)/);
  let adminReviewNoticeId: string | null = null;
  if (adminReviewDetailMatch) {
    try {
      adminReviewNoticeId = decodeURIComponent(adminReviewDetailMatch[1]);
    } catch {
      adminReviewNoticeId = adminReviewDetailMatch[1];
    }
  }
  const isAdminReviewQueue = currentPath === '/admin/review' || currentPath === '/admin/review/';
  const isAdminNotices = currentPath === '/admin/notices' || currentPath === '/admin/notices/';
  const noticeDetailMatch = currentPath.match(/^\/notices\/([a-zA-Z0-9_-]+)/);
  const activeNoticeId = noticeDetailMatch ? noticeDetailMatch[1] : null;
  const isSearchAndAsk =
    currentPath === '/search' ||
    currentPath.startsWith('/search') ||
    currentPath === '/ask';
  const isAbout = currentPath === '/about' || currentPath.startsWith('/about/');
  const initialSearchTab: 'search' | 'ask' = currentPath === '/ask' ? 'ask' : 'search';

  const upcomingDeadlines = briefing?.upcoming_deadlines ?? [];
  const recentChanges = briefing?.sections?.recent_changes ?? [];
  const hasBriefingItems = upcomingDeadlines.length > 0 || recentChanges.length > 0;

  return (
    <AuthProvider>
      <PublicLayout currentPath={currentPath} onNavigate={navigate}>
        <div className="space-y-8 pb-10">
          {/* Conditional Page Content */}
          {isLogin ? (
            <LoginPage redirectTo="/admin/review" onNavigate={navigate} />
          ) : adminReviewNoticeId ? (
            <ProtectedRoute onRedirect={navigate}>
              <NoticeReviewDetailPage noticeId={adminReviewNoticeId} onNavigate={navigate} />
            </ProtectedRoute>
          ) : isAdminReviewQueue ? (
            <ProtectedRoute onRedirect={navigate}>
              <ReviewQueuePage onNavigate={navigate} />
            </ProtectedRoute>
          ) : isAdminNotices ? (
            <ProtectedRoute onRedirect={navigate}>
              <NoticeManagementPage onNavigate={navigate} />
            </ProtectedRoute>
          ) : activeNoticeId ? (
          <NoticeDetailPage
            noticeId={activeNoticeId}
            onBack={() => navigate('/notices')}
            onNavigateNotice={(targetId) => navigate(`/notices/${targetId}`)}
            onReportIssue={(targetNotice) => setReportedNotice(targetNotice)}
          />
        ) : isSearchAndAsk ? (
          <SearchAndAskPage
            initialTab={initialSearchTab}
            onNoticeSelect={(targetId) => navigate(`/notices/${targetId}`)}
            isMockMode={!health}
          />
        ) : isAbout ? (
          <AboutPage onNavigate={navigate} />
        ) : (
          <>
            {/* Page Banner Header */}
            <header className="border-b border-slate-200 pb-6 pt-2">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <div className="inline-flex items-center space-x-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase mb-1.5">
                    <span>Kirori Mal College</span>
                    <span>&bull;</span>
                    <span>University of Delhi</span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                    Official Campus Notices & Circulars
                  </h1>
                  <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                    Browse latest notices, examination forms, admissions updates, and scholarship guidelines.
                    All information is strictly source-faithful and verified from official documents.
                  </p>
                </div>

                {/* Quick Status Pill */}
                <div className="shrink-0 flex items-center space-x-2 text-xs">
                  <span className="text-slate-500">API Status:</span>
                  {healthLoading ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full font-medium bg-amber-50 text-amber-700 border border-amber-200">
                      Checking...
                    </span>
                  ) : health ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Online (v{health.version})
                    </span>
                  ) : (
                    <span
                      title={healthError || 'Backend offline'}
                      className="inline-flex items-center px-2 py-0.5 rounded-full font-medium bg-slate-100 text-slate-600 border border-slate-200"
                    >
                      Offline (Mock Mode)
                    </span>
                  )}
                </div>
              </div>
            </header>

            {/* Compact Home Briefing Strip (shown when live briefing data is available) */}
            {health && hasBriefingItems && (
              <section
                aria-label="Campus Briefing Highlights"
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                {upcomingDeadlines.length > 0 && (
                  <div className="bg-amber-50/70 border border-amber-200/90 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                        Upcoming Deadlines
                      </h2>
                      <span className="text-[11px] font-medium text-amber-700">
                        {upcomingDeadlines.length} active
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {upcomingDeadlines.map((item) => (
                        <li key={`${item.notice_id}-${item.starts_on}`}>
                          <button
                            type="button"
                            onClick={() => navigate(`/notices/${item.notice_id}`)}
                            className="w-full text-left flex items-center justify-between gap-3 text-xs sm:text-sm text-amber-950 hover:text-indigo-700 transition-colors"
                          >
                            <span className="font-medium truncate">
                              {item.title || `Notice #${item.notice_id}`}
                            </span>
                            <span className="shrink-0 font-mono text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                              {item.starts_on}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recentChanges.length > 0 && (
                  <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                        Recent Circular Updates
                      </h2>
                      <span className="text-[11px] font-medium text-indigo-700">
                        {recentChanges.length} recent
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {recentChanges.map((change) => (
                        <li key={change.notice_id}>
                          <button
                            type="button"
                            onClick={() => navigate(`/notices/${change.notice_id}`)}
                            className="w-full text-left flex items-center justify-between gap-3 text-xs sm:text-sm text-slate-800 hover:text-indigo-700 transition-colors"
                          >
                            <span className="font-medium truncate">
                              {change.title || `Notice #${change.notice_id}`}
                            </span>
                            <span className="shrink-0 capitalize text-xs px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                              {change.relation}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* Public Notice Feed with Filter Chips, Skeletons, and Empty State */}
            <NoticeFeed
              onNoticeSelect={(notice) => navigate(`/notices/${notice.id}`)}
            />
          </>
        )}

        {/* Public Error Report Form Modal (Issue P3-4) */}
        <ErrorReportModal
          isOpen={!!reportedNotice}
          notice={reportedNotice}
          onClose={() => setReportedNotice(null)}
          isMockMode={!health}
        />
        </div>
      </PublicLayout>
    </AuthProvider>
  );
};

export default App;
