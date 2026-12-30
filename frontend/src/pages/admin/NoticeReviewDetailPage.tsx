import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient, ApiErrorBody } from '@/services/api';

/**
 * Controlled audience values per docs/API_CONTRACTS.md §5.1.
 * `unspecified` is distinct from `all` and must never default to `all`.
 */
export const AUDIENCE_OPTIONS = [
  { id: 'student', label: 'Students' },
  { id: 'faculty', label: 'Faculty' },
  { id: 'staff', label: 'Staff' },
  { id: 'all', label: 'Everyone' },
  { id: 'unspecified', label: 'Not specified' },
] as const;

/**
 * Controlled category values per docs/API_CONTRACTS.md §5.2.
 */
export const CATEGORY_OPTIONS = [
  { id: 'academic', label: 'Academic' },
  { id: 'examination', label: 'Examination' },
  { id: 'admissions', label: 'Admissions' },
  { id: 'events_workshops', label: 'Events and workshops' },
  { id: 'faculty', label: 'Faculty' },
  { id: 'administration', label: 'Administration' },
  { id: 'general', label: 'General' },
  { id: 'other', label: 'Other' },
] as const;

export interface ReviewValidationIssue {
  field: string;
  message: string;
  source_page?: number | null;
}

export interface ReviewValidationSummary {
  issues: ReviewValidationIssue[];
  review_reasons?: string[];
}

export interface ReviewSourcePreview {
  filename: string;
  page_count: number;
  preview_url: string | null;
}

export interface ReviewPageItem {
  page_number: number;
  extracted_text: string;
  is_scanned: boolean;
}

export interface ReviewFieldSource {
  field_name: string;
  value_text: string | null;
  source_page: number | null;
  source_quote: string | null;
  extraction_method: string;
  verified: boolean;
  human_edited: boolean;
}

export interface ReviewRelationItem {
  relation_id: number;
  relation: string;
  earlier_notice_id: string;
  later_notice_id: string;
  evidence_page: number | null;
  evidence_text: string | null;
  confirmed: boolean;
}

export interface ReviewNoticeSummary {
  id: string;
  title: string | null;
  notice_date?: string | null;
  deadline_date?: string | null;
  audience?: string;
  audiences?: string[];
  category: string | null;
  summary: string | null;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  publication_status: 'held' | 'published' | 'withdrawn' | string;
  relationship_status: string;
  review_reasons?: string[];
  created_at?: string | null;
  updated_at?: string | null;
}

/**
 * Full review detail payload matching docs/API_CONTRACTS.md §8.4
 * and backend/app/schemas/uploader.py (`ReviewDetailResponse`).
 */
export interface ReviewDetailResponse {
  notice: ReviewNoticeSummary;
  validation: ReviewValidationSummary;
  source: ReviewSourcePreview;
  pages?: ReviewPageItem[];
  field_sources?: ReviewFieldSource[];
  field_evidence?: Record<string, Record<string, unknown>>;
  relations?: ReviewRelationItem[];
  processing_history?: Record<string, unknown>[];
  edit_history?: Record<string, unknown>[];
}

export interface ExtractedFieldsFormState {
  title: string;
  notice_date: string;
  deadline_date: string;
  category: string;
  audience: string;
  summary: string;
}

export interface NoticeReviewDetailPageProps {
  /** Notice ID to inspect. When omitted, extracted from `/admin/review/:id`. */
  noticeId?: string;
  /** Optional SPA navigation callback matching App.tsx History API routing. */
  onNavigate?: (path: string) => void;
}

interface ReasonBadgeMeta {
  label: string;
  className: string;
  description: string;
}

