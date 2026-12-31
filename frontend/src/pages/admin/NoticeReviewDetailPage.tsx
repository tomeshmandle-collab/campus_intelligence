import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

export interface RelationshipActionResponse {
  relation_id: number;
  outcome: 'confirmed' | 'rejected';
  earlier_notice_id?: string | null;
  earlier_relationship_status?: string | null;
}

export interface NoticeFieldsPatchPayload {
  title?: string | null;
  notice_date?: string | null;
  deadline_date?: string | null;
  audience?: string | null;
  category?: string | null;
  summary?: string | null;
}

export interface NoticeEditAuditItem {
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  edited_by: string;
  note: string | null;
  edited_at: string;
}

export interface NoticeFieldsPatchResponse {
  notice: ReviewNoticeSummary;
  edits_recorded: NoticeEditAuditItem[];
  review_reasons: string[];
}

export interface PublishNoticeResponse {
  notice_id: string;
  publication_status: 'held' | 'published' | 'withdrawn' | string;
  published_at: string;
}

export interface RetryNoticeResponse {
  notice_id: string;
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | string;
}

type ReviewActionType = 'save' | 'publish' | 'retry';

interface ToastNotification {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

interface NormalizedFieldEvidence {
  source_page: number | null;
  source_quote: string | null;
  extraction_method: string | null;
  verified: boolean;
  human_edited: boolean;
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
  field?: string;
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
    field: 'ocr',
  },
  ocr_uncertain_or_unreadable: {
    label: 'OCR Uncertain',
    className: BADGE_STYLES.orange,
    description: 'OCR failed or produced unreliable text on one or more pages.',
    field: 'ocr',
  },
  ocr_uncertain: {
    label: 'OCR Uncertain',
    className: BADGE_STYLES.orange,
    description: 'OCR failed or produced unreliable text on one or more pages.',
    field: 'ocr',
  },
  deadline_prior_to_notice_date: {
    label: 'Conflicting Dates',
    className: BADGE_STYLES.danger,
    description: 'Deadline date is earlier than the notice issue date.',
    field: 'deadline_date',
  },
  conflicting_dates: {
    label: 'Conflicting Dates',
    className: BADGE_STYLES.danger,
    description: 'Extracted dates conflict and require verification.',
    field: 'deadline_date',
  },
  low_extraction_confidence: {
    label: 'Low Confidence',
    className: BADGE_STYLES.warning,
    description: 'AI extraction confidence is below the automatic publication threshold.',
    field: 'extraction',
  },
  low_confidence: {
    label: 'Low Confidence',
    className: BADGE_STYLES.warning,
    description: 'AI extraction confidence is below the automatic publication threshold.',
    field: 'extraction',
  },
  missing_notice_date: {
    label: 'Missing Date',
    className: BADGE_STYLES.warning,
    description: 'Notice issue date is missing and must be verified.',
    field: 'notice_date',
  },
  missing_title: {
    label: 'Missing Title',
    className: BADGE_STYLES.danger,
    description: 'Notice title is missing.',
    field: 'title',
  },
  missing_category: {
    label: 'Missing Category',
    className: BADGE_STYLES.warning,
    description: 'Notice category is missing.',
    field: 'category',
  },
  missing_summary: {
    label: 'Missing Summary',
    className: BADGE_STYLES.neutral,
    description: 'Notice summary is missing.',
    field: 'summary',
  },
  missing_field_evidence: {
    label: 'Missing Evidence',
    className: BADGE_STYLES.orange,
    description: 'One or more critical fields lack supporting source evidence.',
    field: 'field_evidence',
  },
  invalid_evidence_page: {
    label: 'Invalid Evidence Page',
    className: BADGE_STYLES.danger,
    description: 'Extracted evidence references an invalid page number.',
    field: 'field_evidence',
  },
  unverified_field_evidence: {
    label: 'Unverified Evidence',
    className: BADGE_STYLES.orange,
    description: 'Extracted evidence quote could not be verified against page text.',
    field: 'field_evidence',
  },
  ai_extraction_failed: {
    label: 'AI Extraction Failed',
    className: BADGE_STYLES.danger,
    description: 'Automated AI extraction failed and requires manual review or retry.',
    field: 'extraction',
  },
  empty_extracted_text: {
    label: 'Empty Text',
    className: BADGE_STYLES.danger,
    description: 'No extractable text was found in the uploaded document.',
    field: 'pages',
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

const RELATION_LABEL_MAP: Record<string, string> = {
  amends: 'Amends',
  replaces: 'Replaces',
  extends: 'Extends',
  cancels: 'Cancels',
};

function formatRelationLabel(relation: string): string {
  const normalized = relation.trim().toLowerCase();
  return RELATION_LABEL_MAP[normalized] ?? formatReasonFallback(relation);
}

function getFieldEvidenceMap(
  detail: ReviewDetailResponse | null
): Record<string, NormalizedFieldEvidence> {
  const map: Record<string, NormalizedFieldEvidence> = {};
  if (!detail) return map;

  if (Array.isArray(detail.field_sources)) {
    for (const src of detail.field_sources) {
      const key = src.field_name?.trim().toLowerCase();
      if (!key) continue;
      map[key] = {
        source_page: typeof src.source_page === 'number' ? src.source_page : null,
        source_quote:
          typeof src.source_quote === 'string' && src.source_quote.trim()
            ? src.source_quote.trim()
            : null,
        extraction_method:
          typeof src.extraction_method === 'string' ? src.extraction_method : null,
        verified: Boolean(src.verified),
        human_edited: Boolean(src.human_edited),
      };
    }
  }

  if (detail.field_evidence && typeof detail.field_evidence === 'object') {
    for (const [rawKey, rawValue] of Object.entries(detail.field_evidence)) {
      const key = rawKey.trim().toLowerCase();
      if (!key || map[key] || !rawValue || typeof rawValue !== 'object') continue;
      const entry = rawValue as Record<string, unknown>;
      const rawPage =
        typeof entry.page_number === 'number'
          ? entry.page_number
          : typeof entry.source_page === 'number'
          ? entry.source_page
          : null;
      const rawQuote =
        typeof entry.quote === 'string'
          ? entry.quote.trim()
          : typeof entry.source_quote === 'string'
          ? entry.source_quote.trim()
          : '';
      map[key] = {
        source_page: rawPage,
        source_quote: rawQuote || null,
        extraction_method:
          typeof entry.extraction_method === 'string' ? entry.extraction_method : null,
        verified: Boolean(entry.verified),
        human_edited: Boolean(entry.human_edited),
      };
    }
  }

  return map;
}

function resolveActionErrorMessage(err: unknown, action: ReviewActionType): string {
  const labelMap: Record<ReviewActionType, { verb: string; fallback: string }> = {
    save: { verb: 'save changes', fallback: 'Failed to save changes. Please try again.' },
    publish: {
      verb: 'publish this notice',
      fallback: 'Failed to publish this notice. Please try again.',
    },
    retry: {
      verb: 'retry processing',
      fallback: 'Failed to retry processing. Please try again.',
    },
  };
  const { verb, fallback } = labelMap[action];

  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return `Your session has expired. Please sign in again to ${verb}.`;
    }
    if (err.code === 'FORBIDDEN') {
      return `You do not have permission to ${verb}.`;
    }
    if (err.code === 'NOT_FOUND') {
      return 'This notice could not be found. It may have been removed.';
    }
    if (err.code === 'VALIDATION_ERROR' && Array.isArray(err.details) && err.details.length > 0) {
      const summary = err.details
        .map((item) => (item.field ? `${item.field}: ${item.issue}` : item.issue))
        .join('; ');
      return summary || err.message || fallback;
    }
    return err.message || fallback;
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return `Your session has expired. Please sign in again to ${verb}.`;
    }
    if (status === 403) {
      return `You do not have permission to ${verb}.`;
    }
    if (status === 404) {
      return 'This notice could not be found. It may have been removed.';
    }
    if (status === 409) {
      const detailText =
        err.response?.data &&
        typeof err.response.data === 'object' &&
        'detail' in err.response.data &&
        typeof (err.response.data as { detail?: unknown }).detail === 'string'
          ? (err.response.data as { detail: string }).detail
          : null;
      return detailText || fallback;
    }
    if (!err.response) {
      return 'Unable to reach the server. Please check your connection and try again.';
    }
    return `${fallback} (HTTP ${status}).`;
  }

  return fallback;
}

