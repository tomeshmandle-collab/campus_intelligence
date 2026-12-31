import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient, ApiErrorBody } from '@/services/api';
import { ErrorReportInbox } from '@/components/admin/ErrorReportInbox';
import { CATEGORY_OPTIONS } from './NoticeReviewDetailPage';

/**
 * Pagination metadata per docs/API_CONTRACTS.md §3.5.
 */
export interface ManagementNoticePagination {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

/**
 * Single item returned by GET /api/v1/uploader/notices.
 *
 * Matches docs/API_CONTRACTS.md §8.10 and backend/app/schemas/uploader.py.
 * `category` is optional because the current §8.10 contract does not yet return it.
 */
export interface ManagementNoticeItem {
  notice_id: string;
  title: string | null;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  publication_status: 'held' | 'published' | 'withdrawn' | string;
  relationship_status:
    | 'current'
    | 'superseded'
    | 'amended'
    | 'extended'
    | 'cancelled'
    | string;
  uploaded_at: string | null;
  published_at: string | null;
  category?: string | null;
}

/**
 * Paginated response envelope for GET /api/v1/uploader/notices (§8.10).
 */
export interface ManagementNoticeListResponse {
  items: ManagementNoticeItem[];
  pagination: ManagementNoticePagination;
}

/**
 * Request body for POST /api/v1/uploader/notices/{notice_id}/withdraw (§8.8).
 */
export interface WithdrawNoticeRequest {
  reason: string;
}

/**
 * Response body for POST /api/v1/uploader/notices/{notice_id}/withdraw (§8.8).
 */
export interface WithdrawNoticeResponse {
  notice_id: string;
  publication_status: 'withdrawn' | string;
  withdrawn_at: string;
}

export type ManagementTab = 'all' | 'published' | 'held' | 'withdrawn';

export interface NoticeManagementPageProps {
  /** Optional SPA navigation callback matching App.tsx History API routing. */
  onNavigate?: (path: string) => void;
  /** Number of notices requested per page. Defaults to 20. */
  pageSize?: number;
}

interface TabConfig {
  id: ManagementTab;
  label: string;
  publicationStatus?: 'published' | 'held' | 'withdrawn';
}

interface ManagementErrorState {
  kind: 'unauthorized' | 'forbidden' | 'generic';
  message: string;
}

interface WithdrawSuccessNotice {
  noticeId: string;
  title: string;
  withdrawnAt: string | null;
}

const DEFAULT_PAGE_SIZE = 20;
const MIN_WITHDRAW_REASON_LENGTH = 3;
const MAX_WITHDRAW_REASON_LENGTH = 1000;

const MANAGEMENT_TABS: readonly TabConfig[] = [
  { id: 'all', label: 'All Notices' },
  { id: 'published', label: 'Published', publicationStatus: 'published' },
  { id: 'held', label: 'Held', publicationStatus: 'held' },
  { id: 'withdrawn', label: 'Withdrawn', publicationStatus: 'withdrawn' },
] as const;

const PUBLICATION_STATUS_STYLES: Record<string, string> = {
  published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  held: 'bg-amber-50 text-amber-800 border-amber-200',
  withdrawn: 'bg-slate-100 text-slate-700 border-slate-300',
};

const PROCESSING_STATUS_STYLES: Record<string, string> = {
  pending: 'bg-slate-100 text-slate-700 border-slate-200',
  processing: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
};

const RELATIONSHIP_STATUS_STYLES: Record<string, string> = {
  current: 'bg-slate-50 text-slate-600 border-slate-200',
  amended: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  extended: 'bg-blue-50 text-blue-700 border-blue-200',
  superseded: 'bg-amber-50 text-amber-800 border-amber-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

function navigateTo(path: string, onNavigate?: (target: string) => void): void {
  if (onNavigate) {
    onNavigate(path);
    return;
  }
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function formatTimestamp(isoStr?: string | null): string | null {
  if (!isoStr || !isoStr.trim()) return null;
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return isoStr;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCategoryLabel(categoryId: string): string {
  const match = CATEGORY_OPTIONS.find((option) => option.id === categoryId);
  return match ? match.label : categoryId;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    value !== null &&
    typeof value === 'object' &&
    'code' in value &&
    'message' in value &&
    typeof (value as ApiErrorBody).code === 'string' &&
    typeof (value as ApiErrorBody).message === 'string'
  );
}

function resolveListErrorState(err: unknown): ManagementErrorState {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to manage notices.',
      };
    }
    if (err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to access notice management.',
      };
    }
    return {
      kind: 'generic',
      message: err.message || 'Failed to load notices. Please try again.',
    };
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to manage notices.',
      };
    }
    if (status === 403) {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to access notice management.',
      };
    }
    if (!err.response) {
      return {
        kind: 'generic',
        message: 'Unable to reach the server. Please verify the backend is running and try again.',
      };
    }
    return {
      kind: 'generic',
      message: `Failed to load notices (HTTP ${status}). Please try again.`,
    };
  }

  return {
    kind: 'generic',
    message: 'An unexpected error occurred while loading notices.',
  };
}

