"""Pydantic schemas for keyword search and chunk retrieval (API_CONTRACTS.md §7.6 / M08)."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

from app.schemas.uploader import PaginationMeta


class SearchResultNotice(BaseModel):
    """Minimal public-safe notice summary nested inside a search result."""

    id: str
    title: Optional[str] = None
    summary: Optional[str] = None
    relationship_status: str = "current"


class SearchResultItem(BaseModel):
    """Single keyword search hit per API_CONTRACTS.md §7.6."""

    notice: SearchResultNotice
    matched_text: str
    source_page: Optional[int] = None
    match_type: Literal["keyword"] = "keyword"


class SearchResponse(BaseModel):
    """Paginated response envelope for GET /api/v1/search."""

    query: str
    items: List[SearchResultItem] = Field(default_factory=list)
    pagination: PaginationMeta


class RankedChunkMatch(BaseModel):
    """Internal search/retrieval match including relevance score for M08/M09 reuse."""

    notice_id: str
    title: Optional[str] = None
    summary: Optional[str] = None
    relationship_status: str = "current"
    matched_text: str
    source_page: int
    relevance_score: float = Field(default=0.0, ge=0.0)
