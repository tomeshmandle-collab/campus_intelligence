"""Unit tests for the page-aware notice chunk generator service (P2-2 / M08)."""

import asyncio
from unittest.mock import MagicMock, patch

import pytest

from app.services.extraction.pdf_extractor import ExtractedPage
from app.services.search.chunker import (
    NoticeChunk,
    chunk_and_store_notice_pages,
    chunk_notice_pages,
    save_notice_chunks,
    split_text_into_chunks,
)
from app.services.supabase import SupabaseService


def _make_paragraph(word_count: int, prefix: str = "word") -> str:
    return " ".join(f"{prefix}{i}" for i in range(1, word_count + 1))


def test_split_text_groups_paragraphs_within_bounds():
    paragraphs = [
        _make_paragraph(120, "p1w"),
        _make_paragraph(140, "p2w"),
        _make_paragraph(150, "p3w"),
        _make_paragraph(150, "p4w"),
    ]
    text = "\n\n".join(paragraphs)

    chunks = split_text_into_chunks(text, min_words=200, max_words=400)

    assert len(chunks) == 2
    assert 200 <= len(chunks[0].split()) <= 400
    assert 200 <= len(chunks[1].split()) <= 400
    assert "p1w1" in chunks[0] and "p2w140" in chunks[0]
    assert "p3w1" in chunks[1] and "p4w150" in chunks[1]


def test_split_text_preserves_short_page_as_single_chunk():
    short_text = "Short official notice.\n\nSubmission closes on 2026-09-24."

    chunks = split_text_into_chunks(short_text, min_words=200, max_words=400)

    assert len(chunks) == 1
    assert "Short official notice." in chunks[0]
    assert "Submission closes on 2026-09-24." in chunks[0]


def test_split_text_splits_oversized_paragraph_on_sentence_boundaries():
    sentences = [
        f"Sentence {idx} contains " + " ".join(f"tok{idx}_{j}" for j in range(1, 56)) + "."
        for idx in range(1, 10)
    ]
    oversized = " ".join(sentences)

    chunks = split_text_into_chunks(oversized, min_words=200, max_words=400)

    assert len(chunks) >= 2
    for chunk in chunks:
        assert len(chunk.split()) <= 400
    assert "tok1_1" in chunks[0]
    assert "tok9_55" in chunks[-1]


def test_split_text_splits_run_on_sentence_exceeding_max_words():
    long_sentence = _make_paragraph(850, "runon")

    chunks = split_text_into_chunks(long_sentence, min_words=200, max_words=400)

    assert len(chunks) == 3
    assert [len(c.split()) for c in chunks] == [400, 400, 50]


def test_split_text_skips_blank_input_and_rejects_invalid_bounds():
    assert split_text_into_chunks("") == []
    assert split_text_into_chunks("   \n\n\t  ") == []

    with pytest.raises(ValueError):
        split_text_into_chunks("hello world", min_words=0, max_words=100)
    with pytest.raises(ValueError):
        split_text_into_chunks("hello world", min_words=300, max_words=200)


def test_chunk_notice_pages_strictly_preserves_page_and_notice_ids():
    pages = [
        ExtractedPage(page_number=2, extracted_text=_make_paragraph(110, "page2w")),
        ExtractedPage(page_number=1, extracted_text=_make_paragraph(120, "page1w")),
        {"page_number": 3, "extracted_text": "   \n\n  "},
        {"page_number": 4, "text": _make_paragraph(260, "page4w")},
    ]

    chunks = chunk_notice_pages("notice-abc-123", pages)

    assert [c.page_number for c in chunks] == [1, 2, 4]
    assert all(c.notice_id == "notice-abc-123" for c in chunks)
    assert "page1w1" in chunks[0].chunk_text and "page2w1" not in chunks[0].chunk_text
    assert "page2w1" in chunks[1].chunk_text and "page1w1" not in chunks[1].chunk_text
    assert "page4w1" in chunks[2].chunk_text
    assert all(isinstance(c, NoticeChunk) for c in chunks)


