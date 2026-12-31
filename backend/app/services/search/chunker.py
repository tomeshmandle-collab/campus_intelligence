"""Page-aware paragraph chunk generator for notice full-text search (M08).

Splits extracted notice page text into logical paragraph chunks targeting
roughly 200-400 words while strictly preserving ``notice_id`` and
``page_number`` provenance.

Schema note:
    The active migration (``backend/migrations/001_initial_schema.sql``) defines
    ``notice_chunks`` with ``notice_id``, ``page_number``, ``chunk_text``, and a
    generated ``search_vector`` column (``to_tsvector('english', chunk_text)``).
    Because ``search_vector`` is ``GENERATED ALWAYS AS ... STORED``, callers
    must omit it from insert payloads so PostgreSQL populates it automatically.
"""

import re
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple, Union

from pydantic import BaseModel, Field

from app.services.extraction.pdf_extractor import ExtractedPage
from app.services.supabase import SupabaseService, get_supabase_service

DEFAULT_MIN_CHUNK_WORDS = 200
DEFAULT_MAX_CHUNK_WORDS = 400

_BLANK_LINE_SPLIT_RE = re.compile(r"\n[ \t]*\n+")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


class NoticeChunk(BaseModel):
    """A single page-scoped text chunk ready for persistence in ``notice_chunks``."""

    notice_id: str = Field(..., min_length=1, description="Parent notice UUID")
    page_number: int = Field(..., ge=1, description="1-based originating PDF page number")
    chunk_text: str = Field(..., min_length=1, description="Cleaned chunk text content")
    word_count: int = Field(..., ge=1, description="Whitespace-delimited word count")

    def to_notice_chunk_row(self) -> Dict[str, Any]:
        """Serialize strictly to insertable ``notice_chunks`` columns.

        ``search_vector`` is intentionally omitted because PostgreSQL generates
        ``to_tsvector('english', chunk_text)`` automatically on insert.
        """
        return {
            "notice_id": self.notice_id,
            "page_number": self.page_number,
            "chunk_text": self.chunk_text,
        }


def _count_words(text: str) -> int:
    return len(text.split())


def _normalize_paragraph(paragraph: str) -> str:
    return re.sub(r"\s+", " ", paragraph).strip()


def _split_oversized_paragraph(paragraph: str, *, max_words: int) -> List[str]:
    """Split a paragraph longer than ``max_words`` on sentence boundaries.

    Falls back to fixed word-window slicing only if an individual sentence
    exceeds ``max_words``.
    """
    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(paragraph) if s.strip()]
    pieces: List[str] = []
    current_parts: List[str] = []
    current_words = 0

    for sentence in sentences:
        sent_words = _count_words(sentence)
        if sent_words > max_words:
            if current_parts:
                pieces.append(" ".join(current_parts))
                current_parts = []
                current_words = 0
            words = sentence.split()
            for start in range(0, len(words), max_words):
                pieces.append(" ".join(words[start : start + max_words]))
            continue

        if current_parts and current_words + sent_words > max_words:
            pieces.append(" ".join(current_parts))
            current_parts = [sentence]
            current_words = sent_words
        else:
            current_parts.append(sentence)
            current_words += sent_words

    if current_parts:
        pieces.append(" ".join(current_parts))

    return pieces


def split_text_into_chunks(
    text: str,
    *,
    min_words: int = DEFAULT_MIN_CHUNK_WORDS,
    max_words: int = DEFAULT_MAX_CHUNK_WORDS,
) -> List[str]:
    """Split a single page's text into logical paragraph chunks.

    Paragraphs separated by blank lines are grouped together until adding the
    next paragraph would exceed ``max_words``. When a chunk reaches at least
    ``min_words`` and the next paragraph would push it above ``max_words``, the
    chunk is flushed before starting the next one. Oversized paragraphs are
    split on sentence boundaries so chunks stay within ``max_words``.
    """
    if min_words < 1 or max_words < min_words:
        raise ValueError(
            f"Invalid chunk word bounds: min_words={min_words}, max_words={max_words}. "
            "Expected 1 <= min_words <= max_words."
        )

    if not text or not text.strip():
        return []

    normalized_text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    raw_paragraphs = [
        _normalize_paragraph(part)
        for part in _BLANK_LINE_SPLIT_RE.split(normalized_text)
    ]
    paragraphs = [p for p in raw_paragraphs if p]
    if not paragraphs:
        return []

    units: List[str] = []
    for paragraph in paragraphs:
        if _count_words(paragraph) > max_words:
            units.extend(_split_oversized_paragraph(paragraph, max_words=max_words))
        else:
            units.append(paragraph)

    chunks: List[str] = []
    current_parts: List[str] = []
    current_words = 0

    for unit in units:
        unit_words = _count_words(unit)
        if not current_parts:
            current_parts = [unit]
            current_words = unit_words
            continue

        if current_words + unit_words <= max_words:
            current_parts.append(unit)
            current_words += unit_words
        else:
            chunks.append("\n\n".join(current_parts))
            current_parts = [unit]
            current_words = unit_words

    if current_parts:
        chunks.append("\n\n".join(current_parts))

    return chunks


