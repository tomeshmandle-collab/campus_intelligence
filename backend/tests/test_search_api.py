"""Tests for GET /api/v1/search, search service, and RPC migration (P2-2 / M08)."""

import asyncio
from pathlib import Path
import re
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from app.main import app
from app.services.search.chunker import chunk_and_store_notice_pages
from app.services.search.search_service import retrieve_published_chunks
from app.services.supabase import SupabaseService, get_supabase_service

RPC_MIGRATION_PATH = (
    Path(__file__).resolve().parent.parent / "migrations" / "004_search_chunks_rpc.sql"
)


def _seed_mock_service() -> SupabaseService:
    svc = SupabaseService(is_mock=True)

    notices = [
        {
            "id": "n-student-exam",
            "title": "Extension of Examination Form Submission",
            "summary": "Extended deadline for online exam form submission.",
            "audience": "student",
            "category": "examination",
            "publication_status": "published",
            "relationship_status": "current",
            "published_at": "2026-09-17T10:00:00Z",
            "storage_path": "originals/n-student-exam.pdf",
            "review_reasons": [],
        },
        {
            "id": "n-all-library",
            "title": "Library Book Return Notice",
            "summary": "Grace period for overdue library books.",
            "audience": "all",
            "category": "general",
            "publication_status": "published",
            "relationship_status": "current",
            "published_at": "2026-09-05T10:00:00Z",
            "storage_path": "originals/n-all-library.pdf",
            "review_reasons": [],
        },
        {
            "id": "n-faculty-workshop",
            "title": "Faculty Development Programme on AI",
            "summary": "One-week FDP registration for faculty.",
            "audience": "faculty",
            "category": "general",
            "publication_status": "published",
            "relationship_status": "current",
            "published_at": "2026-08-22T10:00:00Z",
            "storage_path": "originals/n-faculty-workshop.pdf",
        },
        {
            "id": "n-unspecified-grievance",
            "title": "Student Grievance Redressal Committee",
            "summary": "Committee constitution circular.",
            "audience": "unspecified",
            "category": "general",
            "publication_status": "published",
            "relationship_status": "current",
            "published_at": "2026-08-01T10:00:00Z",
            "storage_path": "originals/n-unspecified-grievance.pdf",
        },
        {
            "id": "n-held-secret",
            "title": "Held Examination Draft",
            "summary": "Must never appear in public search.",
            "audience": "student",
            "category": "examination",
            "publication_status": "held",
            "relationship_status": "current",
            "published_at": None,
            "storage_path": "originals/n-held-secret.pdf",
        },
        {
            "id": "n-withdrawn-old",
            "title": "Withdrawn Examination Circular",
            "summary": "Withdrawn notice must never appear in public search.",
            "audience": "student",
            "category": "examination",
            "publication_status": "withdrawn",
            "relationship_status": "cancelled",
            "published_at": "2026-07-01T10:00:00Z",
            "storage_path": "originals/n-withdrawn-old.pdf",
        },
    ]

    for notice in notices:
        asyncio.run(svc.insert_notice(notice))

    asyncio.run(
        chunk_and_store_notice_pages(
            "n-student-exam",
            [
                {
                    "page_number": 1,
                    "extracted_text": "Examination form submission deadline extended to 2026-09-24.",
                },
                {
                    "page_number": 2,
                    "extracted_text": "Examination fee submission examination portal instructions for Semester III and V.",
                },
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-all-library",
            [
                {
                    "page_number": 1,
                    "extracted_text": "Overdue library books grace period closes on 2026-09-20.",
                }
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-faculty-workshop",
            [
                {
                    "page_number": 1,
                    "extracted_text": "One-week faculty workshop on artificial intelligence and examination design.",
                }
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-unspecified-grievance",
            [
                {
                    "page_number": 1,
                    "extracted_text": "Notification of grievance redressal committee constitution.",
                }
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-held-secret",
            [{"page_number": 1, "extracted_text": "Examination form secret held content."}],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-withdrawn-old",
            [{"page_number": 1, "extracted_text": "Examination form withdrawn content."}],
            supabase_service=svc,
        )
    )
    return svc


def _with_mock_client(svc: SupabaseService):
    app.dependency_overrides[get_supabase_service] = lambda: svc
    return TestClient(app)


def test_search_excludes_held_and_withdrawn_and_matches_contract():
    svc = _seed_mock_service()
    try:
        client = _with_mock_client(svc)
        resp = client.get("/api/v1/search", params={"q": "examination"})
        assert resp.status_code == 200
        body = resp.json()

        assert body["query"] == "examination"
        ids = [item["notice"]["id"] for item in body["items"]]
        assert "n-student-exam" in ids
        assert "n-faculty-workshop" in ids
        assert "n-held-secret" not in ids
        assert "n-withdrawn-old" not in ids

        for item in body["items"]:
            assert item["match_type"] == "keyword"
            assert isinstance(item["source_page"], int)
            assert "<mark>" not in item["matched_text"]
            assert "storage_path" not in item["notice"]
            assert "review_reasons" not in item["notice"]

        assert body["pagination"]["total"] == len(body["items"])
        assert body["pagination"]["has_more"] is False
    finally:
        app.dependency_overrides.clear()


def test_search_respects_audience_and_unspecified_separation():
    svc = _seed_mock_service()
    try:
        client = _with_mock_client(svc)

        student_resp = client.get(
            "/api/v1/search", params={"q": "grievance", "audience": "student"}
        )
        assert student_resp.status_code == 200
        assert student_resp.json()["items"] == []

        unspec_resp = client.get(
            "/api/v1/search", params={"q": "grievance", "audience": "unspecified"}
        )
        assert unspec_resp.status_code == 200
        assert [i["notice"]["id"] for i in unspec_resp.json()["items"]] == [
            "n-unspecified-grievance"
        ]

        all_resp = client.get("/api/v1/search", params={"q": "grievance", "audience": "all"})
        assert all_resp.status_code == 200
        assert [i["notice"]["id"] for i in all_resp.json()["items"]] == [
            "n-unspecified-grievance"
        ]

        student_lib = client.get(
            "/api/v1/search", params={"q": "library", "audience": "student"}
        )
        assert student_lib.status_code == 200
        assert [i["notice"]["id"] for i in student_lib.json()["items"]] == ["n-all-library"]
    finally:
        app.dependency_overrides.clear()


def test_search_category_alias_and_pagination_with_page_param():
    svc = _seed_mock_service()
    try:
        client = _with_mock_client(svc)

        cat_resp = client.get(
            "/api/v1/search", params={"q": "examination", "category": "Exams"}
        )
        assert cat_resp.status_code == 200
        assert [i["notice"]["id"] for i in cat_resp.json()["items"]] == ["n-student-exam"]

        page_resp = client.get("/api/v1/search", params={"q": "examination", "page": 2, "limit": 1})
        assert page_resp.status_code == 200
        body = page_resp.json()
        assert body["pagination"] == {"limit": 1, "offset": 1, "total": 2, "has_more": False}
        assert len(body["items"]) == 1
    finally:
        app.dependency_overrides.clear()


def test_search_blank_query_rejected_and_no_results_returns_empty_list():
    svc = _seed_mock_service()
    try:
        client = _with_mock_client(svc)

        blank_resp = client.get("/api/v1/search", params={"q": "   "})
        assert blank_resp.status_code == 422

        none_resp = client.get("/api/v1/search", params={"q": "quantum teleportation"})
        assert none_resp.status_code == 200
        assert none_resp.json() == {
            "query": "quantum teleportation",
            "items": [],
            "pagination": {"limit": 20, "offset": 0, "total": 0, "has_more": False},
        }
    finally:
        app.dependency_overrides.clear()


def test_retrieve_published_chunks_keeps_internal_relevance_score_for_ask():
    svc = _seed_mock_service()
    matches, total = asyncio.run(
        retrieve_published_chunks(
            svc,
            query="examination",
            audience="student",
            limit=5,
            deduplicate=False,
        )
    )
    assert total == 2
    assert len(matches) == 2
    assert matches[0].source_page == 2  # Higher frequency of 'examination'
    assert matches[0].relevance_score >= matches[1].relevance_score > 0


def test_live_supabase_search_calls_rpc_with_expected_parameters():
    svc = SupabaseService(url="https://example.supabase.co", service_role_key="test-key")
    mock_resp = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "notice_id": "11111111-1111-1111-1111-111111111111",
                "title": "Exam Notice",
                "summary": "Summary text",
                "relationship_status": "current",
                "matched_text": "Exam form deadline extended",
                "source_page": 2,
                "rank": 0.75,
                "total_count": 1,
            }
        ],
    )
    mock_client = AsyncMock()
    mock_client.post.return_value = mock_resp
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = False

    with patch("app.services.supabase.httpx.AsyncClient", return_value=mock_client):
        rows, total = asyncio.run(
            svc.search_published_chunks(
                query="exam form",
                audience="student",
                category="examination",
                limit=10,
                offset=0,
                deduplicate=True,
            )
        )

    assert total == 1
    assert len(rows) == 1
    mock_client.post.assert_awaited_once()
    call_url = mock_client.post.call_args.args[0]
    call_json = mock_client.post.call_args.kwargs["json"]
    assert call_url == "https://example.supabase.co/rest/v1/rpc/search_published_notice_chunks"
    assert call_json == {
        "p_query": "exam form",
        "p_audience": "student",
        "p_category": "examination",
        "p_limit": 10,
        "p_offset": 0,
        "p_deduplicate": True,
    }


def test_search_rpc_migration_security_and_fts_checks():
    sql = RPC_MIGRATION_PATH.read_text(encoding="utf-8")
    assert re.search(r"websearch_to_tsquery\s*\(", sql, re.IGNORECASE)
    assert re.search(r"ts_rank\s*\(", sql, re.IGNORECASE)
    assert re.search(r"ts_headline\s*\(", sql, re.IGNORECASE)
    assert re.search(r"publication_status\s*=\s*'published'", sql, re.IGNORECASE)
    assert re.search(r"REVOKE\s+ALL\s+ON\s+FUNCTION", sql, re.IGNORECASE)
    assert re.search(r"GRANT\s+EXECUTE\s+ON\s+FUNCTION", sql, re.IGNORECASE)
    assert re.search(r"service_role", sql, re.IGNORECASE)
