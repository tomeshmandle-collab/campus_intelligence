"""Public grounded Q&A endpoint per API_CONTRACTS.md §7.7 (M09 / P2-3)."""

import logging
from typing import Dict

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.schemas.ask import AskApiRequest, AskApiResponse, AskApiStatus, AskCitation
from app.services.public_notices_service import SlidingWindowRateLimiter
from app.services.qa.ask_service import (
    AskRateLimitError,
    AskResponse,
    AskServiceError,
    AskTimeoutError,
    AskUnavailableError,
    answer_question,
)
from app.services.supabase import SupabaseService, get_supabase_service

logger = logging.getLogger(__name__)

router = APIRouter()

ASK_RATE_LIMIT_MAX_REQUESTS = 10
ASK_RATE_LIMIT_WINDOW_SECONDS = 60
ask_rate_limiter = SlidingWindowRateLimiter()

_CONFIDENCE_TO_STATUS: Dict[str, AskApiStatus] = {
    "high": "answered",
    "medium": "answered",
    "uncertain": "uncertain",
    "not_found": "not_found",
}


def _extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_ip = forwarded.split(",", 1)[0].strip()
        if first_ip:
            return first_ip
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _to_api_response(result: AskResponse) -> AskApiResponse:
    """Map internal AskResponse to the API_CONTRACTS.md §7.7 public payload."""
    api_status = _CONFIDENCE_TO_STATUS.get(result.confidence_level, "uncertain")
    if api_status == "not_found":
        return AskApiResponse(answer=result.answer, status="not_found", citations=[])

    citations = [
        AskCitation(
            notice_id=src.notice_id,
            notice_title=src.notice_title or "Untitled Notice",
            page=src.page_number,
            excerpt=src.excerpt,
        )
        for src in result.supporting_sources
    ]
    return AskApiResponse(
        answer=result.answer,
        status=api_status,
        citations=citations,
    )


@router.post(
    "/ask",
    response_model=AskApiResponse,
    summary="Ask a question grounded in published notices",
    description=(
        "Answer public questions strictly from retrieved published notice chunks "
        "with source citations per API_CONTRACTS.md §7.7."
    ),
)
async def ask_endpoint(
    payload: AskApiRequest,
    request: Request,
    supabase_service: SupabaseService = Depends(get_supabase_service),
) -> AskApiResponse:
    """Handle grounded Q&A requests with rate limiting and safe HTTP 503 fallbacks."""
    client_ip = _extract_client_ip(request)
    try:
        ask_rate_limiter.check_and_record(
            client_ip,
            max_requests=ASK_RATE_LIMIT_MAX_REQUESTS,
            window_seconds=ASK_RATE_LIMIT_WINDOW_SECONDS,
        )
    except HTTPException as exc:
        if exc.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many questions submitted. Please try again later.",
            ) from exc
        raise

    try:
        result = await answer_question(
            payload.question,
            audience=payload.audience,
            supabase_service=supabase_service,
        )
    except ValueError as exc:
        http_422 = getattr(status, "HTTP_422_UNPROCESSABLE_CONTENT", 422)
        raise HTTPException(status_code=http_422, detail=str(exc)) from exc
    except AskTimeoutError as exc:
        logger.warning("Ask endpoint timeout fallback (503): %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The question-answering service timed out. Please try again later.",
        ) from exc
    except AskRateLimitError as exc:
        logger.warning("Ask endpoint provider rate-limit fallback (503): %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The question-answering service is temporarily rate-limited. Please try again later.",
        ) from exc
    except (AskUnavailableError, AskServiceError) as exc:
        logger.warning("Ask endpoint unavailable fallback (503): %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The question-answering service is temporarily unavailable. Please try again later.",
        ) from exc

    return _to_api_response(result)
