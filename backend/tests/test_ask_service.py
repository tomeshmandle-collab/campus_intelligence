"""Unit tests for the grounded Q&A orchestrator service (P2-3 / M09)."""

import asyncio
import json
from unittest.mock import patch

import pytest

from app.schemas.search import RankedChunkMatch
from app.services.qa.ask_service import (
    AskRateLimitError,
    AskResponse,
    AskTimeoutError,
    AskUnavailableError,
    NOT_FOUND_ANSWER,
    QA_SYSTEM_INSTRUCTION,
    answer_question,
    build_qa_prompt,
)
from app.services.search.chunker import chunk_and_store_notice_pages
from app.services.supabase import SupabaseService


def _seed_qa_service() -> SupabaseService:
    svc = SupabaseService(is_mock=True)
    asyncio.run(
        svc.insert_notice(
            {
                "id": "n-exam-ext",
                "title": "Extension of Exam Form Deadline",
                "summary": "Deadline extended to 2026-09-24.",
                "audience": "student",
                "category": "examination",
                "publication_status": "published",
                "relationship_status": "current",
                "published_at": "2026-09-17T10:00:00Z",
                "storage_path": "originals/n-exam-ext.pdf",
            }
        )
    )
    asyncio.run(
        svc.insert_notice(
            {
                "id": "n-held-secret",
                "title": "Unpublished Exam Draft",
                "summary": "Internal held draft.",
                "audience": "student",
                "category": "examination",
                "publication_status": "held",
                "relationship_status": "current",
                "published_at": None,
                "storage_path": "originals/n-held-secret.pdf",
            }
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-exam-ext",
            [
                {
                    "page_number": 1,
                    "extracted_text": "Exam form deadline extended strictly to 2026-09-24 for Semester III and V.",
                }
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-held-secret",
            [{"page_number": 1, "extracted_text": "Secret held exam draft deadline 2026-12-31."}],
            supabase_service=svc,
        )
    )
    return svc


def test_answer_question_returns_not_found_without_calling_gemini_when_no_matches():
    svc = _seed_qa_service()
    with patch("app.services.qa.ask_service._invoke_gemini_qa") as mock_gemini:
        resp = asyncio.run(
            answer_question("canteen lunch menu today", supabase_service=svc)
        )

    assert resp.confidence_level == "not_found"
    assert resp.answer == NOT_FOUND_ANSWER
    assert resp.supporting_sources == []
    mock_gemini.assert_not_called()


def test_answer_question_returns_not_found_when_below_relevance_threshold():
    svc = _seed_qa_service()
    low_match = [
        RankedChunkMatch(
            notice_id="n-exam-ext",
            title="Extension of Exam Form Deadline",
            summary="Summary",
            relationship_status="current",
            matched_text="Exam form deadline extended strictly to 2026-09-24.",
            source_page=1,
            relevance_score=0.01,
        )
    ]
    with (
        patch(
            "app.services.qa.ask_service.retrieve_published_chunks",
            return_value=(low_match, 1),
        ),
        patch("app.services.qa.ask_service._invoke_gemini_qa") as mock_gemini,
    ):
        resp = asyncio.run(
            answer_question(
                "exam form deadline",
                supabase_service=svc,
                min_relevance_score=0.05,
            )
        )

    assert resp.confidence_level == "not_found"
    assert resp.answer == NOT_FOUND_ANSWER
    mock_gemini.assert_not_called()


def test_answer_question_uses_published_evidence_only_and_parses_ask_response():
    svc = _seed_qa_service()
    gemini_payload = json.dumps(
        {
            "answer": "The extended exam form deadline is 2026-09-24.",
            "confidence_level": "high",
            "supporting_sources": [
                {
                    "notice_id": "n-exam-ext",
                    "notice_title": "Extension of Exam Form Deadline",
                    "page_number": 1,
                    "excerpt": "Exam form deadline extended strictly to 2026-09-24",
                }
            ],
        }
    )

    with patch(
        "app.services.qa.ask_service._invoke_gemini_qa",
        return_value=gemini_payload,
    ) as mock_gemini:
        resp = asyncio.run(
            answer_question(
                "exam form deadline",
                audience="student",
                supabase_service=svc,
            )
        )

    assert isinstance(resp, AskResponse)
    assert resp.confidence_level == "high"
    assert "2026-09-24" in resp.answer
    assert len(resp.supporting_sources) == 1
    assert resp.supporting_sources[0].notice_id == "n-exam-ext"
    assert resp.supporting_sources[0].page_number == 1

    prompt_sent = mock_gemini.call_args.args[0]
    assert "n-exam-ext" in prompt_sent
    assert "n-held-secret" not in prompt_sent
    assert "2026-12-31" not in prompt_sent


def test_build_qa_prompt_and_system_instruction_include_grounding_rules():
    assert "You are CAI Campus Intelligence assistant." in QA_SYSTEM_INSTRUCTION
    assert "ONLY the provided notice evidence below" in QA_SYSTEM_INSTRUCTION
    assert "Do not use external knowledge or fabricate facts." in QA_SYSTEM_INSTRUCTION
    assert "Quote the exact notice and page number for each fact." in QA_SYSTEM_INSTRUCTION

    prompt = build_qa_prompt(
        "When is the deadline?",
        [
            RankedChunkMatch(
                notice_id="n-1",
                title="Sample Notice",
                summary="Summary",
                relationship_status="current",
                matched_text="Deadline is 2026-09-24.",
                source_page=2,
                relevance_score=0.4,
            )
        ],
    )
    assert "<notice_evidence>" in prompt
    assert "notice_id: n-1" in prompt
    assert "page_number: 2" in prompt
    assert "<user_question>" in prompt


def test_answer_question_propagates_timeout_rate_limit_and_invalid_json():
    svc = _seed_qa_service()

    with patch(
        "app.services.qa.ask_service._invoke_gemini_qa",
        side_effect=AskTimeoutError("timed out"),
    ):
        with pytest.raises(AskTimeoutError):
            asyncio.run(answer_question("exam form deadline", supabase_service=svc))

    with patch(
        "app.services.qa.ask_service._invoke_gemini_qa",
        side_effect=AskRateLimitError("rate limited"),
    ):
        with pytest.raises(AskRateLimitError):
            asyncio.run(answer_question("exam form deadline", supabase_service=svc))

    with patch(
        "app.services.qa.ask_service._invoke_gemini_qa",
        return_value="not valid json",
    ):
        with pytest.raises(AskUnavailableError):
            asyncio.run(answer_question("exam form deadline", supabase_service=svc))


def test_answer_question_rejects_blank_or_oversized_question():
    svc = _seed_qa_service()
    with pytest.raises(ValueError):
        asyncio.run(answer_question("   ", supabase_service=svc))
    with pytest.raises(ValueError):
        asyncio.run(answer_question("x" * 501, supabase_service=svc))
