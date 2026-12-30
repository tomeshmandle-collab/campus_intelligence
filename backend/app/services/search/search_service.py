"""Keyword search and passage retrieval service (M08 / API_CONTRACTS.md §7.6)."""

from typing import List, Optional, Tuple

from app.schemas.search import (
    RankedChunkMatch,
    SearchResponse,
    SearchResultItem,
    SearchResultNotice,
)
from app.schemas.uploader import PaginationMeta
from app.services.public_notices_service import _normalize_category
from app.services.supabase import SupabaseService


async def retrieve_published_chunks(
    svc: SupabaseService,
    *,
    query: str,
    audience: Optional[str] = None,
    category: Optional[str] = None,
    limit: int = 5,
    offset: int = 0,
    deduplicate: bool = False,
) -> Tuple[List[RankedChunkMatch], int]:
    """Retrieve ranked published notice chunks with internal relevance scores.

    Intended for reuse by both ``GET /api/v1/search`` (``deduplicate=True``)
    and M09 Ask evidence retrieval (``deduplicate=False``).
    """
    cleaned_query = (query or "").strip()
    if not cleaned_query:
        return [], 0

    norm_audience = audience.strip().lower() if audience else None
    norm_category = _normalize_category(category)

    rows, total = await svc.search_published_chunks(
        query=cleaned_query,
        audience=norm_audience,
        category=norm_category,
        limit=limit,
        offset=offset,
        deduplicate=deduplicate,
    )

    matches: List[RankedChunkMatch] = []
    for row in rows:
        matches.append(
            RankedChunkMatch(
                notice_id=str(row["notice_id"]),
                title=row.get("title"),
                summary=row.get("summary"),
                relationship_status=str(row.get("relationship_status") or "current"),
                matched_text=str(row.get("matched_text") or ""),
                source_page=int(row["source_page"]),
                relevance_score=max(0.0, float(row.get("rank") or 0.0)),
            )
        )
    return matches, total


async def search_published_notices(
    svc: SupabaseService,
    *,
    query: str,
    audience: Optional[str] = None,
    category: Optional[str] = None,
    limit: int = 20,
    offset: int = 0,
) -> SearchResponse:
    """Execute keyword full-text search over published notices per API_CONTRACTS.md §7.6."""
    cleaned_query = query.strip()
    matches, total = await retrieve_published_chunks(
        svc,
        query=cleaned_query,
        audience=audience,
        category=category,
        limit=limit,
        offset=offset,
        deduplicate=True,
    )

    items = [
        SearchResultItem(
            notice=SearchResultNotice(
                id=match.notice_id,
                title=match.title,
                summary=match.summary,
                relationship_status=match.relationship_status,
            ),
            matched_text=match.matched_text,
            source_page=match.source_page,
            match_type="keyword",
        )
        for match in matches
    ]

    return SearchResponse(
        query=cleaned_query,
        items=items,
        pagination=PaginationMeta(
            limit=limit,
            offset=offset,
            total=total,
            has_more=(offset + len(items)) < total,
        ),
    )
