"""Grounded Question Answering (M09 / P2-3)."""

from app.services.qa.ask_service import (
    AskRateLimitError,
    AskResponse,
    AskServiceError,
    AskTimeoutError,
    AskUnavailableError,
    DEFAULT_MIN_RELEVANCE_SCORE,
    DEFAULT_TOP_K,
    NOT_FOUND_ANSWER,
    QA_SYSTEM_INSTRUCTION,
    SupportingSource,
    answer_question,
    build_qa_prompt,
)
from app.services.qa.citation_verifier import (
    DEFAULT_FUZZY_THRESHOLD,
    best_fuzzy_similarity,
    excerpt_matches_chunk,
    verify_citations,
)

__all__ = [
    "AskServiceError",
    "AskTimeoutError",
    "AskRateLimitError",
    "AskUnavailableError",
    "DEFAULT_MIN_RELEVANCE_SCORE",
    "DEFAULT_TOP_K",
    "DEFAULT_FUZZY_THRESHOLD",
    "NOT_FOUND_ANSWER",
    "QA_SYSTEM_INSTRUCTION",
    "SupportingSource",
    "AskResponse",
    "build_qa_prompt",
    "answer_question",
    "best_fuzzy_similarity",
    "excerpt_matches_chunk",
    "verify_citations",
]
