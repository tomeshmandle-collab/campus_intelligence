"""Search and chunking services (M08 Search & Retrieval)."""

from app.services.search.chunker import (
    DEFAULT_MAX_CHUNK_WORDS,
    DEFAULT_MIN_CHUNK_WORDS,
    NoticeChunk,
    chunk_and_store_notice_pages,
    chunk_notice_pages,
    save_notice_chunks,
    split_text_into_chunks,
)
from app.services.search.search_service import (
    retrieve_published_chunks,
    search_published_notices,
)

__all__ = [
    "DEFAULT_MIN_CHUNK_WORDS",
    "DEFAULT_MAX_CHUNK_WORDS",
    "NoticeChunk",
    "split_text_into_chunks",
    "chunk_notice_pages",
    "save_notice_chunks",
    "chunk_and_store_notice_pages",
    "retrieve_published_chunks",
    "search_published_notices",
]
