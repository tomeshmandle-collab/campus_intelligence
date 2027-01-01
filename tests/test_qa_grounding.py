"""Grounding and citation verification tests for M09 / P2-4."""

import asyncio
import json
from pathlib import Path
import sys
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.schemas.search import RankedChunkMatch  # noqa: E402
from app.services.qa.ask_service import (  # noqa: E402
    AskResponse,
    NOT_FOUND_ANSWER,
    SupportingSource,
    answer_question,
)
from app.services.qa.citation_verifier import (  # noqa: E402
    best_fuzzy_similarity,
    excerpt_matches_chunk,
    verify_citations,
)
from app.services.search.chunker import chunk_and_store_notice_pages  # noqa: E402
from app.services.supabase import SupabaseService  # noqa: E402


def _chunk(
    notice_id: str,
    page: int,
    text: str,
    title: str = "Official Notice",
    score: float = 0.5,
) -> RankedChunkMatch:
    return RankedChunkMatch(
        notice_id=notice_id,
        title=title,
        summary="Summary",
        relationship_status="current",
        matched_text=text,
        source_page=page,
        relevance_score=score,
    )


def _seed_published_and_held_service() -> SupabaseService:
    svc = SupabaseService(is_mock=True)
    asyncio.run(
        svc.insert_notice(
            {
                "id": "n-11",
                "title": "Extension of Last Date for Online Examination Form Submission",
                "summary": "Deadline extended to 2026-09-24.",
                "audience": "student",
                "category": "examination",
                "publication_status": "published",
                "relationship_status": "current",
                "published_at": "2026-09-17T10:00:00Z",
                "storage_path": "originals/n-11.pdf",
            }
        )
    )
    asyncio.run(
        svc.insert_notice(
            {
                "id": "n-held",
                "title": "Held Internal Draft",
                "summary": "Unpublished draft.",
                "audience": "student",
                "category": "examination",
                "publication_status": "held",
                "relationship_status": "current",
                "published_at": None,
                "storage_path": "originals/n-held.pdf",
            }
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-11",
            [
                {
                    "page_number": 1,
                    "extracted_text": (
                        "CRITICAL DATE: Applications/submissions close strictly on 2026-09-24. "
                        "Amended notice referencing earlier Notice No. 02 with new extended deadline."
                    ),
                }
            ],
            supabase_service=svc,
        )
    )
    asyncio.run(
        chunk_and_store_notice_pages(
            "n-held",
            [
                {
                    "page_number": 1,
                    "extracted_text": "Confidential held deadline is 2026-12-31.",
                }
            ],
            supabase_service=svc,
        )
    )
    return svc


def test_exact_substring_citation_is_verified_and_keeps_confidence():
    chunks = [
        _chunk(
            "n-11",
            1,
            "CRITICAL DATE: Applications/submissions close strictly on 2026-09-24.",
            title="Exam Extension",
        )
    ]
    response = AskResponse(
        answer="The deadline is 2026-09-24.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title=None,
                page_number=1,
                excerpt="Applications/submissions close strictly on 2026-09-24.",
            )
        ],
    )

    verified = verify_citations(response, chunks)

    assert verified.confidence_level == "high"
    assert len(verified.supporting_sources) == 1
    assert verified.supporting_sources[0].notice_title == "Exam Extension"


def test_fuzzy_match_above_85_percent_passes():
    chunk_text = "All applications for the merit scholarship close strictly on 2026-09-10 at the office."
    slightly_altered = "All applications for the merit scholarship close strictly on 2026-09-10"
    typo_variant = "applications for the merit schlarship close strictly on 2026-09-10"

    assert excerpt_matches_chunk(slightly_altered, chunk_text) is True
    assert best_fuzzy_similarity(typo_variant, chunk_text) > 0.85
    assert excerpt_matches_chunk(typo_variant, chunk_text) is True


def test_hallucinated_citation_removed_and_mixed_response_keeps_valid_source():
    chunks = [
        _chunk(
            "n-11",
            1,
            "CRITICAL DATE: Applications/submissions close strictly on 2026-09-24.",
        )
    ]
    response = AskResponse(
        answer="The deadline is 2026-09-24 with a late fee of Rs. 500.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title="Exam Extension",
                page_number=1,
                excerpt="Applications/submissions close strictly on 2026-09-24.",
            ),
            SupportingSource(
                notice_id="n-11",
                notice_title="Exam Extension",
                page_number=1,
                excerpt="A fabricated late fee penalty of Rs. 500 per day applies.",
            ),
        ],
    )

    verified = verify_citations(response, chunks)

    assert verified.confidence_level == "high"
    assert len(verified.supporting_sources) == 1
    assert "2026-09-24" in verified.supporting_sources[0].excerpt