function resolveWithdrawErrorMessage(err: unknown): string {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return 'Your session has expired. Please sign in again before withdrawing a notice.';
    }
    if (err.code === 'FORBIDDEN') {
      return 'You do not have permission to withdraw this notice.';
    }
    if (err.code === 'NOT_FOUND') {
      return 'This notice could not be found. It may have been removed.';
    }
    if (err.code === 'CONFLICT') {
      return err.message || 'This notice is already withdrawn.';
    }
    if (err.code === 'VALIDATION_ERROR') {
      const detailText = Array.isArray(err.details)
        ? err.details
            .map((detail) => detail.issue)
            .filter(Boolean)
            .join(' ')
        : '';
      return detailText || err.message || 'Please enter a valid withdrawal reason.';
    }
    return err.message || 'Failed to withdraw the notice. Please try again.';
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return 'Your session has expired. Please sign in again before withdrawing a notice.';
    }
    if (status === 403) {
      return 'You do not have permission to withdraw this notice.';
    }
    if (status === 404) {
      return 'This notice could not be found. It may have been removed.';
    }
    if (status === 409) {
      return 'This notice is already withdrawn.';
    }
    if (status === 422) {
      return 'Please enter a valid withdrawal reason (3 to 1000 characters).';
    }
    if (!err.response) {
      return 'Unable to reach the server. Please verify the backend is running and try again.';
    }
    return `Failed to withdraw the notice (HTTP ${status}). Please try again.`;
  }

  return 'An unexpected error occurred while withdrawing the notice.';
}

/**
 * Staff notice management page across all publication and processing statuses.
 * Consumes:
 * - GET /api/v1/uploader/notices (docs/API_CONTRACTS.md §8.10)
 * - POST /api/v1/uploader/notices/{notice_id}/withdraw (docs/API_CONTRACTS.md §8.8)
 */
