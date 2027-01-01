"""Pydantic schemas for POST /api/v1/ask per API_CONTRACTS.md §7.7 (M09 / P2-3)."""

from typing import Any, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator

AudienceFilter = Literal["student", "faculty", "staff", "all", "unspecified"]
AskApiStatus = Literal["answered", "not_found", "uncertain"]


class AskApiRequest(BaseModel):
    """Request body for POST /api/v1/ask."""

    question: str = Field(..., min_length=1, max_length=500, description="User question text")
    audience: Optional[AudienceFilter] = Field(
        default=None,
        description="Optional audience filter per API_CONTRACTS.md §5.1",
    )

    @field_validator("question", mode="before")
    @classmethod
    def strip_question(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("question")
    @classmethod
    def reject_blank_question(cls, value: str) -> str:
        if not value:
            raise ValueError("Question must not be blank.")
        return value


class AskCitation(BaseModel):
    """Public citation referencing a retrieved published notice passage."""

    notice_id: str
    notice_title: str
    page: int = Field(..., ge=1)
    excerpt: str


class AskApiResponse(BaseModel):
    """Response body for POST /api/v1/ask per API_CONTRACTS.md §7.7."""

    answer: str
    status: AskApiStatus
    citations: List[AskCitation] = Field(default_factory=list)