def test_chunk_notice_pages_validates_inputs():
    with pytest.raises(ValueError):
        chunk_notice_pages("   ", [{"page_number": 1, "extracted_text": "content"}])
    with pytest.raises(ValueError):
        chunk_notice_pages("notice-1", [{"page_number": 0, "extracted_text": "content"}])
    with pytest.raises(ValueError):
        chunk_notice_pages("notice-1", [{"page_number": True, "extracted_text": "content"}])
    with pytest.raises(TypeError):
        chunk_notice_pages("notice-1", ["not-a-page"])  # type: ignore[list-item]


def test_notice_chunk_row_omits_generated_search_vector():
    chunk = NoticeChunk(
        notice_id="notice-uuid-1",
        page_number=2,
        chunk_text="Example notice paragraph text.",
        word_count=4,
    )

    row = chunk.to_notice_chunk_row()

    assert row == {
        "notice_id": "notice-uuid-1",
        "page_number": 2,
        "chunk_text": "Example notice paragraph text.",
    }
    assert "search_vector" not in row
    assert "chunk_index" not in row


def test_chunk_and_store_replaces_existing_chunks_in_memory():
    svc = SupabaseService(is_mock=True)
    notice_id = "11111111-1111-1111-1111-111111111111"

    first_pages = [
        {"page_number": 1, "extracted_text": _make_paragraph(250, "first")},
        {"page_number": 2, "extracted_text": _make_paragraph(100, "second")},
    ]
    created = asyncio.run(
        chunk_and_store_notice_pages(notice_id, first_pages, supabase_service=svc)
    )
    assert len(created) == 2

    stored = asyncio.run(svc.get_notice_chunks(notice_id))
    assert len(stored) == 2
    assert [row["page_number"] for row in stored] == [1, 2]
    assert all(row["notice_id"] == notice_id for row in stored)
    assert "search_vector" not in stored[0]

    # Re-chunking should replace prior chunks rather than append duplicates
    updated_pages = [{"page_number": 1, "extracted_text": "Updated concise notice text."}]
    updated_chunks = chunk_notice_pages(notice_id, updated_pages)
    save_notice_chunks(notice_id, updated_chunks, supabase_service=svc)

    stored_after = asyncio.run(svc.get_notice_chunks(notice_id))
    assert len(stored_after) == 1
    assert stored_after[0]["chunk_text"] == "Updated concise notice text."


def test_replace_notice_chunks_live_postgrest_deletes_then_inserts_without_search_vector():
    svc = SupabaseService(url="https://example.supabase.co", service_role_key="test-key")
    notice_id = "22222222-2222-2222-2222-222222222222"
    chunks = chunk_notice_pages(
        notice_id,
        [{"page_number": 1, "extracted_text": "Official exam form extension notice."}],
    )

    mock_del_resp = MagicMock(status_code=204, text="")
    mock_post_resp = MagicMock(
        status_code=201,
        text="[]",
        json=lambda: [
            {
                "id": 10,
                "notice_id": notice_id,
                "page_number": 1,
                "chunk_text": "Official exam form extension notice.",
            }
        ],
    )
    mock_client = MagicMock()
    mock_client.delete.return_value = mock_del_resp
    mock_client.post.return_value = mock_post_resp
    mock_client.__enter__.return_value = mock_client
    mock_client.__exit__.return_value = False

    with patch("app.services.supabase.httpx.Client", return_value=mock_client):
        saved = save_notice_chunks(notice_id, chunks, supabase_service=svc)

    assert len(saved) == 1
    mock_client.delete.assert_called_once()
    del_url = mock_client.delete.call_args.args[0]
    assert del_url == f"https://example.supabase.co/rest/v1/notice_chunks?notice_id=eq.{notice_id}"

    mock_client.post.assert_called_once()
    post_url = mock_client.post.call_args.args[0]
    post_json = mock_client.post.call_args.kwargs["json"]
    assert post_url == "https://example.supabase.co/rest/v1/notice_chunks"
    assert post_json == [
        {
            "notice_id": notice_id,
            "page_number": 1,
            "chunk_text": "Official exam form extension notice.",
        }
    ]
    assert "search_vector" not in post_json[0]
