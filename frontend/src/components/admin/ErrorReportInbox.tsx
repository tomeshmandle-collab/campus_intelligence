import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient, ApiErrorBody } from '@/services/api';

/**
 * Controlled report status values per docs/API_CONTRACTS.md §8.11.
 */
export type ErrorReportStatus = 'open' | 'resolved' | 'dismissed';

/**
 * Single item returned by GET /api/v1/uploader/reports (§8.11).
 * Matches backend/app/schemas/uploader.py (`ErrorReportItem`).
 */
export interface ErrorReportItem {
  report_id: string;
  notice_id: string;
  notice_title: string | null;
  issue_type: string;
  description: string | null;
  status: ErrorReportStatus | string;
  created_at: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
}

/**
 * Pagination metadata per docs/API_CONTRACTS.md §3.5.
 */
export interface ErrorReportPagination {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

/**
 * Paginated response envelope for GET /api/v1/uploader/reports (§8.11).
 */
export interface ErrorReportListResponse {
  items: ErrorReportItem[];
  pagination: ErrorReportPagination;
}

/**
 * Request body for PATCH /api/v1/uploader/reports/{report_id} (§8.9).
 */
export interface ResolveErrorReportRequest {
  status: 'resolved' | 'dismissed';
  resolution_note: string | null;
}

/**
 * Response body for PATCH /api/v1/uploader/reports/{report_id} (§8.9).
 */
export interface ResolveErrorReportResponse {
  report_id: string;
  status: 'resolved' | 'dismissed';
  resolved_at: string;
}

export interface ErrorReportInboxProps {
  /** Optional SPA navigation callback matching App.tsx History API routing. */
  onNavigate?: (path: string) => void;
  /** Number of reports requested per page. Defaults to 20. */
  pageSize?: number;
}

interface ReportTabConfig {
  id: ErrorReportStatus;
  label: string;
}

interface InboxErrorState {
  kind: 'unauthorized' | 'forbidden' | 'generic';
  message: string;
}

interface ActionDialogState {
  report: ErrorReportItem;
  targetStatus: 'resolved' | 'dismissed';
}

interface ActionSuccessBanner {
  noticeTitle: string;
  status: 'resolved' | 'dismissed';
  resolvedAt: string | null;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_RESOLUTION_NOTE_LENGTH = 1000;

const REPORT_TABS: readonly ReportTabConfig[] = [
  { id: 'open', label: 'Open' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'dismissed', label: 'Dismissed' },
] as const;

/**
 * Controlled issue types per docs/API_CONTRACTS.md §7.8.
 */
const ISSUE_TYPE_META: Record<string, { label: string; className: string }> = {
  incorrect_information: {
    label: 'Incorrect information',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  broken_link_or_file: {
    label: 'Broken link or file',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  missing_dates_or_details: {
    label: 'Missing dates or details',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  duplicate_notice: {
    label: 'Duplicate notice',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  other: {
    label: 'Other',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const REPORT_STATUS_STYLES: Record<string, string> = {
  open: 'bg-amber-50 text-amber-800 border-amber-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  dismissed: 'bg-slate-100 text-slate-600 border-slate-300',
};

function navigateTo(path: string, onNavigate?: (target: string) => void): void {
  if (onNavigate) {
    onNavigate(path);
    return;
  }
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function formatIssueTypeFallback(code: string): string {
  const cleaned = code.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Other';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function getIssueTypeMeta(issueType: string): { label: string; className: string } {
  const normalized = issueType.trim().toLowerCase();
  return (
    ISSUE_TYPE_META[normalized] ?? {
      label: formatIssueTypeFallback(issueType),
      className: 'bg-slate-100 text-slate-700 border-slate-200',
    }
  );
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

function resolveListErrorState(err: unknown): InboxErrorState {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to view error reports.',
      };
    }
    if (err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to view error reports.',
      };
    }
    return {
      kind: 'generic',
      message: err.message || 'Failed to load error reports. Please try again.',
    };
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to view error reports.',
      };
    }
    if (status === 403) {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to view error reports.',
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
      message: `Failed to load error reports (HTTP ${status}). Please try again.`,
    };
  }

  return {
    kind: 'generic',
    message: 'An unexpected error occurred while loading error reports.',
  };
}

function resolveActionErrorMessage(err: unknown): string {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return 'Your session has expired. Please sign in again before updating this report.';
    }
    if (err.code === 'FORBIDDEN') {
      return 'You do not have permission to update error reports.';
    }
    if (err.code === 'NOT_FOUND') {
      return 'This error report could not be found. It may have been removed.';
    }
    if (err.code === 'CONFLICT') {
      return err.message || 'This error report has already been resolved or dismissed.';
    }
    if (err.code === 'VALIDATION_ERROR') {
      const detailText = Array.isArray(err.details)
        ? err.details
            .map((detail) => detail.issue)
            .filter(Boolean)
            .join(' ')
        : '';
      return detailText || err.message || 'Please check your resolution comment and try again.';
    }
    return err.message || 'Failed to update the error report. Please try again.';
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return 'Your session has expired. Please sign in again before updating this report.';
    }
    if (status === 403) {
      return 'You do not have permission to update error reports.';
    }
    if (status === 404) {
      return 'This error report could not be found. It may have been removed.';
    }
    if (status === 409) {
      return 'This error report has already been resolved or dismissed.';
    }
    if (status === 422) {
      return 'Invalid report update or comment length (maximum 1000 characters).';
    }
    if (!err.response) {
      return 'Unable to reach the server. Please verify the backend is running and try again.';
    }
    return `Failed to update the error report (HTTP ${status}). Please try again.`;
  }

