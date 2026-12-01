import axios, { AxiosInstance, AxiosError } from 'axios';
import {
  Notice,
  ImportantDate,
  AudienceType,
  BriefingResponse,
  FilterOptionsResponse,
  NoticeListResponse,
  NoticeFilterParams,
  NoticeDetailResponse,
  ErrorReportRequest,
  ErrorReportResponse,
  SearchParams,
  SearchResponse,
  AskRequest,
  AskResponse,
} from '../types/notice';
import { searchMockNotices, askMockQuestion } from '../mocks/mockNotices';

export interface HealthResponse {
  status: string;
  timestamp: string;
  version: string;
}

export interface ApiErrorDetail {
  field?: string;
  issue: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  request_id?: string;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

export const API_BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

/**
 * Pre-configured Axios API client instance for CAI Campus Intelligence backend.
 */
export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

// Response interceptor to handle standard API_CONTRACTS error envelopes
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorEnvelope>) => {
    // If backend returned standard error envelope, pass it through
    if (error.response?.data?.error) {
      return Promise.reject(error.response.data.error);
    }
    return Promise.reject(error);
  }
);

/**
 * Fetch health status from backend /health endpoint.
 */
export async function checkHealth(): Promise<HealthResponse> {
  const response = await apiClient.get<HealthResponse>('/health');
  return response.data;
}

/**
 * Fetch controlled audience and category filter options per docs/API_CONTRACTS.md §7.2.
 * Endpoint: GET /api/v1/filters
 */
export async function fetchFilters(): Promise<FilterOptionsResponse> {
  const response = await apiClient.get<FilterOptionsResponse>('/filters');
  return response.data;
}

/**
 * Fetch home briefing (upcoming deadlines, newest notices, recent changes) per docs/API_CONTRACTS.md §7.3.
 * Endpoint: GET /api/v1/notices/briefing
 */
export async function fetchBriefing(
  audience?: AudienceType | string,
  limit = 5
): Promise<BriefingResponse> {
  const params: Record<string, string | number> = { limit };
  if (audience && audience !== 'all') {
    params.audience = audience;
  }
  const response = await apiClient.get<BriefingResponse>('/notices/briefing', { params });
  const data = response.data;
  return {
    ...data,
    newest_notices: Array.isArray(data?.newest_notices)
      ? data.newest_notices.map((n) => normalizeNotice(n as unknown as Record<string, unknown>))
      : [],
    sections: {
      ...data?.sections,
      this_week: Array.isArray(data?.sections?.this_week) ? data.sections.this_week : [],
      coming_up: Array.isArray(data?.sections?.coming_up) ? data.sections.coming_up : [],
      recently_posted: Array.isArray(data?.sections?.recently_posted)
        ? data.sections.recently_posted.map((n) =>
            normalizeNotice(n as unknown as Record<string, unknown>)
          )
        : [],
      action_items: Array.isArray(data?.sections?.action_items) ? data.sections.action_items : [],
      recent_changes: Array.isArray(data?.sections?.recent_changes)
        ? data.sections.recent_changes
        : [],
    },
    upcoming_deadlines: Array.isArray(data?.upcoming_deadlines) ? data.upcoming_deadlines : [],
  };
}

/**
 * Normalize a raw notice list item from GET /api/v1/notices (PublicNoticeListItem)
 * or legacy mock shapes into the canonical Notice interface.
 */