def test_all_hallucinated_citations_downgrade_confidence_to_uncertain():
    chunks = [
        _chunk(
            "n-11",
            1,
            "CRITICAL DATE: Applications/submissions close strictly on 2026-09-24.",
        )
    ]
    response = AskResponse(
        answer="The late fine is Rs. 1000 per day.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title="Exam Extension",
                page_number=1,
                excerpt="Students must pay Rs. 1000 per day after the deadline.",
            )
        ],
    )

    verified = verify_citations(response, chunks)

    assert verified.confidence_level == "uncertain"
    assert verified.supporting_sources == []


def test_wrong_notice_id_or_page_number_is_rejected():
    chunks = [
        _chunk(
            "n-11",
            1,
            "Applications/submissions close strictly on 2026-09-24.",
        )
    ]
    wrong_page = AskResponse(
        answer="Deadline is 2026-09-24.",
        confidence_level="medium",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title="Exam Extension",
                page_number=2,
                excerpt="Applications/submissions close strictly on 2026-09-24.",
            )
        ],
    )
    wrong_notice = AskResponse(
        answer="Deadline is 2026-09-24.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-other",
                notice_title="Other Notice",
                page_number=1,
                excerpt="Applications/submissions close strictly on 2026-09-24.",
            )
        ],
    )

    verified_page = verify_citations(wrong_page, chunks)
    verified_notice = verify_citations(wrong_notice, chunks)

    assert verified_page.confidence_level == "uncertain"
    assert verified_page.supporting_sources == []
    assert verified_notice.confidence_level == "uncertain"
    assert verified_notice.supporting_sources == []


def test_multiple_chunks_same_page_verifies_against_matching_chunk():
    chunks = [
        _chunk("n-11", 1, "General header text without any dates."),
        _chunk("n-11", 1, "Grace period for overdue library books closes on 2026-09-20."),
    ]
    response = AskResponse(
        answer="Grace period closes on 2026-09-20.",
        confidence_level="high",
        supporting_sources=[
            SupportingSource(
                notice_id="n-11",
                notice_title="Library Notice",
                page_number=1,
                excerpt="overdue library books closes on 2026-09-20",
            )
        ],
    )

    verified = verify_citations(response, chunks)

    assert verified.confidence_level == "high"
    assert len(verified.supporting_sources) == 1


def test_not_found_response_is_preserved():
    response = AskResponse(
        answer=NOT_FOUND_ANSWER,
        confidence_level="not_found",
        supporting_sources=[],
    )
    verified = verify_citations(response, [])
    assert verified.confidence_level == "not_found"
    assert verified.answer == NOT_FOUND_ANSWER
    assert verified.supporting_sources == []


def test_answer_question_catches_hallucination_and_rejects_held_notice_citation():
    svc = _seed_published_and_held_service()
    hallucinated_gemini_json = json.dumps(
        {
            "answer": "The deadline is 2026-12-31.",
            "confidence_level": "high",
            "supporting_sources": [
                {
                    "notice_id": "n-held",
                    "notice_title": "Held Internal Draft",
                    "page_number": 1,
                    "excerpt": "Confidential held deadline is 2026-12-31.",
                }
            ],
        }
    )

    with patch(
        "app.services.qa.ask_service._invoke_gemini_qa",
        return_value=hallucinated_gemini_json,
    ) as mock_gemini:
        resp = asyncio.run(
            answer_question("extended deadline", audience="student", supabase_service=svc)
        )

    mock_gemini.assert_called_once()
    assert resp.confidence_level == "uncertain"
    assert resp.supporting_sources == []


def test_answer_question_returns_not_found_for_unanswerable_query():
    svc = _seed_published_and_held_service()
    with patch("app.services.qa.ask_service._invoke_gemini_qa") as mock_gemini:
        resp = asyncio.run(
            answer_question("What is today's canteen lunch menu?", supabase_service=svc)
        )

    assert resp.confidence_level == "not_found"
    assert resp.answer == NOT_FOUND_ANSWER
    assert resp.supporting_sources == []
    mock_gemini.assert_not_called()