  return 'An unexpected error occurred while updating the error report.';
}

/**
 * Staff inbox for reviewing and resolving student-submitted notice error reports.
 * Consumes:
 * - GET /api/v1/uploader/reports (docs/API_CONTRACTS.md §8.11)
 * - PATCH /api/v1/uploader/reports/{report_id} (docs/API_CONTRACTS.md §8.9)
 */
export const ErrorReportInbox: React.FC<ErrorReportInboxProps> = ({
  onNavigate,
  pageSize = DEFAULT_PAGE_SIZE,
}) => {
  const [activeStatus, setActiveStatus] = useState<ErrorReportStatus>('open');
  const [items, setItems] = useState<ErrorReportItem[]>([]);
  const [pagination, setPagination] = useState<ErrorReportPagination>({
    limit: pageSize,
    offset: 0,
    total: 0,
    has_more: false,
  });
  const [offset, setOffset] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<InboxErrorState | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Resolve / Dismiss dialog state
  const [actionDialog, setActionDialog] = useState<ActionDialogState | null>(null);
  const [resolutionNote, setResolutionNote] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [actionApiError, setActionApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successBanner, setSuccessBanner] = useState<ActionSuccessBanner | null>(null);

  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setOffset(0);
  }, [pageSize]);

  useEffect(() => {
    let isCancelled = false;
    const controller = new AbortController();

    const loadReports = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await apiClient.get<ErrorReportListResponse>('/uploader/reports', {
          params: {
            status: activeStatus,
            limit: pageSize,
            offset,
          },
          signal: controller.signal,
        });

        if (isCancelled) return;

        const data = response.data;
        const safeItems = Array.isArray(data?.items) ? data.items : [];
        const safePagination: ErrorReportPagination = {
          limit: data?.pagination?.limit ?? pageSize,
          offset: data?.pagination?.offset ?? offset,
          total: data?.pagination?.total ?? safeItems.length,
          has_more: Boolean(data?.pagination?.has_more),
        };

        // If the current page became empty after items changed status, step back to the last valid page.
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

    void loadReports();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [activeStatus, offset, pageSize, refreshTick]);

  // Focus comment input and lock background scrolling while action dialog is open
  useEffect(() => {
    if (!actionDialog) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      noteInputRef.current?.focus();
    }, 0);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [actionDialog]);

  const closeActionDialog = useCallback(() => {
    if (isSubmitting) return;
    setActionDialog(null);
    setResolutionNote('');
    setValidationError(null);
    setActionApiError(null);
  }, [isSubmitting]);

  useEffect(() => {
    if (!actionDialog) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        closeActionDialog();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actionDialog, isSubmitting, closeActionDialog]);

  const handleStatusTabChange = (status: ErrorReportStatus) => {
    if (status === activeStatus) return;
    setActiveStatus(status);
    setOffset(0);
  };

  const handleRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleOpenActionDialog = (
    report: ErrorReportItem,
    targetStatus: 'resolved' | 'dismissed'
  ) => {
    setSuccessBanner(null);
    setActionDialog({ report, targetStatus });
    setResolutionNote('');
    setValidationError(null);
    setActionApiError(null);
  };

  const handleNoteChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setResolutionNote(event.target.value);
    if (validationError) {
      setValidationError(null);
    }
    if (actionApiError) {
      setActionApiError(null);
    }
  };

  const handleSubmitAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!actionDialog || isSubmitting) return;

    const trimmedNote = resolutionNote.trim();
    if (trimmedNote.length > MAX_RESOLUTION_NOTE_LENGTH) {
      setValidationError(`Comment cannot exceed ${MAX_RESOLUTION_NOTE_LENGTH} characters.`);
      return;
    }

    setIsSubmitting(true);
    setValidationError(null);
    setActionApiError(null);

    try {
      const payload: ResolveErrorReportRequest = {
        status: actionDialog.targetStatus,
        resolution_note: trimmedNote || null,
      };

      const response = await apiClient.patch<ResolveErrorReportResponse>(
        `/uploader/reports/${encodeURIComponent(actionDialog.report.report_id)}`,
        payload
      );

      const updatedStatus = response.data?.status || actionDialog.targetStatus;
      const resolvedAt = response.data?.resolved_at ?? null;
      const targetReportId = actionDialog.report.report_id;
      const targetNoticeTitle = actionDialog.report.notice_title?.trim() || 'Untitled Notice';

      // Update the local report card in-place so the updated status and note are immediately visible.
      setItems((prev) =>
        prev.map((report) =>
          report.report_id === targetReportId
            ? {
                ...report,
                status: updatedStatus,
                resolved_at: resolvedAt,
                resolution_note: trimmedNote || null,
              }
            : report
        )
      );

      setSuccessBanner({
        noticeTitle: targetNoticeTitle,
        status: updatedStatus,
        resolvedAt,
      });
      setActionDialog(null);
      setResolutionNote('');
    } catch (err: unknown) {
      setActionApiError(resolveActionErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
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
  const isResolvingDialog = actionDialog?.targetStatus === 'resolved';

  return (
    <section className="space-y-5" aria-labelledby="error-report-inbox-heading">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2
              id="error-report-inbox-heading"
              className="text-xl font-extrabold text-slate-900 tracking-tight"
            >
              Error Report Inbox
            </h2>
            {!isLoading && !error && (
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  REPORT_STATUS_STYLES[activeStatus] ??
                  'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {pagination.total} {activeStatus}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500">
            Review error reports submitted by students. Resolving or dismissing a report does not
            modify the notice itself — use Review to correct notice fields.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors self-start sm:self-auto shrink-0"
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

      {/* Success Banner */}
      {successBanner && (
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
                Report for &ldquo;{successBanner.noticeTitle}&rdquo; marked as{' '}
                {successBanner.status}.
              </p>
              {successBanner.resolvedAt && (
                <p className="text-xs text-emerald-800">
                  Recorded at {formatTimestamp(successBanner.resolvedAt)}.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="self-end sm:self-center rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter error reports by status"
        className="flex flex-wrap gap-1 border-b border-slate-200"
      >
        {REPORT_TABS.map((tab) => {
          const isActive = activeStatus === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`report-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls="error-report-inbox-panel"
              onClick={() => handleStatusTabChange(tab.id)}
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

      {/* Report List Card Container */}
      <div
        id="error-report-inbox-panel"
        role="tabpanel"
        aria-labelledby={`report-tab-${activeStatus}`}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        {isLoading ? (
          <div role="status" aria-live="polite" className="divide-y divide-slate-200">
            <span className="sr-only">Loading error reports...</span>
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={`report-skeleton-${index}`} aria-hidden="true" className="p-5 animate-pulse space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="h-4 w-64 rounded bg-slate-200" />
                  <div className="h-5 w-28 rounded-full bg-slate-100" />
                </div>
                <div className="h-3.5 w-full max-w-xl rounded bg-slate-100" />
                <div className="h-3.5 w-3/4 max-w-md rounded bg-slate-100" />
                <div className="flex justify-end gap-2 pt-1">
                  <div className="h-8 w-28 rounded-lg bg-slate-100" />
                  <div className="h-8 w-28 rounded-lg bg-slate-200" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">
            Unable to display error reports right now.
          </div>
        ) : items.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 mb-3">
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
              No {activeStatus} error reports
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {activeStatus === 'open'
                ? 'All student-submitted error reports have been handled.'
                : `There are currently no ${activeStatus} error reports.`}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {items.map((report) => {
              const safeNoticeTitle = report.notice_title?.trim() || 'Untitled Notice';
              const issueMeta = getIssueTypeMeta(report.issue_type);
              const statusStyle =
                REPORT_STATUS_STYLES[report.status] ??
                'bg-slate-100 text-slate-700 border-slate-200';
              const submittedAt = formatTimestamp(report.created_at);
              const resolvedAt = formatTimestamp(report.resolved_at);
              const isOpen = report.status === 'open';

              return (
                <li key={report.report_id} className="p-5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    {/* Report Details */}
                    <div className="space-y-2.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${issueMeta.className}`}
                        >
                          {issueMeta.label}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${statusStyle}`}
                        >
                          {report.status}
                        </span>
                        {submittedAt && (
                          <span className="text-xs text-slate-500">
                            Submitted {submittedAt}
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {safeNoticeTitle}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          Report #{report.report_id} &bull; Notice ID: {report.notice_id}
                        </p>
                      </div>

                      {/* Student Comment (rendered safely as plain text) */}
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                          Student Comment
                        </p>
                        <p className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                          {report.description?.trim() || 'No comment provided.'}
                        </p>
                      </div>

                      {/* Resolution Metadata */}
                      {!isOpen && (resolvedAt || report.resolution_note) && (
                        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600 space-y-1">
                          {resolvedAt && (
                            <p className="font-medium text-slate-700 capitalize">
                              {report.status} on {resolvedAt}
                            </p>
                          )}
                          {report.resolution_note && (
                            <p className="whitespace-pre-wrap break-words text-slate-700">
                              <span className="font-semibold">Note:</span> {report.resolution_note}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          navigateTo(
                            `/admin/review/${encodeURIComponent(report.notice_id)}`,
                            onNavigate
                          )
                        }
                        className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 transition-colors"
                      >
                        Review Notice
                      </button>

                      {isOpen && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenActionDialog(report, 'resolved')}
                            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 transition-colors"
                          >
                            Mark Resolved
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenActionDialog(report, 'dismissed')}
                            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-1 transition-colors"
                          >
                            Dismiss Report
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Pagination Footer */}
        {showPagination && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
            <p>
              Showing <span className="font-semibold text-slate-900">{startItem}</span>–
              <span className="font-semibold text-slate-900">{endItem}</span> of{' '}
              <span className="font-semibold text-slate-900">{pagination.total}</span> reports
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

      {/* Resolve / Dismiss Confirmation Dialog */}
      {actionDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-action-dialog-title"
          aria-describedby="report-action-dialog-description"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isSubmitting) {
              closeActionDialog();
            }
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div
              className={`flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 ${
                isResolvingDialog ? 'bg-emerald-50/70' : 'bg-slate-50'
              }`}
            >
              <div className="space-y-1">
                <h3
                  id="report-action-dialog-title"
                  className="text-base sm:text-lg font-bold text-slate-900"
                >
                  {isResolvingDialog ? 'Mark Report as Resolved' : 'Dismiss Error Report'}
                </h3>
                <p
                  id="report-action-dialog-description"
                  className="text-xs text-slate-600 leading-relaxed"
                >
                  Updating a report does not modify the notice content itself. Any factual fix must
                  be made through the notice review workbench.
                </p>
              </div>
              <button
                type="button"
                onClick={closeActionDialog}
                disabled={isSubmitting}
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

            <form onSubmit={handleSubmitAction} noValidate className="p-5 space-y-4">
              {/* Target Report Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-slate-500">
                    Report #{actionDialog.report.report_id}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      getIssueTypeMeta(actionDialog.report.issue_type).className
                    }`}
                  >
                    {getIssueTypeMeta(actionDialog.report.issue_type).label}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 break-words">
                  {actionDialog.report.notice_title?.trim() || 'Untitled Notice'}
                </p>
                {actionDialog.report.description?.trim() && (
                  <p className="text-xs text-slate-600 whitespace-pre-wrap break-words line-clamp-3">
                    {actionDialog.report.description.trim()}
                  </p>
                )}
              </div>

              {/* API Error Banner */}
              {actionApiError && (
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
                  <span className="leading-snug">{actionApiError}</span>
                </div>
              )}

              {/* Resolution / Dismissal Comment */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="report-resolution-note"
                    className="block text-sm font-semibold text-slate-700"
                  >
                    Resolution comment{' '}
                    <span className="font-normal text-xs text-slate-400">(optional)</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {resolutionNote.trim().length}/{MAX_RESOLUTION_NOTE_LENGTH}
                  </span>
                </div>
                <textarea
                  ref={noteInputRef}
                  id="report-resolution-note"
                  name="resolution_note"
                  rows={3}
                  disabled={isSubmitting}
                  value={resolutionNote}
                  onChange={handleNoteChange}
                  placeholder={
                    isResolvingDialog
                      ? 'e.g., The displayed date was corrected.'
                      : 'e.g., Checked against original PDF — no error found.'
                  }
                  aria-invalid={Boolean(validationError)}
                  aria-describedby={validationError ? 'report-note-error' : 'report-note-hint'}
                  className={`block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm resize-y focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 ${
                    validationError
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-200'
                  }`}
                />
                {validationError ? (
                  <p id="report-note-error" className="text-xs font-medium text-red-600">
                    {validationError}
                  </p>
                ) : (
                  <p id="report-note-hint" className="text-xs text-slate-500">
                    Stored alongside your reviewer ID in the report audit record.
                  </p>
                )}
              </div>

              {/* Footer Actions */}
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeActionDialog}
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors ${
                    isResolvingDialog
                      ? 'bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-500'
                      : 'bg-slate-700 hover:bg-slate-800 focus:ring-slate-500'
                  }`}
                >
                  {isSubmitting && (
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
                  {isSubmitting
                    ? 'Saving...'
                    : isResolvingDialog
                    ? 'Mark Resolved'
                    : 'Dismiss Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export default ErrorReportInbox;
