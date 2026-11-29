/**
 * Notice types for CAI Campus Intelligence
 * Strictly adhering to docs/API_CONTRACTS.md (Section 5.1, 5.2, 5.4, 7.4, 7.5)
 */

export type AudienceType = 'student' | 'faculty' | 'staff' | 'all' | 'unspecified';

export type NoticeCategory =
  | 'Admissions'
  | 'Exams'
  | 'General'
  | 'Scholarships'
  | 'Academic'
  | 'Events'
  | string;

export type RelationshipStatus = 'current' | 'superseded' | 'amended' | 'extended' | 'cancelled';

export interface Notice {
  id: string;
  title: string | null;
  reference_number?: string | null;
  category: NoticeCategory | null;
  summary: string | null;
  audiences: (AudienceType | string)[];
  important_dates: ImportantDate[];
  relationship_status: RelationshipStatus | string;
  published_at: string | null;
  source_page_count?: number;
}

export interface ImportantDate {
  kind: 'deadline' | 'event' | 'publication' | string;
  label: string;
  starts_on: string;
  ends_on?: string | null;
  starts_time?: string | null;
  source_page?: number | null;
}

export interface AudienceTarget {
  role: AudienceType | string;
  department?: string | null;
  year?: string | null;
  detail?: string | null;
}

export interface SourceFile {
  available: boolean;
  download_url: string | null;
  filename?: string | null;
  page_count?: number;
}

export interface RelatedNotice {
  notice_id: string;
  title?: string | null;
  relation: 'amends' | 'replaces' | 'extends' | 'cancels' | string;
  direction: 'earlier' | 'later';
}

export type ActionItem =
  | string
  | {
      action?: string;
      description?: string;
      step?: string;
      text?: string;
      title?: string;
      label?: string;
      deadline?: string | null;
      who?: string | null;
      [key: string]: unknown;
    };

export interface NoticeDetail {
  id: string;
  title: string | null;
  reference_number: string | null;
  category: NoticeCategory | null;
  summary: string | null;
  issuing_authority: string | null;
  issue_date: string | null;
  audiences: (AudienceType | string)[];
  audience_targets: AudienceTarget[];
  important_dates: ImportantDate[];
  action_items: ActionItem[];
  relationship_status: RelationshipStatus | string;
  related_notices: RelatedNotice[];
  field_labels?: Record<string, 'ai_extracted' | 'human_corrected'>;
  source_file: SourceFile;
  published_at: string | null;
  updated_at?: string;
}

export interface NoticeDetailResponse {
  notice: NoticeDetail;
}

export interface NoticeListPagination {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

export interface NoticeListResponse {
  items: Notice[];
  pagination: NoticeListPagination;
}

export interface FilterOption {
  id: string;
  label: string;
}

export interface FilterOptionsResponse {
  audiences: FilterOption[];
  categories: FilterOption[];
}

export interface BriefingDateItem {
  notice_id: string;
  title: string | null;
  kind: 'event' | 'deadline' | string;
  label: string;
  starts_on: string;
  ends_on?: string | null;
  starts_time?: string | null;
  source_page?: number | null;
  relationship_status: string;
}

export interface BriefingRelatedNoticeRef {
  notice_id: string;
  title: string | null;
}

export interface BriefingRecentChangeItem {
  notice_id: string;
  title: string | null;
  relation: string;
  related_notice?: BriefingRelatedNoticeRef | null;
  published_at?: string | null;
}

export interface BriefingSections {
  this_week: BriefingDateItem[];
  coming_up: BriefingDateItem[];
  recently_posted: Notice[];
  action_items: ActionItem[];
  recent_changes: BriefingRecentChangeItem[];
}

export interface BriefingResponse {
  generated_at: string;
  audience: string;
  sections: BriefingSections;
  upcoming_deadlines: BriefingDateItem[];
  newest_notices: Notice[];
}

export interface NoticeFilterParams {
  audience?: AudienceType;
  category?: string;
  from_date?: string;
  to_date?: string;
  q?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}

/**
 * Error report types per docs/API_CONTRACTS.md §7.8 and Issue P3-4
 */
export type ErrorReportReason =
  | 'Incorrect Date'
  | 'Wrong Audience'
  | 'Typo in Summary'
  | 'Document Unreadable'
  | 'Other';

export type ErrorReportIssueType =
  | 'incorrect_information'
  | 'broken_link_or_file'
  | 'missing_dates_or_details'
  | 'duplicate_notice'
  | 'other';

export const ERROR_REPORT_REASONS: readonly ErrorReportReason[] = [
  'Incorrect Date',
  'Wrong Audience',
  'Typo in Summary',
  'Document Unreadable',
  'Other',
] as const;

export const REASON_TO_ISSUE_TYPE: Record<ErrorReportReason, ErrorReportIssueType> = {
  'Incorrect Date': 'incorrect_information',
  'Wrong Audience': 'incorrect_information',
  'Typo in Summary': 'incorrect_information',
  'Document Unreadable': 'broken_link_or_file',
  'Other': 'other',
};

export interface ErrorReportRequest {
  issue_type: ErrorReportIssueType | string;
  description: string;
}

export interface ErrorReportResponse {
  report_id: string;
  status: 'received' | string;
}

/**
 * Search types per docs/API_CONTRACTS.md §7.6
 */
export interface SearchResultNotice {
  id: string;
  title: string;
  summary: string;
  relationship_status: RelationshipStatus;
}

export interface SearchResultItem {
  notice: SearchResultNotice;
  matched_text: string;
  source_page: number | null;
  match_type: 'keyword' | string;
}

export interface SearchResponse {
  query: string;
  items: SearchResultItem[];
  pagination: NoticeListPagination;
}

export interface SearchParams {
  q: string;
  audience?: AudienceType;
  category?: string;
  limit?: number;
  offset?: number;
}

/**
 * Ask Q&A types per docs/API_CONTRACTS.md §7.7
 */
export type AskStatus = 'answered' | 'uncertain' | 'not_found';
export type ConfidenceLevel = 'high' | 'uncertain' | 'not_found';

export interface Citation {
  notice_id: string;
  notice_title: string;
  page: number;
  excerpt: string;
}

export interface AskRequest {
  question: string;
  audience?: AudienceType;
}

export interface AskResponse {
  answer: string;
  status: AskStatus;
  citations: Citation[];
}

