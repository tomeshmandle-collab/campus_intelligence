"""Post-generation citation verification and grounding validator (M09 / P2-4).

Prevents fabricated or misattributed citations from reaching public users:
- Every ``SupportingSource`` in ``AskResponse.supporting_sources`` must match a
  retrieved chunk with the same ``notice_id`` and ``page_number``.
- Matching succeeds when the normalized quoted excerpt is an exact substring of
  the retrieved chunk text OR achieves a sliding-window fuzzy similarity ratio
  strictly greater than ``min_similarity`` (default ``0.85`` / 85%).
- Fabricated, misattributed, or unverified citations are removed.
- If zero valid citations remain on a non-``not_found`` response,
  ``confidence_level`` is downgraded to ``'uncertain'``.
"""

from collections import defaultdict
from difflib import SequenceMatcher
import logging
import re
from typing import Dict, List, Sequence, Tuple

from app.schemas.search import RankedChunkMatch
from app.services.qa.ask_service import AskResponse, SupportingSource

logger = logging.getLogger(__name__)

DEFAULT_FUZZY_THRESHOLD = 0.85


def _normalize_text(text: str) -> str:
    """Lowercase and collapse whitespace for deterministic citation comparison."""
    cleaned = (
        (text or "")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )
    return re.sub(r"\s+", " ", cleaned).strip().lower()


def best_fuzzy_similarity(excerpt: str, chunk_text: str) -> float:
    """Compute the best sliding-window ``SequenceMatcher`` ratio for ``excerpt`` in ``chunk_text``."""
    norm_excerpt = _normalize_text(excerpt)
    norm_chunk = _normalize_text(chunk_text)
    if not norm_excerpt or not norm_chunk:
        return 0.0
    if norm_excerpt in norm_chunk:
        return 1.0

    excerpt_words = norm_excerpt.split()
    chunk_words = norm_chunk.split()
    if not chunk_words:
        return 0.0

    if len(chunk_words) <= len(excerpt_words):
        return SequenceMatcher(None, norm_excerpt, norm_chunk).ratio()

    # Check word-window sizes near the excerpt length so minor insertions/deletions still score accurately.
    target = len(excerpt_words)
    window_sizes = sorted({max(1, target - 1), target, min(len(chunk_words), target + 1)})

    best_ratio = 0.0
    for win_size in window_sizes:
        for start in range(0, len(chunk_words) - win_size + 1):
            candidate = " ".join(chunk_words[start : start + win_size])
            ratio = SequenceMatcher(None, norm_excerpt, candidate).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                if best_ratio == 1.0:
                    return 1.0
    return best_ratio


def excerpt_matches_chunk(
    excerpt: str,
    chunk_text: str,
    *,
    min_similarity: float = DEFAULT_FUZZY_THRESHOLD,
) -> bool:
    """Return True if ``excerpt`` appears in ``chunk_text`` via substring or fuzzy match > ``min_similarity``."""
    norm_excerpt = _normalize_text(excerpt)
    norm_chunk = _normalize_text(chunk_text)
    if not norm_excerpt or not norm_chunk:
        return False
    if norm_excerpt in norm_chunk:
        return True
    return best_fuzzy_similarity(norm_excerpt, norm_chunk) > min_similarity


def verify_citations(
    response: AskResponse,
    retrieved_chunks: Sequence[RankedChunkMatch],
    *,
    min_similarity: float = DEFAULT_FUZZY_THRESHOLD,
) -> AskResponse:
    """Validate and filter ``response.supporting_sources`` against retrieved chunks.

    - Preserves ``confidence_level='not_found'`` responses as-is.
    - Checks each cited source only against retrieved chunks matching both
      ``notice_id`` and ``page_number``.
    - Removes fabricated, wrong-page, or unretrieved citations.
    - Downgrades ``confidence_level`` to ``'uncertain'`` when zero valid citations remain.
    """
    if response.confidence_level == "not_found":
        return response

    chunks_by_key: Dict[Tuple[str, int], List[RankedChunkMatch]] = defaultdict(list)
    for chunk in retrieved_chunks:
        chunks_by_key[(chunk.notice_id, chunk.source_page)].append(chunk)

    valid_sources: List[SupportingSource] = []
    removed_count = 0

    for source in response.supporting_sources:
        candidates = chunks_by_key.get((source.notice_id, source.page_number), [])
        matched_chunk = next(
            (
                chunk
                for chunk in candidates
                if excerpt_matches_chunk(
                    source.excerpt,
                    chunk.matched_text,
                    min_similarity=min_similarity,
                )
            ),
            None,
        )
        if matched_chunk is None:
            removed_count += 1
            logger.warning(
                "Removed unverified citation for notice_id=%s page=%d",
                source.notice_id,
                source.page_number,
            )
            continue

        resolved_title = source.notice_title or matched_chunk.title
        valid_sources.append(
            SupportingSource(
                notice_id=source.notice_id,
                notice_title=resolved_title,
                page_number=source.page_number,
                excerpt=source.excerpt,
            )
        )

    if not valid_sources:
        return AskResponse(
            answer=response.answer,
            confidence_level="uncertain",
            supporting_sources=[],
        )

    return AskResponse(
        answer=response.answer,
        confidence_level=response.confidence_level,
        supporting_sources=valid_sources,
    )