function normalizeTextValue(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function buildPatchPayload(
  current: ExtractedFieldsFormState,
  baseline: ExtractedFieldsFormState
): NoticeFieldsPatchPayload {
  const payload: NoticeFieldsPatchPayload = {};

  const currentTitle = normalizeTextValue(current.title);
  if (currentTitle !== normalizeTextValue(baseline.title)) {
    payload.title = currentTitle;
  }

  const currentNoticeDate = normalizeTextValue(current.notice_date);
  if (currentNoticeDate !== normalizeTextValue(baseline.notice_date)) {
    payload.notice_date = currentNoticeDate;
  }

  const currentDeadlineDate = normalizeTextValue(current.deadline_date);
  if (currentDeadlineDate !== normalizeTextValue(baseline.deadline_date)) {
    payload.deadline_date = currentDeadlineDate;
  }

  const currentCategory = normalizeTextValue(current.category);
  if (currentCategory !== normalizeTextValue(baseline.category)) {
    payload.category = currentCategory;
  }

  const currentAudience = normalizeTextValue(current.audience) ?? 'unspecified';
  const baselineAudience = normalizeTextValue(baseline.audience) ?? 'unspecified';
  if (currentAudience !== baselineAudience) {
    payload.audience = currentAudience;
  }

  const currentSummary = normalizeTextValue(current.summary);
  if (currentSummary !== normalizeTextValue(baseline.summary)) {
    payload.summary = currentSummary;
  }

  return payload;
}

function formatAudienceLabel(audienceId: string): string {
  const match = AUDIENCE_OPTIONS.find((option) => option.id === audienceId);
  return match ? match.label : formatReasonFallback(audienceId);
}

function formatCategoryLabel(categoryId: string): string {
  if (!categoryId) return 'Not specified';
  const match = CATEGORY_OPTIONS.find((option) => option.id === categoryId);
  return match ? match.label : formatReasonFallback(categoryId);
}

function resolveRelationErrorMessage(err: unknown, action: 'confirm' | 'reject'): string {
  const verb = action === 'confirm' ? 'confirm' : 'reject';
  if (isApiErrorBody(err)) {
    if (err.code === 'UNAUTHORIZED') {
      return `Your session has expired. Please sign in again to ${verb} this relationship.`;
    }
    if (err.code === 'FORBIDDEN') {
      return `You do not have permission to ${verb} notice relationships.`;
    }
    if (err.code === 'NOT_FOUND') {
      return 'This relationship could not be found. It may have already been removed.';
    }
    if (err.code === 'CONFLICT') {
      return err.message || `This relationship can no longer be ${action}ed.`;
    }
    return err.message || `Failed to ${verb} this relationship. Please try again.`;
  }

  if (isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401) {
      return `Your session has expired. Please sign in again to ${verb} this relationship.`;
    }
    if (status === 403) {
      return `You do not have permission to ${verb} notice relationships.`;
    }
    if (status === 404) {
      return 'This relationship could not be found. It may have already been removed.';
    }
    if (status === 409) {
      const detailText =
        err.response?.data &&
        typeof err.response.data === 'object' &&
        'detail' in err.response.data &&
        typeof (err.response.data as { detail?: unknown }).detail === 'string'
          ? (err.response.data as { detail: string }).detail
          : null;
      return detailText || `This relationship can no longer be ${action}ed.`;
    }
    if (!err.response) {
      return 'Unable to reach the server. Please check your connection and try again.';
    }
    return `Failed to ${verb} this relationship (HTTP ${status}). Please try again.`;
  }

  return `An unexpected error occurred while trying to ${verb} this relationship.`;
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

function buildIssuesFromReasons(
  reasons: string[],
  existingFieldSources?: ReviewFieldSource[]
): ReviewValidationIssue[] {
  const pageByField = new Map<string, number>();
  if (Array.isArray(existingFieldSources)) {
    for (const src of existingFieldSources) {
      if (typeof src.source_page === 'number' && src.field_name) {
        pageByField.set(src.field_name.trim().toLowerCase(), src.source_page);
      }
    }
  }

  const issues: ReviewValidationIssue[] = [];
  for (const reason of reasons) {
    const normalized = reason.trim().toLowerCase();
    if (!normalized) continue;
    const meta = REASON_BADGE_MAP[normalized];
    const field = meta?.field ?? normalized;
    const message = meta?.description ?? formatReasonFallback(reason);
    issues.push({
      field,
      message,
      source_page: pageByField.get(field.toLowerCase()) ?? null,
    });
  }

  return issues;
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
  const [relationActionBusy, setRelationActionBusy] = useState<
    Record<number, 'confirm' | 'reject'>
  >({});
  const [relationFeedback, setRelationFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [activeAction, setActiveAction] = useState<ReviewActionType | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPublishModalOpen, setIsPublishModalOpen] = useState<boolean>(false);
  const [publishModalError, setPublishModalError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  const activeNoticeIdRef = useRef<string>(resolvedNoticeId);
  const mutationSeqRef = useRef<number>(0);
  const toastIdRef = useRef<number>(0);
  const toastTimersRef = useRef<number[]>([]);

  useEffect(() => {
    activeNoticeIdRef.current = resolvedNoticeId;
    mutationSeqRef.current += 1;
    setActiveAction(null);
    setActionError(null);
    setPublishModalError(null);
    setIsPublishModalOpen(false);
    setRelationActionBusy({});
    setRelationFeedback(null);
  }, [resolvedNoticeId]);

  useEffect(() => {
    return () => {
      for (const timerId of toastTimersRef.current) {
        window.clearTimeout(timerId);
      }
      toastTimersRef.current = [];
    };
  }, []);

  const dismissToast = useCallback((toastId: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  const showToast = useCallback(
    (kind: 'success' | 'error', message: string) => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);

      const durationMs = kind === 'success' ? 4500 : 7500;
      const timerId = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
        toastTimersRef.current = toastTimersRef.current.filter((t) => t !== timerId);
      }, durationMs);
      toastTimersRef.current.push(timerId);
    },
    []
  );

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
    mutationSeqRef.current += 1;
    setRelationFeedback(null);
    setActionError(null);
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleBackToQueue = useCallback(() => {
    navigateTo('/admin/review', onNavigate);
  }, [onNavigate]);

  const savedFormState = useMemo(
    () => (detail?.notice ? buildInitialFormState(detail.notice) : null),
    [detail?.notice]
  );

  const patchPayload = useMemo(
    () => (savedFormState ? buildPatchPayload(formState, savedFormState) : {}),
    [formState, savedFormState]
  );

  const hasUnsavedChanges = useMemo(
    () => Object.keys(patchPayload).length > 0,
    [patchPayload]
  );

  const handleSaveChanges = useCallback(async () => {
    if (!detail?.notice || activeAction !== null) return;

    const currentPayload = buildPatchPayload(
      formState,
      buildInitialFormState(detail.notice)
    );
    const changedKeys = Object.keys(currentPayload);
    if (changedKeys.length === 0) return;

    const targetNoticeId = detail.notice.id;
    const saveMutationSeq = ++mutationSeqRef.current;
    setActionError(null);
    setActiveAction('save');

    try {
      // Uses canonical contract route per docs/API_CONTRACTS.md §8.5
      // and backend/app/api/v1/uploader.py (`PATCH /api/v1/uploader/notices/{notice_id}`).
      const response = await apiClient.patch<NoticeFieldsPatchResponse>(
        `/uploader/notices/${encodeURIComponent(targetNoticeId)}`,
        currentPayload
      );

      if (activeNoticeIdRef.current !== targetNoticeId) return;

      const data = response.data;
      const updatedNotice = data.notice;
      const updatedReasons = Array.isArray(data.review_reasons)
        ? data.review_reasons
        : Array.isArray(updatedNotice.review_reasons)
        ? updatedNotice.review_reasons
        : [];
      const changedFieldSet = new Set(changedKeys.map((key) => key.toLowerCase()));

      setDetail((prev) => {
        if (!prev || prev.notice.id !== targetNoticeId) return prev;
        const existingSources = Array.isArray(prev.field_sources) ? prev.field_sources : [];
        const seenSourceKeys = new Set<string>();
        const nextFieldSources: ReviewFieldSource[] = existingSources.map((src) => {
          const normalizedKey = src.field_name.trim().toLowerCase();
          seenSourceKeys.add(normalizedKey);
          return changedFieldSet.has(normalizedKey) ? { ...src, human_edited: true } : src;
        });
        for (const key of changedKeys) {
          const normalizedKey = key.toLowerCase();
          if (!seenSourceKeys.has(normalizedKey)) {
            const rawValue = currentPayload[key as keyof NoticeFieldsPatchPayload];
            nextFieldSources.push({
              field_name: key,
              value_text: typeof rawValue === 'string' ? rawValue : null,
              source_page: null,
              source_quote: null,
              extraction_method: 'human',
              verified: false,
              human_edited: true,
            });
          }
        }

        const existingEvidence = prev.field_evidence ?? {};
        const nextFieldEvidence: Record<string, Record<string, unknown>> = Object.fromEntries(
          Object.entries(existingEvidence).map(([key, value]) =>
            changedFieldSet.has(key.trim().toLowerCase())
              ? [key, { ...value, human_edited: true }]
              : [key, value]
          )
        );
        const existingEvidenceKeys = new Set(
          Object.keys(nextFieldEvidence).map((key) => key.trim().toLowerCase())
        );
        for (const key of changedKeys) {
          if (!existingEvidenceKeys.has(key.toLowerCase())) {
            const rawValue = currentPayload[key as keyof NoticeFieldsPatchPayload];
            nextFieldEvidence[key] = {
              page_number: null,
              quote: null,
              value_text: typeof rawValue === 'string' ? rawValue : null,
              extraction_method: 'human',
              verified: false,
              human_edited: true,
            };
          }
        }

        return {
          ...prev,
          notice: {
            ...prev.notice,
            ...updatedNotice,
            review_reasons: updatedReasons,
          },
          validation: {
            ...prev.validation,
            review_reasons: updatedReasons,
            issues: buildIssuesFromReasons(updatedReasons, nextFieldSources),
          },
          field_sources: nextFieldSources,
          field_evidence: nextFieldEvidence,
        };
      });

      setFormState(buildInitialFormState(updatedNotice));

      const editsCount = Array.isArray(data.edits_recorded)
        ? data.edits_recorded.length
        : changedKeys.length;
      const toastMsg =
        editsCount === 1
          ? 'Changes saved (1 field updated).'
          : editsCount > 1
          ? `Changes saved (${editsCount} fields updated).`
          : 'Changes saved.';
      showToast('success', toastMsg);

      // Silently sync server-derived validation issues, field sources, and edit history
      // while preserving the existing signed PDF preview URL so the iframe does not reload.
      try {
        const refreshRes = await apiClient.get<ReviewDetailResponse>(
          `/uploader/notices/${encodeURIComponent(targetNoticeId)}`
        );
        if (
          activeNoticeIdRef.current !== targetNoticeId ||
          mutationSeqRef.current !== saveMutationSeq ||
          !refreshRes.data?.notice
        ) {
          return;
        }
        setDetail((prev) => {
          if (!prev || prev.notice.id !== targetNoticeId) return prev;
          return {
            ...refreshRes.data,
            source: {
              ...refreshRes.data.source,
              preview_url: prev.source.preview_url ?? refreshRes.data.source.preview_url,
            },
          };
        });
      } catch {
        // Keep the verified PATCH response state when background sync is unavailable.
      }
    } catch (err: unknown) {
      if (activeNoticeIdRef.current !== targetNoticeId) return;
      const msg = resolveActionErrorMessage(err, 'save');
      setActionError(msg);
      showToast('error', msg);
    } finally {
      if (activeNoticeIdRef.current === targetNoticeId) {
        setActiveAction(null);
      }
    }
  }, [activeAction, detail?.notice, formState, showToast]);

  const handleOpenPublishModal = useCallback(() => {
    setPublishModalError(null);
    setActionError(null);
    setIsPublishModalOpen(true);
  }, []);

  const handleClosePublishModal = useCallback(() => {
    if (activeAction === 'publish') return;
    setIsPublishModalOpen(false);
    setPublishModalError(null);
  }, [activeAction]);

  const handleConfirmPublish = useCallback(async () => {
    if (!detail?.notice || activeAction !== null) return;

    const targetNoticeId = detail.notice.id;
    mutationSeqRef.current += 1;
    setActionError(null);
    setPublishModalError(null);
    setActiveAction('publish');

    try {
      // Matches docs/API_CONTRACTS.md §8.6 (`POST /api/v1/uploader/notices/{notice_id}/publish`).
      const response = await apiClient.post<PublishNoticeResponse>(
        `/uploader/notices/${encodeURIComponent(targetNoticeId)}/publish`,
        { confirmation: true }
      );

      if (activeNoticeIdRef.current !== targetNoticeId) return;

      const publishedAt = response.data?.published_at;
      const nextPubStatus = response.data?.publication_status ?? 'published';

      setDetail((prev) => {
        if (!prev || prev.notice.id !== targetNoticeId) return prev;
        return {
          ...prev,
          notice: {
            ...prev.notice,
            publication_status: nextPubStatus,
            review_reasons: [],
            updated_at: publishedAt || prev.notice.updated_at,
          },
          validation: {
            ...prev.validation,
            issues: [],
            review_reasons: [],
          },
        };
      });

      setIsPublishModalOpen(false);
      showToast('success', 'Notice approved and published.');
    } catch (err: unknown) {
      if (activeNoticeIdRef.current !== targetNoticeId) return;
      const msg = resolveActionErrorMessage(err, 'publish');
      setPublishModalError(msg);
      setActionError(msg);
      showToast('error', msg);
    } finally {
      if (activeNoticeIdRef.current === targetNoticeId) {
        setActiveAction(null);
      }
    }
  }, [activeAction, detail?.notice, showToast]);

  const handleRetryProcessing = useCallback(async () => {
    if (!detail?.notice || activeAction !== null) return;

    const targetNoticeId = detail.notice.id;
    mutationSeqRef.current += 1;
    setActionError(null);
    setActiveAction('retry');

    try {
      // Matches docs/API_CONTRACTS.md §8.7 (`POST /api/v1/uploader/notices/{notice_id}/retry`).
      const response = await apiClient.post<RetryNoticeResponse>(
        `/uploader/notices/${encodeURIComponent(targetNoticeId)}/retry`,
        { confirmation: true }
      );

      if (activeNoticeIdRef.current !== targetNoticeId) return;

      const nextProcessingStatus = response.data?.processing_status ?? 'pending';

      setDetail((prev) => {
        if (!prev || prev.notice.id !== targetNoticeId) return prev;
        return {
          ...prev,
          notice: {
            ...prev.notice,
            processing_status: nextProcessingStatus,
            publication_status: 'held',
          },
        };
      });

      showToast('success', 'Notice queued for reprocessing.');
    } catch (err: unknown) {
      if (activeNoticeIdRef.current !== targetNoticeId) return;
      const msg = resolveActionErrorMessage(err, 'retry');
      setActionError(msg);
      showToast('error', msg);
    } finally {
      if (activeNoticeIdRef.current === targetNoticeId) {
        setActiveAction(null);
      }
    }
  }, [activeAction, detail?.notice, showToast]);

  useEffect(() => {
    if (!isPublishModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeAction !== 'publish') {
        setIsPublishModalOpen(false);
        setPublishModalError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPublishModalOpen, activeAction]);

  const handleRelationshipDecision = useCallback(
    async (relationId: number, action: 'confirm' | 'reject') => {
      if (!detail?.notice || detail.notice.publication_status === 'withdrawn') return;

      const targetNoticeId = detail.notice.id;
      mutationSeqRef.current += 1;
      setRelationFeedback(null);
      setRelationActionBusy((prev) => ({ ...prev, [relationId]: action }));

      try {
        // Uses canonical contract route per docs/API_CONTRACTS.md §8.12
        // and backend/app/api/v1/uploader.py (`PATCH /api/v1/uploader/relations/{relation_id}`).
        const response = await apiClient.patch<RelationshipActionResponse>(
          `/uploader/relations/${encodeURIComponent(String(relationId))}`,
          { action }
        );

        if (activeNoticeIdRef.current !== targetNoticeId) return;

        const outcome = response.data?.outcome;
        const earlierNoticeId = response.data?.earlier_notice_id;
        const earlierStatus = response.data?.earlier_relationship_status;

        if (outcome === 'rejected') {
          setDetail((prev) => {
            if (!prev || prev.notice.id !== targetNoticeId) return prev;
            const currentRelations = Array.isArray(prev.relations) ? prev.relations : [];
            return {
              ...prev,
              relations: currentRelations.filter((rel) => rel.relation_id !== relationId),
            };
          });
          const msg = 'Relationship rejected and removed.';
          setRelationFeedback({ kind: 'success', message: msg });
          showToast('success', msg);
        } else if (outcome === 'confirmed') {
          setDetail((prev) => {
            if (!prev || prev.notice.id !== targetNoticeId) return prev;
            const currentRelations = Array.isArray(prev.relations) ? prev.relations : [];
            const nextNotice =
              earlierNoticeId === targetNoticeId && earlierStatus
                ? { ...prev.notice, relationship_status: earlierStatus }
                : prev.notice;
            return {
              ...prev,
              notice: nextNotice,
              relations: currentRelations.map((rel) =>
                rel.relation_id === relationId ? { ...rel, confirmed: true } : rel
              ),
            };
          });
          const msg = earlierStatus
            ? `Relationship confirmed. Related notice status: ${earlierStatus}.`
            : 'Relationship confirmed.';
          setRelationFeedback({ kind: 'success', message: msg });
          showToast('success', msg);
        } else {
          const msg = 'Received an unexpected response while updating the relationship.';
          setRelationFeedback({ kind: 'error', message: msg });
          showToast('error', msg);
        }
      } catch (err: unknown) {
        if (activeNoticeIdRef.current !== targetNoticeId) return;
        const msg = resolveRelationErrorMessage(err, action);
        setRelationFeedback({ kind: 'error', message: msg });
        showToast('error', msg);
      } finally {
        if (activeNoticeIdRef.current === targetNoticeId) {
          setRelationActionBusy((prev) => {
            const next = { ...prev };
            delete next[relationId];
            return next;
          });
        }
      }
    },
    [detail?.notice, showToast]
  );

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

  const fieldEvidenceMap = useMemo(() => getFieldEvidenceMap(detail), [detail]);

  const relations = useMemo(
    () => (Array.isArray(detail?.relations) ? detail.relations : []),
    [detail]
  );

  const unconfirmedRelationCount = useMemo(
    () => relations.filter((rel) => !rel.confirmed).length,
    [relations]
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
    `block w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed ${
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

  const renderFieldEvidenceTag = (fieldKey: string) => {
    const evidence = fieldEvidenceMap[fieldKey];
    if (!evidence) return null;

    const hasPage = typeof evidence.source_page === 'number';
    const hasQuote = Boolean(evidence.source_quote);
    if (!hasPage && !hasQuote && !evidence.human_edited) return null;

    const tagTone = evidence.human_edited
      ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
      : evidence.verified
      ? 'border-slate-200 bg-slate-100 text-slate-700'
      : 'border-amber-200 bg-amber-50 text-amber-800';

    let text = '';
    if (hasPage && hasQuote) {
      text = `Found on Page ${evidence.source_page}: "${evidence.source_quote}"`;
    } else if (hasPage) {
      text = `Found on Page ${evidence.source_page}`;
    } else if (hasQuote) {
      text = `"${evidence.source_quote}"`;
    } else {
      text = 'Edited by staff';
    }

    const tooltip = evidence.human_edited
      ? 'Field was edited by staff.'
      : evidence.verified
      ? 'Source evidence verified against extracted page text.'
      : 'Source evidence quote could not be verified automatically. Check the PDF.';

    return (
      <div
        title={tooltip}
        className={`inline-flex max-w-full items-start gap-1.5 rounded-md border px-2 py-1 text-[11px] leading-snug ${tagTone}`}
      >
        <svg
          className="h-3 w-3 shrink-0 mt-0.5 opacity-80"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
        </svg>
        <span className="break-words min-w-0">
          {text}
          {!evidence.verified && !evidence.human_edited && (
            <span className="ml-1.5 font-semibold uppercase tracking-wide text-[10px]">
              (Unverified)
            </span>
          )}
          {evidence.human_edited && (hasPage || hasQuote) && (
            <span className="ml-1.5 font-semibold uppercase tracking-wide text-[10px]">
              (Edited)
            </span>
          )}
        </span>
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
  const isWithdrawn = notice?.publication_status === 'withdrawn';
  const isPublished = notice?.publication_status === 'published';
  const isInFlightProcessing =
    notice?.processing_status === 'pending' || notice?.processing_status === 'processing';
  const isActionBusy = activeAction !== null;
  const isFieldsDisabled = isWithdrawn || isActionBusy;
  const localDateConflict = Boolean(
    formState.notice_date &&
      formState.deadline_date &&
      formState.deadline_date < formState.notice_date
  );
  const localMissingTitle = !formState.title.trim();
  const localMissingNoticeDate = !formState.notice_date.trim();
  const localMissingCategory = !formState.category.trim();
  const isRetryEligible = Boolean(
    notice &&
      !isWithdrawn &&
      (notice.processing_status === 'failed' ||
        (notice.processing_status === 'completed' && notice.publication_status === 'held'))
  );
  const canSaveChanges = Boolean(notice && !isWithdrawn && hasUnsavedChanges && !isActionBusy);
  const canPublish = Boolean(
    notice &&
      !isWithdrawn &&
      !isPublished &&
      !isInFlightProcessing &&
      !hasUnsavedChanges &&
      !isActionBusy
  );
  const canRetry = Boolean(isRetryEligible && !isActionBusy);

  const actionBarStatusMessage = isWithdrawn
    ? 'Withdrawn notices are read-only and cannot be edited, published, or retried.'
    : activeAction === 'save'
    ? 'Saving field corrections...'
    : activeAction === 'publish'
    ? 'Publishing notice...'
    : activeAction === 'retry'
    ? 'Re-queuing notice for processing...'
    : hasUnsavedChanges && localDateConflict
    ? 'Deadline date is earlier than the notice date. Save draft edits or fix before publishing.'
    : hasUnsavedChanges
    ? 'You have unsaved changes. Save before publishing.'
    : isPublished
    ? 'This notice is already published.'
    : isInFlightProcessing
    ? 'Processing is currently in progress.'
    : reviewReasons.length > 0
    ? 'All changes saved. Resolve flagged review issues before publishing.'
    : notice?.processing_status === 'failed'
    ? 'Processing failed. Enter required fields and save, or retry processing.'
    : 'All changes saved. Ready to approve and publish.';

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
          disabled={isLoading || isActionBusy}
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

            {/* Right Pane: Extracted Fields Form & Detected Relationships */}
            <div className="space-y-6">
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
                    disabled={isFieldsDisabled}
                    value={formState.title}
                    onChange={handleFieldChange('title')}
                    placeholder="Enter notice title"
                    className={getFieldInputClasses(
                      Boolean(issuesByField.title?.length) || (!isWithdrawn && localMissingTitle)
                    )}
                  />
                  {renderFieldEvidenceTag('title')}
                  {renderFieldIssues('title')}
                  {!isWithdrawn && localMissingTitle && !issuesByField.title?.length && (
                    <p className="text-xs font-medium text-amber-800">
                      Notice title is required before publishing.
                    </p>
                  )}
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
                      disabled={isFieldsDisabled}
                      value={formState.notice_date}
                      onChange={handleFieldChange('notice_date')}
                      className={getFieldInputClasses(
                        Boolean(issuesByField.notice_date?.length) ||
                          (!isWithdrawn && localMissingNoticeDate)
                      )}
                    />
                    {renderFieldEvidenceTag('notice_date')}
                    {renderFieldIssues('notice_date')}
                    {!isWithdrawn &&
                      localMissingNoticeDate &&
                      !issuesByField.notice_date?.length && (
                        <p className="text-xs font-medium text-amber-800">
                          Notice issue date is required before publishing.
                        </p>
                      )}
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
                      disabled={isFieldsDisabled}
                      value={formState.deadline_date}
                      onChange={handleFieldChange('deadline_date')}
                      aria-invalid={localDateConflict || Boolean(issuesByField.deadline_date?.length)}
                      className={getFieldInputClasses(
                        Boolean(issuesByField.deadline_date?.length) ||
                          (!isWithdrawn && localDateConflict)
                      )}
                    />
                    {renderFieldEvidenceTag('deadline_date')}
                    {renderFieldIssues('deadline_date')}
                    {!isWithdrawn &&
                      localDateConflict &&
                      !issuesByField.deadline_date?.some((issue) =>
                        issue.message.toLowerCase().includes('earlier')
                      ) && (
                        <p role="alert" className="text-xs font-medium text-red-700">
                          Deadline date cannot be earlier than the notice issue date.
                        </p>
                      )}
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
                      disabled={isFieldsDisabled}
                      value={formState.category}
                      onChange={handleFieldChange('category')}
                      className={getFieldInputClasses(
                        Boolean(issuesByField.category?.length) ||
                          (!isWithdrawn && localMissingCategory)
                      )}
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
                    {renderFieldEvidenceTag('category')}
                    {renderFieldIssues('category')}
                    {!isWithdrawn && localMissingCategory && !issuesByField.category?.length && (
                      <p className="text-xs font-medium text-amber-800">
                        Category is required before publishing.
                      </p>
                    )}
                  </div>

                  {/* Audience */}
                  <div className="space-y-1.5">
                    {renderFieldLabel('review-field-audience', 'Audience', 'audience')}
                    <select
                      id="review-field-audience"
                      name="audience"
                      disabled={isFieldsDisabled}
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
                    {renderFieldEvidenceTag('audience')}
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
                    disabled={isFieldsDisabled}
                    value={formState.summary}
                    onChange={handleFieldChange('summary')}
                    placeholder="Concise source-faithful summary of the notice"
                    className={`${getFieldInputClasses(
                      Boolean(issuesByField.summary?.length)
                    )} resize-y`}
                  />
                  {renderFieldEvidenceTag('summary')}
                  {renderFieldIssues('summary')}
                </div>

                {/* Subtle Form Footer Metadata */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 space-y-1">
                  <p className="font-medium text-slate-700">
                    {isWithdrawn
                      ? 'This notice is withdrawn and cannot be modified.'
                      : hasUnsavedChanges
                      ? 'You have unsaved edits. Click Save Changes below to record them before publishing.'
                      : 'All displayed fields match the last saved record.'}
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

            {/* Detected Relationships Card */}
            {(relations.length > 0 || relationFeedback) && (
              <section
                aria-labelledby="detected-relationships-heading"
                className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <div>
                    <h2
                      id="detected-relationships-heading"
                      className="text-sm font-bold text-slate-900"
                    >
                      Detected Relationships
                    </h2>
                    <p className="text-xs text-slate-500">
                      Unconfirmed links are never shown publicly and do not alter other notices.
                    </p>
                  </div>
                  {relations.length > 0 && (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        unconfirmedRelationCount > 0
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {unconfirmedRelationCount > 0
                        ? `${unconfirmedRelationCount} pending`
                        : `${relations.length} confirmed`}
                    </span>
                  )}
                </div>

                <div className="p-5 space-y-3">
                  {relationFeedback && (
                    <div
                      role={relationFeedback.kind === 'error' ? 'alert' : 'status'}
                      aria-live={relationFeedback.kind === 'error' ? 'assertive' : 'polite'}
                      className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                        relationFeedback.kind === 'error'
                          ? 'border-red-200 bg-red-50 text-red-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      <span>{relationFeedback.message}</span>
                      <button
                        type="button"
                        onClick={() => setRelationFeedback(null)}
                        aria-label="Dismiss relationship feedback"
                        className="shrink-0 opacity-70 hover:opacity-100 transition-opacity"
                      >
                        &times;
                      </button>
                    </div>
                  )}

                  {relations.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No pending or confirmed relationships remain for this notice.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {relations.map((rel) => {
                        const verb = formatRelationLabel(rel.relation);
                        const isIncoming = rel.earlier_notice_id === notice.id;
                        const linkTitle = isIncoming
                          ? `Notice #${rel.later_notice_id} ${verb.toLowerCase()} this notice`
                          : `${verb} Notice #${rel.earlier_notice_id}`;
                        const busyAction = relationActionBusy[rel.relation_id];
                        const isBusy = Boolean(busyAction);
                        const hasEvidencePage = typeof rel.evidence_page === 'number';
                        const hasEvidenceText = Boolean(rel.evidence_text?.trim());

                        return (
                          <li
                            key={rel.relation_id}
                            className={`rounded-xl border p-4 space-y-3 ${
                              rel.confirmed
                                ? 'border-emerald-200 bg-emerald-50/40'
                                : 'border-slate-200 bg-slate-50/60'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-1">
                                <p className="text-sm font-semibold text-slate-900 break-words">
                                  {linkTitle}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  Relation ID: {rel.relation_id}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                                  rel.confirmed
                                    ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
                                    : 'border-amber-200 bg-amber-50 text-amber-800'
                                }`}
                              >
                                {rel.confirmed ? 'Confirmed' : 'Needs Review'}
                              </span>
                            </div>

                            {(hasEvidencePage || hasEvidenceText) && (
                              <div className="inline-flex max-w-full items-start gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] leading-snug text-slate-700">
                                <svg
                                  className="h-3 w-3 shrink-0 mt-0.5 text-slate-500"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                  <polyline points="14 2 14 8 20 8" />
                                </svg>
                                <span className="break-words min-w-0">
                                  {hasEvidencePage && hasEvidenceText
                                    ? `Found on Page ${rel.evidence_page}: "${rel.evidence_text?.trim()}"`
                                    : hasEvidencePage
                                    ? `Found on Page ${rel.evidence_page}`
                                    : `"${rel.evidence_text?.trim()}"`}
                                </span>
                              </div>
                            )}

                            {!rel.confirmed && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isBusy || isWithdrawn}
                                  onClick={() =>
                                    void handleRelationshipDecision(rel.relation_id, 'confirm')
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                                >
                                  {busyAction === 'confirm' && (
                                    <svg
                                      className="h-3.5 w-3.5 animate-spin"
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
                                  {busyAction === 'confirm'
                                    ? 'Confirming...'
                                    : 'Confirm Relationship'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || isWithdrawn}
                                  onClick={() =>
                                    void handleRelationshipDecision(rel.relation_id, 'reject')
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                                >
                                  {busyAction === 'reject' && (
                                    <svg
                                      className="h-3.5 w-3.5 animate-spin"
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
                                  {busyAction === 'reject'
                                    ? 'Rejecting...'
                                    : 'Reject Relationship'}
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            )}
            </div>
          </div>

          {/* Review Action Bar */}
          <footer
            aria-label="Review actions"
            className="sticky bottom-4 z-30 rounded-2xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-3.5 sm:px-5 shadow-lg space-y-3"
          >
            {actionError && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
              >
                <span className="break-words">{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label="Dismiss action error"
                  className="shrink-0 opacity-70 hover:opacity-100 transition-opacity"
                >
                  &times;
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p
                className={`text-xs font-medium ${
                  hasUnsavedChanges
                    ? 'text-amber-800'
                    : isPublished
                    ? 'text-emerald-700'
                    : isWithdrawn
                    ? 'text-slate-500'
                    : 'text-slate-600'
                }`}
              >
                {actionBarStatusMessage}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:justify-end">
                {/* Button 1: Save Changes */}
                <button
                  type="button"
                  disabled={!canSaveChanges}
                  onClick={() => void handleSaveChanges()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {activeAction === 'save' && (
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
                  {activeAction === 'save' ? 'Saving...' : 'Save Changes'}
                </button>

                {/* Button 2: Approve & Publish */}
                <button
                  type="button"
                  disabled={!canPublish}
                  title={
                    hasUnsavedChanges
                      ? 'Save your field changes before publishing.'
                      : isPublished
                      ? 'This notice is already published.'
                      : isWithdrawn
                      ? 'Withdrawn notices cannot be published.'
                      : isInFlightProcessing
                      ? 'Wait for processing to finish before publishing.'
                      : undefined
                  }
                  onClick={handleOpenPublishModal}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {activeAction === 'publish' && (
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
                  {activeAction === 'publish'
                    ? 'Publishing...'
                    : isPublished
                    ? 'Published'
                    : 'Approve & Publish'}
                </button>

                {/* Button 3: Retry Processing */}
                <button
                  type="button"
                  disabled={!canRetry}
                  title={
                    isWithdrawn
                      ? 'Withdrawn notices cannot be retried.'
                      : !isRetryEligible
                      ? 'Only failed or completed held notices can be retried.'
                      : 'Re-queue this notice for extraction and validation.'
                  }
                  onClick={() => void handleRetryProcessing()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {activeAction === 'retry' && (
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
                  {activeAction === 'retry' ? 'Retrying...' : 'Retry Processing'}
                </button>
              </div>
            </div>
          </footer>

          {/* Approve & Publish Confirmation Modal */}
          {isPublishModalOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="publish-modal-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
              onClick={handleClosePublishModal}
            >
              <div
                className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1">
                  <h2
                    id="publish-modal-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    Approve &amp; Publish Notice
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600">
                    This will make the notice visible to students, faculty, and staff in the
                    public portal, search results, and Ask Q&amp;A.
                  </p>
                </div>

                <dl className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Title</dt>
                    <dd className="text-right font-medium text-slate-900 break-words">
                      {notice.title?.trim() || 'Untitled Notice'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Notice Date</dt>
                    <dd className="text-right text-slate-800">
                      {normalizeDateInput(notice.notice_date) || 'Not specified'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Deadline Date</dt>
                    <dd className="text-right text-slate-800">
                      {normalizeDateInput(notice.deadline_date) || 'None'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Category</dt>
                    <dd className="text-right text-slate-800">
                      {formatCategoryLabel(notice.category ?? '')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500 shrink-0">Audience</dt>
                    <dd className="text-right text-slate-800">
                      {formatAudienceLabel(
                        notice.audience ?? notice.audiences?.[0] ?? 'unspecified'
                      )}
                    </dd>
                  </div>
                </dl>

                {reviewReasons.length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold">Blocking review issues still present</p>
                    <p>
                      The backend will reject publication until these are resolved:{' '}
                      {reviewReasons.map((code) => formatReasonFallback(code)).join(', ')}.
                    </p>
                  </div>
                )}

                {unconfirmedRelationCount > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                    {unconfirmedRelationCount}{' '}
                    {unconfirmedRelationCount === 1
                      ? 'unconfirmed relationship remains'
                      : 'unconfirmed relationships remain'}{' '}
                    pending and will stay hidden from the public until confirmed.
                  </div>
                )}

                {publishModalError && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 break-words"
                  >
                    {publishModalError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={activeAction === 'publish'}
                    onClick={handleClosePublishModal}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={activeAction === 'publish'}
                    onClick={() => void handleConfirmPublish()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    {activeAction === 'publish' && (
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
                    {activeAction === 'publish' ? 'Publishing...' : 'Confirm & Publish'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          className="fixed top-20 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role={toast.kind === 'error' ? 'alert' : 'status'}
              aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-lg ${
                toast.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              {toast.kind === 'success' ? (
                <svg
                  className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              ) : (
                <svg
                  className="h-4 w-4 shrink-0 mt-0.5 text-red-600"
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
              )}
              <span className="flex-1 break-words leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default NoticeReviewDetailPage;