export function normalizeNotice(raw: Record<string, unknown>): Notice {
  const rawImportantDates = Array.isArray(raw.important_dates)
    ? (raw.important_dates as ImportantDate[])
    : [];

  // Support legacy deadline_date if important_dates is absent
  const legacyDeadline =
    typeof raw.deadline_date === 'string' && raw.deadline_date.trim()
      ? raw.deadline_date.trim()
      : null;

  const important_dates: ImportantDate[] =
    rawImportantDates.length > 0
      ? rawImportantDates
      : legacyDeadline
      ? [{ kind: 'deadline', label: 'Deadline', starts_on: legacyDeadline }]
      : [];

  const rawAudiences = Array.isArray(raw.audiences)
    ? raw.audiences.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
    : typeof raw.audience === 'string' && raw.audience.trim()
    ? [raw.audience.trim()]
    : [];

  const summary =
    typeof raw.summary === 'string'
      ? raw.summary
      : typeof raw.summary_snippet === 'string'
      ? raw.summary_snippet
      : null;

  const published_at =
    typeof raw.published_at === 'string'
      ? raw.published_at
      : typeof raw.publication_date === 'string'
      ? raw.publication_date
      : null;

  return {
    id: String(raw.id ?? ''),
    title: typeof raw.title === 'string' ? raw.title : null,
    reference_number:
      typeof raw.reference_number === 'string' ? raw.reference_number : null,
    category: typeof raw.category === 'string' ? raw.category : null,
    summary,
    audiences: rawAudiences.length > 0 ? rawAudiences : ['unspecified'],
    important_dates,
    relationship_status:
      typeof raw.relationship_status === 'string' && raw.relationship_status
        ? raw.relationship_status
        : 'current',
    published_at,
    source_page_count:
      typeof raw.source_page_count === 'number' ? raw.source_page_count : undefined,
  };
}

/**
 * Fetch published notices from backend /notices endpoint per docs/API_CONTRACTS.md §7.4.
 */
export async function fetchNotices(params?: NoticeFilterParams): Promise<NoticeListResponse> {
  const response = await apiClient.get<NoticeListResponse>('/notices', { params });
  const data = response.data;
  return {
    ...data,
    items: Array.isArray(data?.items)
      ? data.items.map((item) => normalizeNotice(item as unknown as Record<string, unknown>))
      : [],
  };
}

/**
 * Fetch notice detail by ID per docs/API_CONTRACTS.md §7.5.
 */
export async function fetchNoticeById(id: string): Promise<NoticeDetailResponse> {
  const response = await apiClient.get<NoticeDetailResponse>(`/notices/${id}`);
  return response.data;
}

/**
 * Submit an error report for a notice per docs/API_CONTRACTS.md §7.8.
 * Endpoint: POST /api/v1/notices/{id}/reports
 */
export async function submitErrorReport(
  noticeId: string,
  payload: ErrorReportRequest
): Promise<ErrorReportResponse> {
  const response = await apiClient.post<ErrorReportResponse>(
    `/notices/${noticeId}/reports`,
    payload
  );
  return response.data;
}

/**
 * Mock helper for submitting error reports in offline / preview environments.
 */
export async function mockSubmitErrorReport(
  _noticeId: string,
  _payload: ErrorReportRequest
): Promise<ErrorReportResponse> {
  // Simulate network latency
  await new Promise((resolve) => setTimeout(resolve, 600));
  return {
    report_id: `rep_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`,
    status: 'received',
  };
}

/**
 * Search published notices per docs/API_CONTRACTS.md §7.6.
 * Endpoint: GET /api/v1/search?q=...
 */
export async function searchNotices(params: SearchParams): Promise<SearchResponse> {
  const response = await apiClient.get<SearchResponse>('/search', { params });
  return response.data;
}

/**
 * Mock helper for keyword search when backend is offline.
 */
export async function mockSearchNotices(params: SearchParams): Promise<SearchResponse> {
  await new Promise((resolve) => setTimeout(resolve, 350));
  return searchMockNotices(params);
}

/**
 * Ask a grounded question per docs/API_CONTRACTS.md §7.7.
 * Endpoint: POST /api/v1/ask
 */
export async function askQuestion(payload: AskRequest): Promise<AskResponse> {
  const response = await apiClient.post<AskResponse>('/ask', payload);
  return response.data;
}

/**
 * Mock helper for Ask Q&A when backend is offline.
 */
export async function mockAskQuestion(payload: AskRequest): Promise<AskResponse> {
  await new Promise((resolve) => setTimeout(resolve, 600));
  return askMockQuestion(payload);
}

export const api = apiClient;
export default apiClient;