const BADGE_STYLES = {
  danger: 'bg-red-50 text-red-700 border-red-200 ring-1 ring-red-600/10',
  warning: 'bg-amber-50 text-amber-800 border-amber-200 ring-1 ring-amber-600/10',
  orange: 'bg-orange-50 text-orange-800 border-orange-200 ring-1 ring-orange-600/10',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200 ring-1 ring-slate-500/10',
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

function extractNoticeIdFromPath(): string | null {
  const match = window.location.pathname.match(/^\/admin\/review\/([^/?#]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function normalizeDateInput(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function sanitizePreviewUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatReasonFallback(code: string): string {
  const cleaned = code.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Needs Review';
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function getReasonBadges(reasons: string[]): ReasonBadgeMeta[] {
  const seen = new Set<string>();
  const badges: ReasonBadgeMeta[] = [];

  for (const reason of reasons) {
    const normalized = reason.trim().toLowerCase();
    if (!normalized) continue;

    const meta = REASON_BADGE_MAP[normalized] ?? {
      label: formatReasonFallback(reason),
      className: BADGE_STYLES.neutral,
      description: formatReasonFallback(reason),
    };

    if (!seen.has(meta.label)) {
      seen.add(meta.label);
      badges.push(meta);
    }
  }

  return badges;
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

function buildInitialFormState(notice: ReviewNoticeSummary): ExtractedFieldsFormState {
  const resolvedAudience =
    typeof notice.audience === 'string' && notice.audience.trim()
      ? notice.audience.trim()
      : Array.isArray(notice.audiences) && notice.audiences.length > 0 && notice.audiences[0].trim()
      ? notice.audiences[0].trim()
      : 'unspecified';

  return {
    title: notice.title ?? '',
    notice_date: normalizeDateInput(notice.notice_date),
    deadline_date: normalizeDateInput(notice.deadline_date),
    category: notice.category ?? '',
    audience: resolvedAudience,
    summary: notice.summary ?? '',
  };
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

interface DetailErrorState {
  kind: 'unauthorized' | 'forbidden' | 'not_found' | 'generic';
  message: string;
}

function resolveErrorState(err: unknown): DetailErrorState {
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to review this notice.',
      };
    }
    if (err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to review notices.',
      };
    }
    if (err.code === 'NOT_FOUND') {
      return {
        kind: 'not_found',
        message: 'This notice could not be found. It may have been removed or the link is invalid.',
      };
    }
    return {
      kind: 'generic',
      message: err.message || 'Failed to load notice review details. Please try again.',
    };
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return {
        kind: 'unauthorized',
        message: 'Your session is missing or has expired. Please sign in to review this notice.',
      };
    }
    if (status === 403) {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to review notices.',
      };
    }
    if (status === 404) {
      return {
        kind: 'not_found',
        message: 'This notice could not be found. It may have been removed or the link is invalid.',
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
      message: `Failed to load notice review details (HTTP ${status}). Please try again.`,
    };
  }

  return {
    kind: 'generic',
    message: 'An unexpected error occurred while loading notice review details.',
  };
}

/**
 * Side-by-side notice review workbench for authorized staff.
 * Consumes GET /api/v1/uploader/notices/{notice_id} per docs/API_CONTRACTS.md §8.4.
 */
export const NoticeReviewDetailPage: React.FC<NoticeReviewDetailPageProps> = ({
  noticeId,
  onNavigate,
}) => {
  const resolvedNoticeId = noticeId?.trim() || extractNoticeIdFromPath() || '';

  const [detail, setDetail] = useState<ReviewDetailResponse | null>(null);
  const [formState, setFormState] = useState<ExtractedFieldsFormState>({
    title: '',
    notice_date: '',
    deadline_date: '',
    category: '',
    audience: 'unspecified',
    summary: '',
  });
  const [leftPaneView, setLeftPaneView] = useState<'pdf' | 'text'>('pdf');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<DetailErrorState | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  useEffect(() => {
    if (!resolvedNoticeId) {
      setIsLoading(false);
      setDetail(null);
      setError({
        kind: 'not_found',
        message: 'No notice ID was provided in the review URL.',
      });
      return;
    }

    let isCancelled = false;
    const controller = new AbortController();

    const loadDetail = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await apiClient.get<ReviewDetailResponse>(
          `/uploader/notices/${encodeURIComponent(resolvedNoticeId)}`,
          { signal: controller.signal }
        );

        if (isCancelled) return;

        const data = response.data;
        if (!data?.notice) {
          setError({
            kind: 'generic',
            message: 'Received an incomplete review payload from the server.',
          });
          setDetail(null);
          return;
        }

        setDetail(data);
        setFormState(buildInitialFormState(data.notice));
      } catch (err: unknown) {
        if (isCancelled) return;
        if (isAxiosError(err) && err.code === 'ERR_CANCELED') return;
        setError(resolveErrorState(err));
        setDetail(null);
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadDetail();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [resolvedNoticeId, refreshTick]);

  const handleRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleBackToQueue = useCallback(() => {
    navigateTo('/admin/review', onNavigate);
  }, [onNavigate]);

  const handleFieldChange =
    <K extends keyof ExtractedFieldsFormState>(field: K) =>
    (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
    ) => {
      const value = e.target.value;
      setFormState((prev) => ({ ...prev, [field]: value }));
    };

  const reviewReasons = useMemo(() => {
    if (!detail) return [];
    const fromValidation = Array.isArray(detail.validation?.review_reasons)
      ? detail.validation.review_reasons
      : [];
    const fromNotice = Array.isArray(detail.notice?.review_reasons)
      ? detail.notice.review_reasons
      : [];
    return Array.from(new Set([...fromValidation, ...fromNotice]));
  }, [detail]);

  const validationIssues = useMemo(
    () => (Array.isArray(detail?.validation?.issues) ? detail.validation.issues : []),
    [detail]
  );

  const reasonBadges = useMemo(() => getReasonBadges(reviewReasons), [reviewReasons]);

  const issuesByField = useMemo(() => {
    const map: Record<string, ReviewValidationIssue[]> = {};
    for (const issue of validationIssues) {
      const key = issue.field.trim().toLowerCase();
      if (!map[key]) map[key] = [];
      map[key].push(issue);
    }
    return map;
  }, [validationIssues]);

  const safePreviewUrl = useMemo(
    () => sanitizePreviewUrl(detail?.source?.preview_url),
    [detail]
  );

  const extractedPages = useMemo(
    () => (Array.isArray(detail?.pages) ? detail.pages : []),
    [detail]
  );

  const hasAttentionItems = reasonBadges.length > 0 || validationIssues.length > 0;
  const notice = detail?.notice;
  const processingMeta = notice
    ? PROCESSING_STATUS_STYLES[notice.processing_status] ?? {
        label: `Processing: ${notice.processing_status}`,
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      }
    : null;
  const publicationMeta = notice
    ? PUBLICATION_STATUS_STYLES[notice.publication_status] ?? {
        label: notice.publication_status,
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      }
    : null;

  const getFieldInputClasses = (hasIssue: boolean) =>
    `block w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-colors focus:outline-none focus:ring-2 ${
      hasIssue
        ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-200'
        : 'border-slate-300 bg-white focus:border-indigo-500 focus:ring-indigo-200'
    }`;

  const renderFieldLabel = (
    htmlFor: string,
    label: string,
    fieldKey: string,
    optional = false
  ) => {
    const fieldIssues = issuesByField[fieldKey] ?? [];
    const hasIssue = fieldIssues.length > 0;
    return (
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-700">
          {label}
          {optional && <span className="ml-1 font-normal text-slate-400 text-xs">(optional)</span>}
        </label>
        {hasIssue && (
          <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
            Needs attention
          </span>
        )}
      </div>
    );
  };

  const renderFieldIssues = (fieldKey: string) => {
    const fieldIssues = issuesByField[fieldKey] ?? [];
    if (fieldIssues.length === 0) return null;
    return (
      <ul className="space-y-1 pt-0.5">
        {fieldIssues.map((issue, idx) => (
          <li key={`${fieldKey}-${idx}`} className="text-xs font-medium text-amber-800">
            {issue.message}
            {typeof issue.source_page === 'number' && (
              <span className="ml-1 text-amber-700/90">(Page {issue.source_page})</span>
            )}
          </li>
        ))}
      </ul>
    );
  };

  const hasCustomCategory = Boolean(
    formState.category && !CATEGORY_OPTIONS.some((option) => option.id === formState.category)
  );
  const hasCustomAudience = Boolean(
    formState.audience && !AUDIENCE_OPTIONS.some((option) => option.id === formState.audience)
  );

  const formattedUpdatedAt = formatTimestamp(notice?.updated_at);

  return (
    <section className="space-y-5" aria-labelledby="review-detail-heading">
      {/* Header Bar */}
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-2 min-w-0">
          <button
            type="button"
            onClick={handleBackToQueue}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors"
          >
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
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            Back to Review Queue
          </button>

          <h1
            id="review-detail-heading"
            className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight break-words"
          >
            {isLoading
              ? 'Loading notice...'
              : notice?.title?.trim() || 'Untitled Notice'}
          </h1>

          {notice && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {processingMeta && (
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 font-medium ${processingMeta.className}`}
                >
                  {processingMeta.label}
                </span>
              )}
              {publicationMeta && (
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 font-medium ${publicationMeta.className}`}
                >
                  {publicationMeta.label}
                </span>
              )}
              {notice.relationship_status && notice.relationship_status !== 'current' && (
                <span className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-medium capitalize text-indigo-700">
                  {notice.relationship_status}
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-400">
                ID: {notice.id}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isLoading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0 self-start"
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

      {/* Error State */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800"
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
                className="inline-flex items-center justify-center rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 transition-colors"
              >
                Sign In
              </button>
            ) : error.kind === 'not_found' ? (
              <button
                type="button"
                onClick={handleBackToQueue}
                className="inline-flex items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                Return to Queue
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex items-center justify-center rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
              >
                Try Again
              </button>
            )}
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <div role="status" aria-live="polite" className="space-y-5 animate-pulse">
          <span className="sr-only">Loading notice review workbench...</span>
          <div className="h-24 rounded-xl bg-amber-50 border border-amber-200" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-[60vh] rounded-2xl bg-slate-200" />
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={`field-skel-${idx}`} className="space-y-2">
                  <div className="h-4 w-28 rounded bg-slate-200" />
                  <div
                    className={`${idx === 5 ? 'h-24' : 'h-10'} w-full rounded-lg bg-slate-100`}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      {!isLoading && !error && detail && notice && (
        <>
          {/* Top Review Attention Banner */}
          {hasAttentionItems ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-4 sm:px-5 space-y-3"
            >
              <div className="flex items-start gap-3">
                <svg
                  className="h-5 w-5 shrink-0 text-amber-700 mt-0.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <div className="space-y-2.5 min-w-0 flex-1">
                  <div>
                    <h2 className="text-sm font-bold text-amber-950">
                      Staff Attention Required
                    </h2>
                    <p className="text-xs text-amber-900/90 mt-0.5">
                      Verify the highlighted items below against the original uploaded PDF before
                      approving this notice.
                    </p>
                  </div>

                  {reasonBadges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {reasonBadges.map((badge) => (
                        <span
                          key={badge.label}
                          title={badge.description}
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      ))}
                    </div>
                  )}

                  {validationIssues.length > 0 && (
                    <ul className="space-y-1 text-xs text-amber-950 list-disc list-inside">
                      {validationIssues.map((issue, index) => (
                        <li key={`${issue.field}-${index}`}>
                          <span className="font-semibold">
                            {formatReasonFallback(issue.field)}:
                          </span>{' '}
                          {issue.message}
                          {typeof issue.source_page === 'number' && (
                            <span className="ml-1 text-amber-800">
                              (Page {issue.source_page})
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ) : notice.processing_status === 'failed' ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-900"
            >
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
              <div>
                <p className="font-semibold">Processing failed for this notice</p>
                <p className="text-xs text-red-800 mt-0.5">
                  Automated extraction could not complete. Inspect the original document and retry
                  processing or enter the required fields manually.
                </p>
              </div>
            </div>
          ) : (
            <div
              role="status"
              className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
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
              <p className="text-xs sm:text-sm leading-snug">
                No blocking review reasons are currently flagged. Compare the extracted fields
                against the original PDF before approving.
              </p>
            </div>
          )}

          {/* Split-Screen Workbench: 50/50 on desktop, stacked on mobile */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Left Pane: Embedded Original PDF Viewer */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    Original Document
                  </h2>
                  <p className="text-xs text-slate-500 truncate" title={detail.source.filename}>
                    {detail.source.filename}
                    {detail.source.page_count > 0 && (
                      <>
                        {' '}
                        &bull; {detail.source.page_count}{' '}
                        {detail.source.page_count === 1 ? 'page' : 'pages'}
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {extractedPages.length > 0 && (
                    <div
                      role="tablist"
                      aria-label="Document view mode"
                      className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={leftPaneView === 'pdf'}
                        onClick={() => setLeftPaneView('pdf')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                          leftPaneView === 'pdf'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={leftPaneView === 'text'}
                        onClick={() => setLeftPaneView('text')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                          leftPaneView === 'text'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Text
                      </button>
                    </div>
                  )}

                  {safePreviewUrl && (
                    <a
                      href={safePreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      Open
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
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                        <polyline points="15 3 21 3 21 9" />
                        <line x1="10" y1="14" x2="21" y2="3" />
                      </svg>
                    </a>
                  )}
                </div>
              </div>

              {leftPaneView === 'text' && extractedPages.length > 0 ? (
                <div className="max-h-[75vh] overflow-y-auto divide-y divide-slate-200 bg-slate-50/60">
                  {extractedPages.map((page) => (
                    <article key={page.page_number} className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                          Page {page.page_number}
                        </h3>
                        {page.is_scanned && (
                          <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                            Scanned / OCR
                          </span>
                        )}
                      </div>
                      <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
                        {page.extracted_text.trim() || 'No text extracted for this page.'}
                      </pre>
                    </article>
                  ))}
                </div>
              ) : safePreviewUrl ? (
                <div className="bg-slate-100">
                  <iframe
                    src={safePreviewUrl}
                    title={`Original PDF: ${detail.source.filename}`}
                    className="block w-full h-[65vh] lg:h-[75vh] border-0 bg-slate-100"
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center px-6 py-20 text-center bg-slate-50">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 mb-3">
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
                    </svg>
                  </div>
                  <p className="text-sm font-semibold text-slate-800">
                    PDF preview unavailable
                  </p>
                  <p className="mt-1 text-xs text-slate-500 max-w-xs">
                    A short-lived preview URL was not returned for this document. Try refreshing or
                    switch to extracted text if available.
                  </p>
                  {extractedPages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLeftPaneView('text')}
                      className="mt-4 inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      View Extracted Text
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right Pane: Extracted Fields Form */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
                <h2 className="text-sm font-bold text-slate-900">Extracted Fields</h2>
                <p className="text-xs text-slate-500">
                  Compare each candidate field against the original notice on the left.
                </p>
              </div>

              <form
                onSubmit={(e) => e.preventDefault()}
                className="p-5 space-y-4"
                aria-label="Extracted notice fields"
              >
                {/* Title */}
                <div className="space-y-1.5">
                  {renderFieldLabel('review-field-title', 'Title', 'title')}
                  <input
                    id="review-field-title"
                    name="title"
                    type="text"
                    value={formState.title}
                    onChange={handleFieldChange('title')}
                    placeholder="Enter notice title"
                    className={getFieldInputClasses(Boolean(issuesByField.title?.length))}
                  />
                  {renderFieldIssues('title')}
                </div>

                {/* Dates Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Notice Date */}
                  <div className="space-y-1.5">
                    {renderFieldLabel('review-field-notice-date', 'Notice Date', 'notice_date')}
                    <input
                      id="review-field-notice-date"
                      name="notice_date"
                      type="date"
                      value={formState.notice_date}
                      onChange={handleFieldChange('notice_date')}
                      className={getFieldInputClasses(Boolean(issuesByField.notice_date?.length))}
                    />
                    {renderFieldIssues('notice_date')}
                  </div>

                  {/* Deadline Date */}
                  <div className="space-y-1.5">
                    {renderFieldLabel(
                      'review-field-deadline-date',
                      'Deadline Date',
                      'deadline_date',
                      true
                    )}
                    <input
                      id="review-field-deadline-date"
                      name="deadline_date"
                      type="date"
                      value={formState.deadline_date}
                      onChange={handleFieldChange('deadline_date')}
                      className={getFieldInputClasses(Boolean(issuesByField.deadline_date?.length))}
                    />
                    {renderFieldIssues('deadline_date')}
                  </div>
                </div>

                {/* Category & Audience Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Category */}
                  <div className="space-y-1.5">
                    {renderFieldLabel('review-field-category', 'Category', 'category')}
                    <select
                      id="review-field-category"
                      name="category"
                      value={formState.category}
                      onChange={handleFieldChange('category')}
                      className={getFieldInputClasses(Boolean(issuesByField.category?.length))}
                    >
                      <option value="">Not specified</option>
                      {hasCustomCategory && (
                        <option value={formState.category}>
                          {formatReasonFallback(formState.category)}
                        </option>
                      )}
                      {CATEGORY_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {renderFieldIssues('category')}
                  </div>

                  {/* Audience */}
                  <div className="space-y-1.5">
                    {renderFieldLabel('review-field-audience', 'Audience', 'audience')}
                    <select
                      id="review-field-audience"
                      name="audience"
                      value={formState.audience}
                      onChange={handleFieldChange('audience')}
                      className={getFieldInputClasses(Boolean(issuesByField.audience?.length))}
                    >
                      {hasCustomAudience && (
                        <option value={formState.audience}>
                          {formatReasonFallback(formState.audience)}
                        </option>
                      )}
                      {AUDIENCE_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {renderFieldIssues('audience')}
                  </div>
                </div>

                {/* Summary */}
                <div className="space-y-1.5">
                  {renderFieldLabel('review-field-summary', 'Summary', 'summary')}
                  <textarea
                    id="review-field-summary"
                    name="summary"
                    rows={5}
                    value={formState.summary}
                    onChange={handleFieldChange('summary')}
                    placeholder="Concise source-faithful summary of the notice"
                    className={`${getFieldInputClasses(
                      Boolean(issuesByField.summary?.length)
                    )} resize-y`}
                  />
                  {renderFieldIssues('summary')}
                </div>

                {/* Subtle Form Footer Metadata */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 space-y-1">
                  <p className="font-medium text-slate-700">
                    Edits made in this view are not saved yet.
                  </p>
                  <p className="text-slate-500">
                    The original uploaded PDF remains authoritative and is never overwritten.
                    {formattedUpdatedAt && (
                      <>
                        {' '}
                        Last updated: <span className="text-slate-700">{formattedUpdatedAt}</span>.
                      </>
                    )}
                  </p>
                </div>
              </form>
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default NoticeReviewDetailPage;
