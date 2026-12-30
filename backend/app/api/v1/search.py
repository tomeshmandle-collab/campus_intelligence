"""Public keyword search endpoint per API_CONTRACTS.md §7.6 (M08 / P2-2)."""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.schemas.search import SearchResponse
from app.services.search.search_service import search_published_notices
from app.services.supabase import SupabaseService, get_supabase_service

router = APIRouter()

AudienceFilterParam = Literal["student", "faculty", "staff", "all", "unspecified"]


@router.get(
    "/search",
    response_model=SearchResponse,
    summary="Keyword search over published notices",
    description=(
        "Full-text keyword search across published notice chunks using PostgreSQL "
        "websearch_to_tsquery and ts_rank per API_CONTRACTS.md §7.6."
    ),
)
async def search_notices_endpoint(
    q: str = Query(..., min_length=1, max_length=200, description="Search keyword or phrase"),
    audience: Optional[AudienceFilterParam] = Query(default=None),
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: Optional[int] = Query(default=None, ge=0),
    page: Optional[int] = Query(default=None, ge=1),
    supabase_service: SupabaseService = Depends(get_supabase_service),
) -> SearchResponse:
    """Search published notice chunks only; held, failed, and withdrawn notices are excluded."""
    cleaned_query = q.strip()
    if not cleaned_query:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT
            if hasattr(status, "HTTP_422_UNPROCESSABLE_CONTENT")
            else 422,
            detail="Query parameter 'q' must not be blank.",
        )

    resolved_offset = (
        offset if offset is not None else ((page - 1) * limit if page is not None else 0)
    )
    return await search_published_notices(
        supabase_service,
        query=cleaned_query,
        audience=audience,
        category=category,
        limit=limit,
        offset=resolved_offset,
    )