export const NoticeManagementPage: React.FC<NoticeManagementPageProps> = ({
  onNavigate,
  pageSize = DEFAULT_PAGE_SIZE,
}) => {
  const [activeTab, setActiveTab] = useState<ManagementTab>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  const [items, setItems] = useState<ManagementNoticeItem[]>([]);
  const [pagination, setPagination] = useState<ManagementNoticePagination>({
    limit: pageSize,
    offset: 0,
    total: 0,
    has_more: false,
  });
  const [offset, setOffset] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<ManagementErrorState | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Withdrawal confirmation modal state
  const [withdrawTarget, setWithdrawTarget] = useState<ManagementNoticeItem | null>(null);
  const [withdrawReason, setWithdrawReason] = useState<string>('');
  const [withdrawValidationError, setWithdrawValidationError] = useState<string | null>(null);
  const [withdrawApiError, setWithdrawApiError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState<boolean>(false);
  const [withdrawSuccess, setWithdrawSuccess] = useState<WithdrawSuccessNotice | null>(null);

  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setOffset(0);
  }, [pageSize]);

  useEffect(() => {
    const activeConfig = MANAGEMENT_TABS.find((tab) => tab.id === activeTab);
    let isCancelled = false;
    const controller = new AbortController();

    const loadNotices = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const params: Record<string, string | number> = {
          limit: pageSize,
          offset,
        };
        if (activeConfig?.publicationStatus) {
          params.publication_status = activeConfig.publicationStatus;
        }

        const response = await apiClient.get<ManagementNoticeListResponse>('/uploader/notices', {
          params,
          signal: controller.signal,
        });

        if (isCancelled) return;

        const data = response.data;
        const safeItems = Array.isArray(data?.items) ? data.items : [];
        const safePagination: ManagementNoticePagination = {
          limit: data?.pagination?.limit ?? pageSize,
          offset: data?.pagination?.offset ?? offset,
          total: data?.pagination?.total ?? safeItems.length,
          has_more: Boolean(data?.pagination?.has_more),
        };

        // If the current page became empty after state changes, step back to the last valid page.
        if (safeItems.length === 0 && safePagination.total > 0 && offset > 0) {
          const effectiveLimit = safePagination.limit > 0 ? safePagination.limit : pageSize;
          const lastValidOffset = Math.max(
            0,
            Math.floor((safePagination.total - 1) / effectiveLimit) * effectiveLimit
          );
          if (lastValidOffset !== offset) {
            setOffset(lastValidOffset);
            return;
          }
        }

        setItems(safeItems);
        setPagination(safePagination);
      } catch (err: unknown) {
        if (isCancelled) return;
        if (isAxiosError(err) && err.code === 'ERR_CANCELED') return;
        setError(resolveListErrorState(err));
        setItems([]);
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadNotices();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [activeTab, offset, pageSize, refreshTick]);

  // Focus reason field and lock page scroll while confirmation dialog is open
  useEffect(() => {
    if (!withdrawTarget) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      reasonInputRef.current?.focus();
    }, 0);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [withdrawTarget]);

  const closeWithdrawDialog = useCallback(() => {
    if (isWithdrawing) return;
    setWithdrawTarget(null);
    setWithdrawReason('');
    setWithdrawValidationError(null);
    setWithdrawApiError(null);
  }, [isWithdrawing]);

  // Allow Escape to close the withdrawal modal when not submitting
  useEffect(() => {
    if (!withdrawTarget) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isWithdrawing) {
        closeWithdrawDialog();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [withdrawTarget, isWithdrawing, closeWithdrawDialog]);

  const handleTabChange = (tabId: ManagementTab) => {
    if (tabId === activeTab) return;
    setActiveTab(tabId);
    setOffset(0);
  };

  const handleRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleOpenWithdrawDialog = (item: ManagementNoticeItem) => {
    setWithdrawSuccess(null);
    setWithdrawTarget(item);
    setWithdrawReason('');
    setWithdrawValidationError(null);
    setWithdrawApiError(null);
  };

  const handleReasonChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setWithdrawReason(event.target.value);
    if (withdrawValidationError) {
      setWithdrawValidationError(null);
    }
    if (withdrawApiError) {
      setWithdrawApiError(null);
    }
  };

  const handleConfirmWithdraw = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!withdrawTarget || isWithdrawing) return;

    const trimmedReason = withdrawReason.trim();
    if (!trimmedReason) {
      setWithdrawValidationError('Please enter a reason for withdrawing this notice.');
      return;
    }
    if (trimmedReason.length < MIN_WITHDRAW_REASON_LENGTH) {
      setWithdrawValidationError(
        `Withdrawal reason must be at least ${MIN_WITHDRAW_REASON_LENGTH} characters.`
      );
      return;
    }
    if (trimmedReason.length > MAX_WITHDRAW_REASON_LENGTH) {
      setWithdrawValidationError(
        `Withdrawal reason cannot exceed ${MAX_WITHDRAW_REASON_LENGTH} characters.`
      );
      return;
    }

    setIsWithdrawing(true);
    setWithdrawValidationError(null);
    setWithdrawApiError(null);

    try {
      const payload: WithdrawNoticeRequest = { reason: trimmedReason };
      const response = await apiClient.post<WithdrawNoticeResponse>(
        `/uploader/notices/${encodeURIComponent(withdrawTarget.notice_id)}/withdraw`,
        payload
      );

      const updatedStatus = response.data?.publication_status || 'withdrawn';
      const withdrawnAt = response.data?.withdrawn_at ?? null;
      const targetId = withdrawTarget.notice_id;
      const targetTitle = withdrawTarget.title?.trim() || 'Untitled Notice';

      // Update the local row badge in-place so the change to 'withdrawn' is immediately visible.
      setItems((prev) =>
        prev.map((notice) =>
          notice.notice_id === targetId
            ? { ...notice, publication_status: updatedStatus }
            : notice
        )
      );

      setWithdrawSuccess({
        noticeId: targetId,
        title: targetTitle,
        withdrawnAt,
      });
      setWithdrawTarget(null);
      setWithdrawReason('');
    } catch (err: unknown) {
      setWithdrawApiError(resolveWithdrawErrorMessage(err));
    } finally {
      setIsWithdrawing(false);
    }
  };

  const hasCategoryMetadata = useMemo(
    () => items.some((item) => typeof item.category === 'string' && item.category.trim().length > 0),
    [items]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const hasActiveClientFilters = Boolean(normalizedQuery || selectedCategory);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (normalizedQuery) {
        const title = (item.title ?? '').toLowerCase();
        const noticeId = item.notice_id.toLowerCase();
        if (!title.includes(normalizedQuery) && !noticeId.includes(normalizedQuery)) {
          return false;
        }
      }

      if (selectedCategory) {
        const itemCategory = (item.category ?? '').trim().toLowerCase();
        if (itemCategory !== selectedCategory.toLowerCase()) {
          return false;
        }
      }

      return true;
    });
  }, [items, normalizedQuery, selectedCategory]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('');
  };

  const handlePreviousPage = () => {
    setOffset((prev) => Math.max(0, prev - pagination.limit));
  };

  const handleNextPage = () => {
    if (!pagination.has_more) return;
    setOffset((prev) => prev + pagination.limit);
  };

  const startItem = pagination.total === 0 ? 0 : pagination.offset + 1;
  const endItem = pagination.offset + items.length;
  const showPagination = !isLoading && !error && pagination.total > 0;
  const showPartialPageNote =
    !isLoading &&
    !error &&
    hasActiveClientFilters &&
    (pagination.has_more || pagination.offset > 0);
  const showMissingCategoryNote =
    !isLoading && !error && Boolean(selectedCategory) && items.length > 0 && !hasCategoryMetadata;

  return (
    <section className="space-y-6" aria-labelledby="notice-management-heading">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1
              id="notice-management-heading"
              className="text-2xl font-extrabold text-slate-900 tracking-tight"
            >
              Notice Management
            </h1>
            {!isLoading && !error && (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {pagination.total} {pagination.total === 1 ? 'notice' : 'notices'}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500">
            Browse all uploaded notices across publication states, open review details, or withdraw
            notices from public visibility with an audit reason.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => navigateTo('/admin/review', onNavigate)}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
          >
            Review Queue
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            <svg
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            Refresh
          </button>
        </div>
      </header>

      {/* Withdrawal Success Banner */}
      {withdrawSuccess && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <svg
              className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div className="space-y-0.5">
              <p className="font-semibold">
                &ldquo;{withdrawSuccess.title}&rdquo; has been withdrawn.
              </p>
              <p className="text-xs text-emerald-800">
                It has been removed from public briefing, list, search, detail, and Ask retrieval.
                {withdrawSuccess.withdrawnAt && (
                  <> Withdrawn at {formatTimestamp(withdrawSuccess.withdrawnAt)}.</>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWithdrawSuccess(null)}
            className="self-end sm:self-center rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs + Search & Category Controls */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Filter notices by publication status"
          className="flex flex-wrap gap-1 border-b border-slate-200"
        >
          {MANAGEMENT_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`management-tab-${tab.id}`}
                aria-selected={isActive}
                aria-controls="notice-management-panel"
                onClick={() => handleTabChange(tab.id)}
                className={`relative -mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${
                  isActive
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {tab.label}
                {isActive && !isLoading && !error && (
                  <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                    {pagination.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search & Category Filter Row */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <label htmlFor="management-search-input" className="sr-only">
              Search notices by title or ID
            </label>
            <svg
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              id="management-search-input"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search notices by title or ID..."
              className="block w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <div className="md:w-60">
            <label htmlFor="management-category-filter" className="sr-only">
              Filter by category
            </label>
            <select
              id="management-category-filter"
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            >
              <option value="">All Categories</option>
              {CATEGORY_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {hasActiveClientFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-colors shrink-0"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Honest API §8.10 Contract Notes for Client-Side Filtering */}
        {showMissingCategoryNote && (
          <div
            role="note"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <span>
              Category filtering for <strong>{getCategoryLabel(selectedCategory)}</strong> cannot
              match current records because <code className="font-mono">GET /api/v1/uploader/notices</code>{' '}
              (API contract §8.10) does not yet return a <code className="font-mono">category</code> field.
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className="self-start sm:self-center font-semibold underline hover:text-amber-950 shrink-0"
            >
              Clear category
            </button>
          </div>
        )}

        {showPartialPageNote && (
          <p className="text-xs text-slate-500">
            Search and category filters apply to the {items.length} loaded notices on this page (
            {startItem}–{endItem} of {pagination.total}); server-side filtering currently supports
            publication and processing status only.
          </p>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <svg
              className="h-5 w-5 shrink-0 text-red-600 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span className="leading-snug">{error.message}</span>
          </div>
          <div className="shrink-0 flex items-center gap-2 self-end sm:self-center">
            {error.kind === 'unauthorized' ? (
              <button
                type="button"
                onClick={() => navigateTo('/login', onNavigate)}
                className="inline-flex items-center justify-center rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 transition-colors"
              >
                Sign In
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 transition-colors"
              >
                Try Again
              </button>
            )}
          </div>
        </div>
      )}

      {/* Management Table Card */}
      <div
        id="notice-management-panel"
        role="tabpanel"
        aria-labelledby={`management-tab-${activeTab}`}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Notice
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Publication
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Processing
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Uploaded At
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Published At
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 text-right whitespace-nowrap"
                >
                  Actions
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 bg-white">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} aria-hidden="true" className="animate-pulse">
                    <td className="px-5 py-4">
                      <div className="h-4 w-60 rounded bg-slate-200" />
                      <div className="mt-2 h-3 w-36 rounded bg-slate-100" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-5 w-20 rounded-full bg-slate-200" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-5 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-4 w-28 rounded bg-slate-200" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-4 w-28 rounded bg-slate-100" />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="ml-auto flex justify-end gap-2">
                        <div className="h-8 w-16 rounded-lg bg-slate-100" />
                        <div className="h-8 w-28 rounded-lg bg-slate-200" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-500">
                    Unable to display notices right now.
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-14 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400 mb-3">
                      <svg
                        className="h-6 w-6"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="9" y1="15" x2="15" y2="15" />
                      </svg>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">
                      {hasActiveClientFilters
                        ? 'No matching notices on this page'
                        : 'No notices found'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {hasActiveClientFilters
                        ? 'Try adjusting or clearing your search and category filters.'
                        : activeTab === 'all'
                        ? 'Uploaded notices will appear here once submitted.'
                        : `There are currently no ${activeTab} notices.`}
                    </p>
                    {hasActiveClientFilters && (
                      <button
                        type="button"
                        onClick={handleClearFilters}
                        className="mt-4 inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                      >
                        Clear filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const safeTitle = item.title?.trim() || 'Untitled Notice';
                  const uploadedAtLabel = formatTimestamp(item.uploaded_at);
                  const publishedAtLabel = formatTimestamp(item.published_at);
                  const publicationBadgeClass =
                    PUBLICATION_STATUS_STYLES[item.publication_status] ??
                    'bg-slate-100 text-slate-700 border-slate-200';
                  const processingBadgeClass =
                    PROCESSING_STATUS_STYLES[item.processing_status] ??
                    'bg-slate-100 text-slate-700 border-slate-200';
                  const relationshipBadgeClass =
                    RELATIONSHIP_STATUS_STYLES[item.relationship_status] ??
                    'bg-slate-50 text-slate-600 border-slate-200';
                  const isWithdrawn = item.publication_status === 'withdrawn';

                  return (
                    <tr
                      key={item.notice_id}
                      className="hover:bg-slate-50/80 transition-colors align-top"
                    >
                      {/* Notice Title, ID, Relationship Status, and optional Category */}
                      <td className="px-5 py-4 max-w-sm">
                        <div className="space-y-1.5">
                          <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                            {safeTitle}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-400">
                              {item.notice_id}
                            </span>
                            {item.category && (
                              <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                {getCategoryLabel(item.category)}
                              </span>
                            )}
                            {item.relationship_status && item.relationship_status !== 'current' && (
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium capitalize ${relationshipBadgeClass}`}
                              >
                                {item.relationship_status}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Publication Status Badge (distinct lifecycle dimension) */}
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${publicationBadgeClass}`}
                        >
                          {item.publication_status}
                        </span>
                      </td>

                      {/* Processing Status Badge (distinct lifecycle dimension) */}
                      <td className="px-5 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${processingBadgeClass}`}
                        >
                          {item.processing_status}
                        </span>
                      </td>

                      {/* Uploaded At */}
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-slate-700">
                        {uploadedAtLabel ?? <span className="text-slate-400 text-xs">—</span>}
                      </td>

                      {/* Published At */}
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-slate-700">
                        {publishedAtLabel ?? <span className="text-slate-400 text-xs">—</span>}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              navigateTo(
                                `/admin/review/${encodeURIComponent(item.notice_id)}`,
                                onNavigate
                              )
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
                          >
                            Review
                          </button>

                          {isWithdrawn ? (
                            <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-400 select-none">
                              Withdrawn
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenWithdrawDialog(item)}
                              className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-100 hover:border-red-300 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 transition-colors"
                            >
                              Withdraw Notice
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Loading status for screen readers */}
        {isLoading && (
          <div role="status" aria-live="polite" className="sr-only">
            Loading notices for management...
          </div>
        )}

        {/* Pagination Footer */}
        {showPagination && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
            <p>
              {hasActiveClientFilters ? (
                <>
                  Showing <span className="font-semibold text-slate-900">{filteredItems.length}</span>{' '}
                  matching of <span className="font-semibold text-slate-900">{startItem}</span>–
                  <span className="font-semibold text-slate-900">{endItem}</span> (
                  <span className="font-semibold text-slate-900">{pagination.total}</span> total)
                </>
              ) : (
                <>
                  Showing <span className="font-semibold text-slate-900">{startItem}</span>–
                  <span className="font-semibold text-slate-900">{endItem}</span> of{' '}
                  <span className="font-semibold text-slate-900">{pagination.total}</span> notices
                </>
              )}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviousPage}
                disabled={pagination.offset === 0}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={handleNextPage}
                disabled={!pagination.has_more}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Withdraw Notice Confirmation Dialog */}
      {withdrawTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="withdraw-dialog-title"
          aria-describedby="withdraw-dialog-description"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isWithdrawing) {
              closeWithdrawDialog();
            }
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-red-50/60 px-5 py-4">
              <div className="space-y-1">
                <h2 id="withdraw-dialog-title" className="text-base sm:text-lg font-bold text-slate-900">
                  Withdraw Notice
                </h2>
                <p id="withdraw-dialog-description" className="text-xs text-slate-600 leading-relaxed">
                  Withdrawing removes this notice from public briefing, lists, search, detail pages,
                  and Ask retrieval while preserving its audit and relationship history.
                </p>
              </div>
              <button
                type="button"
                onClick={closeWithdrawDialog}
                disabled={isWithdrawing}
                aria-label="Close dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleConfirmWithdraw} noValidate className="p-5 space-y-4">
              {/* Target Notice Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-slate-500">
                    Target Notice
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                      PUBLICATION_STATUS_STYLES[withdrawTarget.publication_status] ??
                      'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {withdrawTarget.publication_status}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 break-words">
                  {withdrawTarget.title?.trim() || 'Untitled Notice'}
                </p>
                <p className="font-mono text-[11px] text-slate-400">
                  ID: {withdrawTarget.notice_id}
                </p>
              </div>

              {/* API Error Alert */}
              {withdrawApiError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                >
                  <svg
                    className="h-4 w-4 shrink-0 text-red-600 mt-0.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span className="leading-snug">{withdrawApiError}</span>
                </div>
              )}

              {/* Required Withdrawal Reason */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="withdraw-reason-input"
                    className="block text-sm font-semibold text-slate-700"
                  >
                    Withdrawal reason <span className="text-red-600">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {withdrawReason.trim().length}/{MAX_WITHDRAW_REASON_LENGTH}
                  </span>
                </div>
                <textarea
                  ref={reasonInputRef}
                  id="withdraw-reason-input"
                  name="reason"
                  rows={3}
                  required
                  disabled={isWithdrawing}
                  value={withdrawReason}
                  onChange={handleReasonChange}
                  placeholder="e.g., Postponed by Principal"
                  aria-invalid={Boolean(withdrawValidationError)}
                  aria-describedby={
                    withdrawValidationError ? 'withdraw-reason-error' : 'withdraw-reason-hint'
                  }
                  className={`block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm resize-y focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 ${
                    withdrawValidationError
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-red-500 focus:ring-red-200'
                  }`}
                />
                {withdrawValidationError ? (
                  <p id="withdraw-reason-error" className="text-xs font-medium text-red-600">
                    {withdrawValidationError}
                  </p>
                ) : (
                  <p id="withdraw-reason-hint" className="text-xs text-slate-500">
                    Recorded with your account in the notice&apos;s audit log (minimum 3
                    characters).
                  </p>
                )}
              </div>

              {/* Dialog Footer Actions */}
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeWithdrawDialog}
                  disabled={isWithdrawing}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isWithdrawing}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {isWithdrawing && (
                    <svg
                      className="h-4 w-4 animate-spin"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                      />
                    </svg>
                  )}
                  {isWithdrawing ? 'Withdrawing...' : 'Confirm Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Error Report Inbox (Issue P4-5, API_CONTRACTS.md §§8.9 & 8.11) */}
      <div className="pt-4">
        <ErrorReportInbox onNavigate={onNavigate} />
      </div>
    </section>
  );
};

export default NoticeManagementPage;
