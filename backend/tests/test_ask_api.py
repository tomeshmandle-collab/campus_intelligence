"""Endpoint tests for POST /api/v1/ask (API_CONTRACTS.md §7.7 / P2-3)."""

from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.api.v1 import ask as ask_module
from app.main import app
from app.services.qa.ask_service import (
    AskRateLimitError,
    AskResponse,
    AskTimeoutError,
    AskUnavailableError,
    NOT_FOUND_ANSWER,
    SupportingSource,
)
from app.services.supabase import SupabaseService, get_supabase_service


def _client():
    svc = SupabaseService(is_mock=True)
    app.dependency_overrides[get_supabase_service] = lambda: svc
    ask_module.ask_rate_limiter.reset()
    return TestClient(app)


def test_ask_returns_answered_with_mapped_citations():
    client = _client()
    mocked = AskResponse(
        answer="The extended deadline is 2026-09-24.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title="Extension of Exam Form Deadline",
                page_number=1,
                excerpt="Applications/submissions close strictly on 2026-09-24.",
            )
        ],
    )
    try:
        with patch(
            "app.api.v1.ask.answer_question",
            new=AsyncMock(return_value=mocked),
        ) as mock_fn:
            resp = client.post(
                "/api/v1/ask",
                json={"question": "When is the exam form deadline?", "audience": "student"},
            )

        assert resp.status_code == 200
        assert resp.json() == {
            "answer": "The extended deadline is 2026-09-24.",
            "status": "answered",
            "citations": [
                {
                    "notice_id": "n-11",
                    "notice_title": "Extension of Exam Form Deadline",
                    "page": 1,
                    "excerpt": "Applications/submissions close strictly on 2026-09-24.",
                }
            ],
        }
        assert mock_fn.await_args.kwargs["audience"] == "student"
    finally:
        app.dependency_overrides.clear()


def test_ask_maps_medium_uncertain_and_not_found_statuses():
    client = _client()
    try:
        medium = AskResponse(
            answer="The notice mentions 2026-09-24.",
            confidence_level="medium",
            supporting_sources=[
                SupportingSource(
                    notice_id="n-11",
                    notice_title=None,
                    page_number=2,
                    excerpt="Deadline 2026-09-24.",
                )
            ],
        )
        with patch("app.api.v1.ask.answer_question", new=AsyncMock(return_value=medium)):
            resp = client.post("/api/v1/ask", json={"question": "When is the deadline?"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "answered"
        assert resp.json()["citations"][0]["notice_title"] == "Untitled Notice"

        uncertain = AskResponse(
            answer="The available notices conflict on this date.",
            confidence_level="uncertain",
            supporting_sources=[],
        )
        with patch("app.api.v1.ask.answer_question", new=AsyncMock(return_value=uncertain)):
            resp = client.post("/api/v1/ask", json={"question": "Which date applies?"})
        assert resp.status_code == 200
        assert resp.json()["status"] == "uncertain"

        not_found = AskResponse(
            answer=NOT_FOUND_ANSWER,
            confidence_level="not_found",
            supporting_sources=[],
        )
        with patch("app.api.v1.ask.answer_question", new=AsyncMock(return_value=not_found)):
            resp = client.post("/api/v1/ask", json={"question": "What is today's lunch menu?"})
        assert resp.status_code == 200
        assert resp.json() == {
            "answer": NOT_FOUND_ANSWER,
            "status": "not_found",
            "citations": [],
        }
    finally:
        app.dependency_overrides.clear()


def test_ask_maps_timeout_rate_limit_and_unavailable_to_503():
    client = _client()
    try:
        for exc in (
            AskTimeoutError("deadline exceeded"),
            AskRateLimitError("429 quota exceeded"),
            AskUnavailableError("API_KEY missing"),
        ):
            with patch("app.api.v1.ask.answer_question", new=AsyncMock(side_effect=exc)):
                resp = client.post("/api/v1/ask", json={"question": "Exam deadline?"})
            assert resp.status_code == 503
            body_text = resp.text.lower()
            assert "traceback" not in body_text
            assert "api_key" not in body_text
    finally:
        app.dependency_overrides.clear()


def test_ask_validates_request_payload():
    client = _client()
    try:
        assert client.post("/api/v1/ask", json={"question": "   "}).status_code == 422
        assert client.post("/api/v1/ask", json={"question": "x" * 501}).status_code == 422
        assert (
            client.post(
                "/api/v1/ask",
                json={"question": "Exam deadline?", "audience": "admin"},
            ).status_code
            == 422
        )
    finally:
        app.dependency_overrides.clear()


def test_ask_enforces_per_ip_rate_limit():
    client = _client()
    not_found = AskResponse(
        answer=NOT_FOUND_ANSWER,
        confidence_level="not_found",
        supporting_sources=[],
    )
    try:
        with (
            patch.object(ask_module, "ASK_RATE_LIMIT_MAX_REQUESTS", 2),
            patch("app.api.v1.ask.answer_question", new=AsyncMock(return_value=not_found)),
        ):
            assert client.post("/api/v1/ask", json={"question": "q1"}).status_code == 200
            assert client.post("/api/v1/ask", json={"question": "q2"}).status_code == 200
            third = client.post("/api/v1/ask", json={"question": "q3"})
            assert third.status_code == 429
    finally:
        app.dependency_overrides.clear()
