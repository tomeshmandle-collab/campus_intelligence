import React, { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient, ApiErrorBody } from '@/services/api';

/**
 * Pagination metadata per docs/API_CONTRACTS.md §3.5.
 */
export interface ReviewQueuePagination {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

/**
 * Single item returned by GET /api/v1/uploader/review-queue.
 *
 * Matches docs/API_CONTRACTS.md §8.3 and backend/app/schemas/uploader.py.
 * `notice_date` and `uploaded_at` are optional because the current §8.3 contract
 * returns `updated_at` rather than `notice_date` or `uploaded_at`.
 */
export interface ReviewQueueItem {
  notice_id: string;
  title: string | null;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  publication_status: 'held' | 'published' | 'withdrawn' | string;
  hold_reason: string | null;
  review_reasons?: string[];
  updated_at: string | null;
  notice_date?: string | null;
  uploaded_at?: string | null;
}

/**
 * Response envelope for GET /api/v1/uploader/review-queue.
 */
export interface ReviewQueueResponse {
  items: ReviewQueueItem[];
  pagination: ReviewQueuePagination;
}

export interface ReviewQueuePageProps {
  /** Optional SPA navigation callback matching App.tsx History API routing. */
  onNavigate?: (path: string) => void;
  /** Number of notices requested per page. Defaults to 20. */
  pageSize?: number;
}

interface ReasonBadgeMeta {
  label: string;
  className: string;
  description: string;
}

const DEFAULT_PAGE_SIZE = 20;

const BADGE_STYLES = {
  danger: 'bg-red-50 text-red-700 border-red-200 ring-1 ring-red-600/10',
  warning: 'bg-amber-50 text-amber-800 border-amber-200 ring-1 ring-amber-600/10',
  orange: 'bg-orange-50 text-orange-800 border-orange-200 ring-1 ring-orange-600/10',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200 ring-1 ring-slate-500/10',
  info: 'bg-indigo-50 text-indigo-700 border-indigo-200 ring-1 ring-indigo-600/10',
} as const;

const REASON_BADGE_MAP: Record<string, ReasonBadgeMeta> = {
  unreliable_ocr: {
    label: 'OCR Uncertain',
    className: BADGE_STYLES.orange,
    description: 'OCR failed or produced unreliable text on one or more pages.',
  },
  ocr_uncertain_or_unreadable: {
    label: 'OCR Uncertain',
    className: BADGE_STYLES.orange,
    description: 'OCR failed or produced unreliable text on one or more pages.',
  },
  ocr_uncertain: {
    label: 'OCR Uncertain',
    className: BADGE_STYLES.orange,
    description: 'OCR failed or produced unreliable text on one or more pages.',
  },
  deadline_prior_to_notice_date: {
    label: 'Conflicting Dates',
    className: BADGE_STYLES.danger,
    description: 'Deadline date is earlier than the notice issue date.',
  },
  conflicting_dates: {
    label: 'Conflicting Dates',
    className: BADGE_STYLES.danger,
    description: 'Extracted dates conflict and require verification.',
  },
  low_extraction_confidence: {
    label: 'Low Confidence',
    className: BADGE_STYLES.warning,
    description: 'AI extraction confidence is below the automatic publication threshold.',
  },
  low_confidence: {
    label: 'Low Confidence',
    className: BADGE_STYLES.warning,
    description: 'AI extraction confidence is below the automatic publication threshold.',
  },
  missing_notice_date: {
    label: 'Missing Date',
    className: BADGE_STYLES.warning,
    description: 'Notice issue date is missing and must be verified.',
  },
  missing_title: {
    label: 'Missing Title',
    className: BADGE_STYLES.danger,
    description: 'Notice title is missing.',
  },
  missing_category: {
    label: 'Missing Category',
    className: BADGE_STYLES.warning,
    description: 'Notice category is missing.',
  },
  missing_summary: {
    label: 'Missing Summary',
    className: BADGE_STYLES.neutral,
    description: 'Notice summary is missing.',
  },
  missing_field_evidence: {
    label: 'Missing Evidence',
    className: BADGE_STYLES.orange,
    description: 'One or more critical fields lack supporting source evidence.',
  },
  invalid_evidence_page: {
    label: 'Invalid Evidence Page',
    className: BADGE_STYLES.danger,
    description: 'Extracted evidence references an invalid page number.',
  },
  unverified_field_evidence: {
    label: 'Unverified Evidence',
    className: BADGE_STYLES.orange,
    description: 'Extracted evidence quote could not be verified against page text.',
  },
  ai_extraction_failed: {
    label: 'AI Extraction Failed',
    className: BADGE_STYLES.danger,
    description: 'Automated AI extraction failed and requires manual review or retry.',
  },
  empty_extracted_text: {
    label: 'Empty Text',
    className: BADGE_STYLES.danger,
    description: 'No extractable text was found in the uploaded document.',
  },
};

const PROCESSING_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  pending: {
    label: 'Processing: Pending',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  processing: {
    label: 'Processing: In Progress',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  completed: {
    label: 'Processing: Completed',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  failed: {
    label: 'Processing: Failed',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

const PUBLICATION_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  held: {
    label: 'Held',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  published: {
    label: 'Published',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  withdrawn: {
    label: 'Withdrawn',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

function navigateTo(path: string, onNavigate?: (target: string) => void): void {
  if (onNavigate) {
    onNavigate(path);
    return;
  }
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function formatReasonFallback(code: string): string {
  const cleaned = code.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Needs Review';
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function getReasonBadges(item: ReviewQueueItem): ReasonBadgeMeta[] {
  const rawReasons = Array.isArray(item.review_reasons) ? item.review_reasons : [];
  if (rawReasons.length > 0) {
    const seen = new Set<string>();
    const badges: ReasonBadgeMeta[] = [];

    for (const reason of rawReasons) {
      const normalized = reason.trim().toLowerCase();
      if (!normalized) continue;

      const meta = REASON_BADGE_MAP[normalized] ?? {
        label: formatReasonFallback(reason),
        className: BADGE_STYLES.neutral,
        description: item.hold_reason || formatReasonFallback(reason),
      };

      // Deduplicate aliases that resolve to the same display label (e.g., OCR variants)
      if (!seen.has(meta.label)) {
        seen.add(meta.label);
        badges.push(meta);
      }
    }

    if (badges.length > 0) return badges;
  }

  if (item.processing_status === 'failed') {
    return [
      {
        label: 'Processing Failed',
        className: BADGE_STYLES.danger,
        description: item.hold_reason || 'Processing failed and requires attention or retry.',
      },
    ];
  }

  if (item.hold_reason && item.hold_reason.trim()) {
    return [
      {
        label: 'Hold for Review',
        className: BADGE_STYLES.warning,
        description: item.hold_reason,
      },
    ];
  }

  return [
    {
      label: 'Awaiting Review',
      className: BADGE_STYLES.info,
      description: 'This notice is held pending uploader review.',
    },
  ];
}

function formatDateOnly(dateStr?: string | null): string | null {
  if (!dateStr || !dateStr.trim()) return null;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    return parsed.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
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

interface QueueErrorState {
  kind: 'unauthorized' | 'forbidden' | 'generic';
  message: string;
}

function resolveErrorState(err: unknown): QueueErrorState {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to view the review queue.',
      };
    }
    if (err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to access the staff review queue.',
      };
    }
    return {
      kind: 'generic',
      message: err.message || 'Failed to load the review queue. Please try again.',
    };
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to view the review queue.',
      };
    }
    if (status === 403) {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to access the staff review queue.',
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
      message: `Failed to load the review queue (HTTP ${status}). Please try again.`,
    };
  }

  return {
    kind: 'generic',
    message: 'An unexpected error occurred while loading the review queue.',
  };
}

/**
 * Staff review queue page listing held and failed notices awaiting verification.
 * Consumes GET /api/v1/uploader/review-queue per docs/API_CONTRACTS.md §8.3.
 */
export const ReviewQueuePage: React.FC<ReviewQueuePageProps> = ({
  onNavigate,
  pageSize = DEFAULT_PAGE_SIZE,
}) => {
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [pagination, setPagination] = useState<ReviewQueuePagination>({
    limit: pageSize,
    offset: 0,
    total: 0,
    has_more: false,
  });
  const [offset, setOffset] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<QueueErrorState | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  useEffect(() => {
    setOffset(0);
  }, [pageSize]);

  useEffect(() => {
    let isCancelled = false;
    const controller = new AbortController();

    const loadQueue = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await apiClient.get<ReviewQueueResponse>('/uploader/review-queue', {
          params: { limit: pageSize, offset },
          signal: controller.signal,
        });

        if (isCancelled) return;

        const data = response.data;
        const safeItems = Array.isArray(data?.items) ? data.items : [];
        const safePagination: ReviewQueuePagination = {
          limit: data?.pagination?.limit ?? pageSize,
          offset: data?.pagination?.offset ?? offset,
          total: data?.pagination?.total ?? safeItems.length,
          has_more: Boolean(data?.pagination?.has_more),
        };

        // If the current page became empty after items left the queue, step back to the last valid page.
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
        setError(resolveErrorState(err));
        setItems([]);
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadQueue();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [offset, pageSize, refreshTick]);

  const handleRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleReviewNotice = useCallback(
    (noticeId: string) => {
      navigateTo(`/admin/review/${encodeURIComponent(noticeId)}`, onNavigate);
    },
    [onNavigate]
  );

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

  return (
    <section className="space-y-6" aria-labelledby="review-queue-heading">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1
              id="review-queue-heading"
              className="text-2xl font-extrabold text-slate-900 tracking-tight"
            >
              Review Queue
            </h1>
            {!isLoading && !error && (
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                {pagination.total} awaiting review
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500">
            Inspect held or failed notices, verify extracted fields against original PDFs, and
            approve notices for publication.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors self-start sm:self-auto"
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
      </header>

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

      {/* Queue Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Title
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Notice Date
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Review Reasons
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap"
                >
                  Uploaded At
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
                Array.from({ length: 4 }).map((_, index) => (
                  <tr
                    key={`skeleton-${index}`}
                    aria-hidden="true"
                    className="animate-pulse"
                  >
                    <td className="px-5 py-4">
                      <div className="h-4 w-56 rounded bg-slate-200" />
                      <div className="mt-2 flex gap-2">
                        <div className="h-4 w-24 rounded-full bg-slate-100" />
                        <div className="h-4 w-14 rounded-full bg-slate-100" />
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-4 w-24 rounded bg-slate-200" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex gap-1.5">
                        <div className="h-5 w-24 rounded-full bg-slate-200" />
                        <div className="h-5 w-20 rounded-full bg-slate-100" />
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="h-4 w-32 rounded bg-slate-200" />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="ml-auto h-8 w-28 rounded-lg bg-slate-200" />
                    </td>
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-sm text-slate-500">
                    Unable to display queued notices right now.
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-14 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 mb-3">
                      <svg
                        className="h-6 w-6"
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
                    </div>
                    <p className="text-sm font-semibold text-slate-900">
                      No notices awaiting review
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      All held and failed notices have been reviewed. Check back after new uploads
                      are processed.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const safeTitle = item.title?.trim() || 'Untitled Notice';
                  const formattedNoticeDate = formatDateOnly(item.notice_date);
                  const hasUploadedAt = Boolean(item.uploaded_at && item.uploaded_at.trim());
                  const formattedTimestamp = formatTimestamp(
                    hasUploadedAt ? item.uploaded_at : item.updated_at
                  );
                  const reasonBadges = getReasonBadges(item);
                  const processingMeta = PROCESSING_STATUS_STYLES[item.processing_status] ?? {
                    label: `Processing: ${item.processing_status}`,
                    className: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const publicationMeta = PUBLICATION_STATUS_STYLES[item.publication_status] ?? {
                    label: item.publication_status,
                    className: 'bg-slate-100 text-slate-700 border-slate-200',
                  };

                  return (
                    <tr
                      key={item.notice_id}
                      className="hover:bg-slate-50/80 transition-colors align-top"
                    >
                      {/* Title + separate processing & publication states */}
                      <td className="px-5 py-4 max-w-sm">
                        <div className="space-y-1.5">
                          <p className="text-sm font-semibold text-slate-900 leading-snug break-words">
                            {safeTitle}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${processingMeta.className}`}
                            >
                              {processingMeta.label}
                            </span>
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${publicationMeta.className}`}
                            >
                              {publicationMeta.label}
                            </span>
                          </div>
                          {item.hold_reason && (
                            <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
                              {item.hold_reason}
                            </p>
                          )}
                        </div>
                      </td>

                      {/* Notice Date (not fabricated when omitted by backend contract) */}
                      <td className="px-5 py-4 whitespace-nowrap text-sm">
                        {formattedNoticeDate ? (
                          <span className="text-slate-700 font-medium">{formattedNoticeDate}</span>
                        ) : (
                          <span
                            title="Notice date is not included in the review-queue API response. Open review detail to inspect."
                            className="text-slate-400 italic text-xs"
                          >
                            Not provided
                          </span>
                        )}
                      </td>

                      {/* Review Reasons Badges */}
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap gap-1.5 max-w-xs">
                          {reasonBadges.map((badge) => (
                            <span
                              key={badge.label}
                              title={badge.description}
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          ))}
                        </div>
                      </td>

                      {/* Uploaded At (falls back transparently to updated_at per API_CONTRACTS.md §8.3) */}
                      <td className="px-5 py-4 whitespace-nowrap text-sm">
                        {formattedTimestamp ? (
                          <div className="space-y-0.5">
                            <p className="text-slate-700">{formattedTimestamp}</p>
                            {!hasUploadedAt && (
                              <p
                                title="API §8.3 returns updated_at rather than uploaded_at."
                                className="text-[11px] text-slate-400"
                              >
                                Last updated
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 whitespace-nowrap text-right">
                        <button
                          type="button"
                          onClick={() => handleReviewNotice(item.notice_id)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
                        >
                          Review Notice
                          <svg
                            className="h-3.5 w-3.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <line x1="5" y1="12" x2="19" y2="12" />
                            <polyline points="12 5 19 12 12 19" />
                          </svg>
                        </button>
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
            Loading notices awaiting review...
          </div>
        )}

        {/* Pagination Footer */}
        {showPagination && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
            <p>
              Showing <span className="font-semibold text-slate-900">{startItem}</span>–
              <span className="font-semibold text-slate-900">{endItem}</span> of{' '}
              <span className="font-semibold text-slate-900">{pagination.total}</span> notices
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
    </section>
  );
};

export default ReviewQueuePage;