def _extract_page_tuple(
    item: Union[ExtractedPage, Mapping[str, Any]],
) -> Tuple[int, str]:
    """Normalize an ``ExtractedPage`` or ``notice_pages`` mapping into ``(page_number, text)``."""
    if isinstance(item, ExtractedPage):
        page_number = item.page_number
        text = item.extracted_text
    elif isinstance(item, Mapping):
        raw_page = item.get("page_number")
        if not isinstance(raw_page, int) or isinstance(raw_page, bool) or raw_page < 1:
            raise ValueError(
                f"Each notice page must have a positive integer 'page_number', got {raw_page!r}."
            )
        page_number = raw_page
        raw_text = item.get("extracted_text")
        if raw_text is None:
            raw_text = item.get("text", "")
        text = str(raw_text or "")
    else:
        raise TypeError(f"Unsupported page item type: {type(item).__name__}")

    if page_number < 1:
        raise ValueError(f"page_number must be >= 1, got {page_number}.")

    return page_number, text


def chunk_notice_pages(
    notice_id: str,
    pages: Sequence[Union[ExtractedPage, Mapping[str, Any]]],
    *,
    min_words: int = DEFAULT_MIN_CHUNK_WORDS,
    max_words: int = DEFAULT_MAX_CHUNK_WORDS,
) -> List[NoticeChunk]:
    """Generate page-scoped ``NoticeChunk`` records for a notice.

    Content is never merged across page boundaries, so every chunk accurately
    retains its originating ``page_number`` and ``notice_id``.
    """
    cleaned_notice_id = (notice_id or "").strip()
    if not cleaned_notice_id:
        raise ValueError("notice_id must be a non-empty string.")

    normalized_pages = [_extract_page_tuple(page) for page in pages]
    normalized_pages.sort(key=lambda pair: pair[0])

    results: List[NoticeChunk] = []
    for page_number, page_text in normalized_pages:
        for chunk_text in split_text_into_chunks(
            page_text,
            min_words=min_words,
            max_words=max_words,
        ):
            results.append(
                NoticeChunk(
                    notice_id=cleaned_notice_id,
                    page_number=page_number,
                    chunk_text=chunk_text,
                    word_count=_count_words(chunk_text),
                )
            )
    return results


def save_notice_chunks(
    notice_id: str,
    chunks: Sequence[NoticeChunk],
    supabase_service: Optional[SupabaseService] = None,
) -> List[Dict[str, Any]]:
    """Synchronously replace persisted ``notice_chunks`` rows for a notice."""
    svc = supabase_service or get_supabase_service()
    rows = [chunk.to_notice_chunk_row() for chunk in chunks]
    return svc.replace_notice_chunks_sync(notice_id, rows)


async def chunk_and_store_notice_pages(
    notice_id: str,
    pages: Sequence[Union[ExtractedPage, Mapping[str, Any]]],
    *,
    supabase_service: Optional[SupabaseService] = None,
    min_words: int = DEFAULT_MIN_CHUNK_WORDS,
    max_words: int = DEFAULT_MAX_CHUNK_WORDS,
) -> List[NoticeChunk]:
    """Chunk notice pages and asynchronously persist them to ``notice_chunks``."""
    chunks = chunk_notice_pages(
        notice_id,
        pages,
        min_words=min_words,
        max_words=max_words,
    )
    svc = supabase_service or get_supabase_service()
    rows = [chunk.to_notice_chunk_row() for chunk in chunks]
    await svc.replace_notice_chunks(notice_id, rows)
    return chunks
