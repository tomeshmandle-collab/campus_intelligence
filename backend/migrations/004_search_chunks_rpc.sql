-- Migration 004: PostgreSQL Full-Text Search RPC for Published Notice Chunks (M08 / P2-2)
-- CAI Campus Intelligence - Centre for Artificial Intelligence, Kirori Mal College
--
-- Requires Project Lead review/approval before applying to live Supabase.
-- Uses existing notice_chunks.search_vector column defined in 001_initial_schema.sql.
-- Strictly enforces publication_status = 'published' and audience semantics from
-- API_CONTRACTS.md §5.1 ('unspecified' is never treated as 'all').
--
-- Returns plain-text snippets (StartSel/StopSel empty) so clients render safely
-- without unescaped HTML injection; frontend HighlightSnippet highlights terms safely.

CREATE OR REPLACE FUNCTION public.search_published_notice_chunks(
  p_query text,
  p_audience text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_deduplicate boolean DEFAULT true
)
RETURNS TABLE (
  notice_id uuid,
  title text,
  summary text,
  relationship_status relationship_status,
  matched_text text,
  source_page integer,
  rank real,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH parsed AS (
    SELECT websearch_to_tsquery('english', btrim(COALESCE(p_query, ''))) AS tsq
  ),
  matched AS (
    SELECT
      nc.id AS chunk_id,
      nc.notice_id,
      n.title,
      n.summary,
      n.relationship_status,
      COALESCE(n.published_at, n.updated_at, n.created_at) AS sort_ts,
      nc.page_number AS source_page,
      ts_headline(
        'english',
        nc.chunk_text,
        parsed.tsq,
        'StartSel=, StopSel=, MaxWords=35, MinWords=15, MaxFragments=1'
      ) AS matched_text,
      ts_rank(nc.search_vector, parsed.tsq) AS rank
    FROM public.notice_chunks nc
    JOIN public.notices n
      ON n.id = nc.notice_id
    CROSS JOIN parsed
    WHERE btrim(COALESCE(p_query, '')) <> ''
      AND n.publication_status = 'published'
      AND nc.search_vector @@ parsed.tsq
      AND (
        p_audience IS NULL
        OR p_audience = ''
        OR p_audience = 'all'
        OR (
          p_audience IN ('student', 'faculty', 'staff')
          AND n.audience IN (p_audience::audience_role, 'all'::audience_role)
        )
        OR (
          p_audience = 'unspecified'
          AND n.audience = 'unspecified'::audience_role
        )
      )
      AND (
        p_category IS NULL
        OR p_category = ''
        OR n.category = p_category::notice_category
      )
  ),
  ranked AS (
    SELECT
      m.notice_id,
      m.title,
      m.summary,
      m.relationship_status,
      m.matched_text,
      m.source_page,
      m.rank,
      m.sort_ts,
      m.chunk_id,
      ROW_NUMBER() OVER (
        PARTITION BY m.notice_id
        ORDER BY m.rank DESC, m.source_page ASC, m.chunk_id ASC
      ) AS notice_rank_row
    FROM matched m
  ),
  filtered AS (
    SELECT
      r.notice_id,
      r.title,
      r.summary,
      r.relationship_status,
      r.matched_text,
      r.source_page,
      r.rank,
      r.sort_ts,
      r.chunk_id
    FROM ranked r
    WHERE (NOT p_deduplicate OR r.notice_rank_row = 1)
  )
  SELECT
    f.notice_id,
    f.title,
    f.summary,
    f.relationship_status,
    f.matched_text,
    f.source_page,
    f.rank,
    COUNT(*) OVER () AS total_count
  FROM filtered f
  ORDER BY f.rank DESC, f.sort_ts DESC, f.source_page ASC, f.chunk_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

-- Enforce backend-only execution via service_role (consistent with 001_initial_schema.sql)
REVOKE ALL ON FUNCTION public.search_published_notice_chunks(text, text, text, integer, integer, boolean)
  FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.search_published_notice_chunks(text, text, text, integer, integer, boolean)
      TO service_role;
  END IF;
END $$;
