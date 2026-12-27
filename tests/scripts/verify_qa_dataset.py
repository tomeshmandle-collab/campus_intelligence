
"""
QA Dataset Verification Script for CAI Campus Intelligence (P2 Search & Q&A)

Validates search_qa_queries.json against P2-1 benchmark rules:
- Exactly 25 unique queries.
- Exact distribution: 8 keyword_search, 8 answerable_qa,
  6 unanswerable_qa, 3 amended_qa.
- Required fields and controlled vocabularies.
- Expected behavior matches query type.
- Notice filenames and aliases match manifest and disk.
- Source pages and excerpts are verified against sample PDFs.
- Amended queries distinguish authoritative and superseded notices.
- Unanswerable queries expect not_found with no sources.
- Recursive privacy checks for phone numbers and email addresses.
- Standard-library-only implementation.
"""

from collections import Counter
import json
import re
import sys
from pathlib import Path
from typing import Any


REQUIRED_FIELDS = (
    "id",
    "query_type",
    "query_text",
    "expected_behavior",
)

EXPECTED_QUERY_TYPE_COUNTS = {
    "keyword_search": 8,
    "answerable_qa": 8,
    "unanswerable_qa": 6,
    "amended_qa": 3,
}

EXPECTED_TOTAL_QUERIES = sum(EXPECTED_QUERY_TYPE_COUNTS.values())
ALLOWED_QUERY_TYPES = set(EXPECTED_QUERY_TYPE_COUNTS)

EXPECTED_BEHAVIOR_BY_TYPE = {
    "keyword_search": "return_matching_notices",
    "answerable_qa": "answered_with_citation",
    "unanswerable_qa": "not_found",
    "amended_qa": "reflect_latest_amended_notice",
}

ALLOWED_AUDIENCES = {
    "student",
    "faculty",
    "staff",
    "all",
    "unspecified",
}

ALLOWED_CATEGORIES = {
    "academic",
    "examination",
    "admissions",
    "events_workshops",
    "faculty",
    "administration",
    "general",
    "other",
}

ALLOWED_SOURCE_ROLES = {
    "authoritative",
    "superseded",
}

PHONE_PATTERN = re.compile(r"\b[6-9]\d{9}\b")
EMAIL_PATTERN = re.compile(
    r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"
)


def _unescape_pdf_literal(value: str) -> str:
    """Unescape PDF literal string escapes used by sample PDF files."""
    out = []
    i = 0

    while i < len(value):
        if (
            value[i] == "\\"
            and i + 1 < len(value)
            and value[i + 1] in "()\\"
        ):
            out.append(value[i + 1])
            i += 2
        else:
            out.append(value[i])
            i += 1

    return "".join(out)


def extract_pdf_pages_text(pdf_path: Path) -> list[str]:
    """
    Extract text per page from the generated sample PDF files.
    Uses Python standard library only.
    """
    raw = pdf_path.read_bytes().decode("latin1", errors="replace")

    streams = re.findall(
        r"stream\r?\n(.*?)\r?\nendstream",
        raw,
        re.DOTALL,
    )

    pages = []

    for stream in streams:
        lines = [
            _unescape_pdf_literal(match)
            for match in re.findall(
                r"\((.*?)\) Tj",
                stream,
                re.DOTALL,
            )
        ]
        pages.append("\n".join(lines))

    return pages


def _validate_filename_list(
    value: Any,
    field_name: str,
    manifest_by_filename: dict[str, dict],
    fixtures_dir: Path,
    item_errors: list[str],
) -> list[str]:
    """Validate notice filenames against manifest and disk."""

    if not isinstance(value, list):
        item_errors.append(
            f"'{field_name}' must be a list of non-empty strings"
        )
        return []

    if not all(
        isinstance(filename, str) and filename.strip()
        for filename in value
    ):
        item_errors.append(
            f"'{field_name}' must contain only non-empty strings"
        )
        return []

    seen = set()

    for filename in value:
        if filename in seen:
            item_errors.append(
                f"Duplicate filename '{filename}' in '{field_name}'"
            )

        seen.add(filename)

        if filename not in manifest_by_filename:
            item_errors.append(
                f"Unknown notice filename '{filename}' in '{field_name}'"
            )
        elif not (fixtures_dir / filename).is_file():
            item_errors.append(
                f"Notice PDF missing on disk: '{filename}'"
            )

    return value


def _validate_aliases(
    aliases: Any,
    filenames: list[str],
    alias_field: str,
    filename_field: str,
    item_errors: list[str],
) -> None:
    """Validate aliases against their corresponding notice filenames."""

    if not isinstance(aliases, list):
        item_errors.append(
            f"'{alias_field}' must be a list of non-empty strings"
        )
        return

    if not all(
        isinstance(alias, str) and alias.strip()
        for alias in aliases
    ):
        item_errors.append(
            f"'{alias_field}' must contain only non-empty strings"
        )
        return

    if len(aliases) != len(filenames):
        item_errors.append(
            f"'{alias_field}' length ({len(aliases)}) must match "
            f"'{filename_field}' length ({len(filenames)})"
        )
        return

    for alias, filename in zip(aliases, filenames):
        if not filename.startswith(f"{alias}_"):
            item_errors.append(
                f"Alias '{alias}' does not match filename '{filename}'"
            )


def _iter_strings(
    obj: Any,
    path: str = "$",
) -> list[tuple[str, str]]:
    """Recursively yield every string in a JSON structure."""

    found = []

    if isinstance(obj, str):
        found.append((path, obj))

    elif isinstance(obj, list):
        for index, element in enumerate(obj):
            found.extend(
                _iter_strings(element, f"{path}[{index}]")
            )

    elif isinstance(obj, dict):
        for key, value in obj.items():
            if isinstance(key, str):
                found.append(
                    (f"{path}.<key:{key}>", key)
                )

            found.extend(
                _iter_strings(value, f"{path}.{key}")
            )

    return found


def _check_privacy_recursive(
    item: dict[str, Any],
    item_errors: list[str],
) -> None:
    """Check all strings recursively for phone numbers and email addresses."""

    for field_path, value in _iter_strings(item):

        if PHONE_PATTERN.search(value):
            item_errors.append(
                f"Privacy check failed: potential phone number at {field_path}"
            )

        if EMAIL_PATTERN.search(value):
            item_errors.append(
                f"Privacy check failed: potential email address at {field_path}"
            )


def _load_manifest(
    manifest_path: Path,
) -> dict[str, dict] | None:
    """Load and validate the sample notice manifest."""

    try:
        manifest = json.loads(
            manifest_path.read_text(encoding="utf-8")
        )
    except Exception as exc:
        print(f"[ERROR] Failed to parse manifest: {exc}")
        return None

    if not isinstance(manifest, list) or not manifest:
        print(
            "[ERROR] Manifest root must be a non-empty JSON array."
        )
        return None

    manifest_by_filename = {}
    manifest_errors = []

    for index, entry in enumerate(manifest, 1):

        if not isinstance(entry, dict):
            manifest_errors.append(
                f"Manifest entry #{index} must be a JSON object."
            )
            continue

        filename = entry.get("filename")

        if not isinstance(filename, str) or not filename.strip():
            manifest_errors.append(
                f"Manifest entry #{index} has invalid filename."
            )
            continue

        if filename in manifest_by_filename:
            manifest_errors.append(
                f"Duplicate manifest filename '{filename}'."
            )
            continue

        page_count = entry.get("page_count")

        if (
            not isinstance(page_count, int)
            or isinstance(page_count, bool)
            or page_count < 1
        ):
            manifest_errors.append(
                f"Invalid page_count for '{filename}'."
            )
            continue

        manifest_by_filename[filename] = entry

    if manifest_errors:
        print("[ERROR] Invalid manifest structure:")

        for error in manifest_errors:
            print(f"  - {error}")

        return None

    return manifest_by_filename


def verify_qa_dataset() -> bool:

    script_dir = Path(__file__).resolve().parent
    repo_root = script_dir.parent.parent

    dataset_path = (
        repo_root
        / "tests"
        / "fixtures"
        / "qa"
        / "search_qa_queries.json"
    )

    fixtures_dir = (
        repo_root
        / "tests"
        / "fixtures"
        / "sample_notices"
    )

    manifest_path = fixtures_dir / "manifest.json"

    print("=" * 80)
    print("CAI Campus Intelligence — P2 Search & Q&A Dataset Verification")
    print(f"Dataset Path : {dataset_path}")
    print(f"Manifest Path: {manifest_path}")
    print("=" * 80)

    if not dataset_path.is_file():
        print(f"[ERROR] Dataset file not found: {dataset_path}")
        return False

    if not manifest_path.is_file():
        print(f"[ERROR] Manifest file not found: {manifest_path}")
        return False

    try:
        dataset = json.loads(
            dataset_path.read_text(encoding="utf-8")
        )
    except Exception as exc:
        print(f"[ERROR] Failed to parse QA dataset: {exc}")
        return False

    if not isinstance(dataset, list) or not dataset:
        print(
            "[ERROR] QA dataset root must be a non-empty JSON array."
        )
        return False

    if len(dataset) != EXPECTED_TOTAL_QUERIES:
        print(
            f"[ERROR] Expected exactly {EXPECTED_TOTAL_QUERIES} "
            f"queries, found {len(dataset)}."
        )
        return False

    manifest_by_filename = _load_manifest(manifest_path)

    if manifest_by_filename is None:
        return False

    pdf_pages_cache = {}

    def get_pdf_pages(filename: str) -> list[str]:
        if filename not in pdf_pages_cache:
            pdf_pages_cache[filename] = extract_pdf_pages_text(
                fixtures_dir / filename
            )

        return pdf_pages_cache[filename]

    errors = []
    seen_ids = set()
    type_counts = Counter()

    print(f"\nVerifying {len(dataset)} QA dataset entries...\n")
    print(
        f"{'#':<3} | {'ID':<8} | {'Type':<16} | "
        f"{'Audience':<12} | {'Category':<14} | {'Status'}"
    )
    print("-" * 80)

    for index, item in enumerate(dataset, 1):

        item_errors = []

        if not isinstance(item, dict):
            errors.append(
                f"[Item {index}] Entry must be a JSON object."
            )
            print(
                f"{index:<3} | {'<invalid>':<8} | {'<invalid>':<16} | "
                f"{'-':<12} | {'-':<14} | FAIL"
            )
            continue

        item_id = item.get("id")
        query_type = item.get("query_type")
        expected_behavior = item.get("expected_behavior")

        for field in REQUIRED_FIELDS:
            value = item.get(field)

            if not isinstance(value, str) or not value.strip():
                item_errors.append(
                    f"Missing or empty required field '{field}'"
                )

        if isinstance(item_id, str) and item_id.strip():

            if item_id in seen_ids:
                item_errors.append(
                    f"Duplicate ID '{item_id}'"
                )

            seen_ids.add(item_id)

        else:
            item_id = f"<Item {index}>"

        if not isinstance(query_type, str) or query_type not in ALLOWED_QUERY_TYPES:
            item_errors.append(
                f"Invalid query_type '{query_type}'. "
                f"Allowed values: {sorted(ALLOWED_QUERY_TYPES)}"
            )
        else:
            type_counts[query_type] += 1

            required_behavior = EXPECTED_BEHAVIOR_BY_TYPE[query_type]

            if expected_behavior != required_behavior:
                item_errors.append(
                    f"Invalid expected_behavior '{expected_behavior}' "
                    f"for '{query_type}'. Expected '{required_behavior}'."
                )

        audience_filter = item.get("audience_filter")

        if (
            audience_filter is not None
            and (
                not isinstance(audience_filter, str)
                or audience_filter not in ALLOWED_AUDIENCES
            )
        ):
            item_errors.append(
                f"Invalid audience_filter '{audience_filter}'"
            )

        category_filter = item.get("category_filter")

        if (
            category_filter is not None
            and (
                not isinstance(category_filter, str)
                or category_filter not in ALLOWED_CATEGORIES
            )
        ):
            item_errors.append(
                f"Invalid category_filter '{category_filter}'"
            )

        expected_filenames = _validate_filename_list(
            item.get("expected_notice_filenames", []),
            "expected_notice_filenames",
            manifest_by_filename,
            fixtures_dir,
            item_errors,
        )

        expected_filename_set = set(expected_filenames)

        _validate_aliases(
            item.get("expected_notice_aliases", []),
            expected_filenames,
            "expected_notice_aliases",
            "expected_notice_filenames",
            item_errors,
        )

        superseded_filenames = []
        superseded_filename_set = set()

        if "superseded_notice_filenames" in item:

            superseded_filenames = _validate_filename_list(
                item.get("superseded_notice_filenames"),
                "superseded_notice_filenames",
                manifest_by_filename,
                fixtures_dir,
                item_errors,
            )

            superseded_filename_set = set(superseded_filenames)

            if "superseded_notice_aliases" in item:
                _validate_aliases(
                    item.get("superseded_notice_aliases"),
                    superseded_filenames,
                    "superseded_notice_aliases",
                    "superseded_notice_filenames",
                    item_errors,
                )

        elif "superseded_notice_aliases" in item:
            item_errors.append(
                "'superseded_notice_aliases' provided without "
                "'superseded_notice_filenames'"
            )

        sources = item.get("sources", [])

        if not isinstance(sources, list):
            item_errors.append("'sources' must be a list")
            sources = []

        if query_type == "keyword_search":

            if not expected_filenames:
                item_errors.append(
                    "keyword_search must specify at least one expected notice"
                )

        elif query_type in {"answerable_qa", "amended_qa"}:

            expected_answer = item.get("expected_answer")

            if not isinstance(expected_answer, str) or not expected_answer.strip():
                item_errors.append(
                    f"{query_type} must provide a non-empty expected_answer"
                )

            if not sources:
                item_errors.append(
                    f"{query_type} must provide at least one source citation"
                )

            if query_type == "amended_qa":

                if not superseded_filenames:
                    item_errors.append(
                        "amended_qa must list superseded_notice_filenames"
                    )

                for filename in superseded_filenames:
                    if filename in expected_filename_set:
                        item_errors.append(
                            f"Superseded notice '{filename}' cannot also "
                            "be an authoritative expected notice"
                        )

            has_authoritative_source = False
            has_superseded_source = False

            for source_index, source in enumerate(sources, 1):

                if not isinstance(source, dict):
                    item_errors.append(
                        f"source[{source_index}] must be an object"
                    )
                    continue

                filename = source.get("filename")
                page = source.get("page")
                excerpt = source.get("excerpt")
                role = source.get("role")
                alias = source.get("notice_alias")

                if query_type == "amended_qa" and role is None:
                    item_errors.append(
                        f"source[{source_index}] in amended_qa "
                        "must explicitly specify a role"
                    )
                    continue

                resolved_role = (
                    "authoritative" if role is None else role
                )

                if resolved_role not in ALLOWED_SOURCE_ROLES:
                    item_errors.append(
                        f"source[{source_index}] has invalid role "
                        f"'{resolved_role}'"
                    )
                    continue

                if resolved_role == "authoritative":
                    has_authoritative_source = True

                elif resolved_role == "superseded":
                    has_superseded_source = True

                    if query_type == "answerable_qa":
                        item_errors.append(
                            f"source[{source_index}] in answerable_qa "
                            "cannot have role='superseded'"
                        )

                if (
                    not isinstance(filename, str)
                    or filename not in manifest_by_filename
                ):
                    item_errors.append(
                        f"source[{source_index}] has unknown filename "
                        f"'{filename}'"
                    )
                    continue

                if not (fixtures_dir / filename).is_file():
                    item_errors.append(
                        f"source[{source_index}] PDF missing on disk: "
                        f"'{filename}'"
                    )
                    continue

                if alias is not None:

                    if (
                        not isinstance(alias, str)
                        or not alias.strip()
                        or not filename.startswith(f"{alias}_")
                    ):
                        item_errors.append(
                            f"source[{source_index}] notice_alias "
                            f"'{alias}' does not match '{filename}'"
                        )

                if resolved_role == "authoritative":

                    if filename not in expected_filename_set:
                        item_errors.append(
                            f"Authoritative source '{filename}' must appear "
                            "in expected_notice_filenames"
                        )

                    if (
                        query_type == "amended_qa"
                        and filename in superseded_filename_set
                    ):
                        item_errors.append(
                            f"'{filename}' cannot be both authoritative "
                            "and superseded"
                        )

                elif (
                    resolved_role == "superseded"
                    and query_type == "amended_qa"
                ):

                    if filename not in superseded_filename_set:
                        item_errors.append(
                            f"Superseded source '{filename}' must appear "
                            "in superseded_notice_filenames"
                        )

                    if filename in expected_filename_set:
                        item_errors.append(
                            f"Superseded source '{filename}' cannot appear "
                            "in expected_notice_filenames"
                        )

                page_count = manifest_by_filename[filename]["page_count"]

                if (
                    not isinstance(page, int)
                    or isinstance(page, bool)
                    or page < 1
                    or page > page_count
                ):
                    item_errors.append(
                        f"source[{source_index}] invalid page {page!r} "
                        f"for '{filename}'. Expected 1..{page_count}"
                    )
                    continue

                if not isinstance(excerpt, str) or not excerpt.strip():
                    item_errors.append(
                        f"source[{source_index}] has missing or empty excerpt"
                    )
                    continue

                pages_text = get_pdf_pages(filename)

                if page > len(pages_text):
                    item_errors.append(
                        f"PDF '{filename}' yielded only "
                        f"{len(pages_text)} page stream(s); "
                        f"cannot verify page {page}"
                    )

                elif excerpt not in pages_text[page - 1]:
                    item_errors.append(
                        f"Excerpt not found verbatim on page {page} "
                        f"of '{filename}': {excerpt!r}"
                    )

            if not has_authoritative_source:
                item_errors.append(
                    f"{query_type} must include at least one "
                    "authoritative source citation"
                )

            if (
                query_type == "amended_qa"
                and not has_superseded_source
            ):
                item_errors.append(
                    "amended_qa must include at least one "
                    "superseded source citation"
                )

        elif query_type == "unanswerable_qa":

            if expected_filenames:
                item_errors.append(
                    "unanswerable_qa must have empty expected_notice_filenames"
                )

            if sources:
                item_errors.append(
                    "unanswerable_qa must have empty sources"
                )

        _check_privacy_recursive(item, item_errors)

        status = (
            "OK"
            if not item_errors
            else f"FAIL ({len(item_errors)} issue(s))"
        )

        print(
            f"{index:<3} | {str(item_id):<8} | "
            f"{str(query_type):<16} | "
            f"{str(audience_filter or '-'):<12} | "
            f"{str(category_filter or '-'):<14} | {status}"
        )

        if item_errors:
            for error in item_errors:
                print(f"      -> [FAIL] {error}")

            errors.extend(
                f"[{item_id}] {error}"
                for error in item_errors
            )

    for query_type, expected_count in EXPECTED_QUERY_TYPE_COUNTS.items():

        actual_count = type_counts[query_type]

        if actual_count != expected_count:
            errors.append(
                f"Distribution mismatch for '{query_type}': "
                f"expected {expected_count}, found {actual_count}"
            )

    print("-" * 80)
    print("\nQA Benchmark Dataset Summary:")

    print(
        f"  - Total queries: "
        f"{len(dataset)} (expected {EXPECTED_TOTAL_QUERIES})"
    )

    for query_type, expected_count in EXPECTED_QUERY_TYPE_COUNTS.items():
        print(
            f"  - {query_type:<18}: "
            f"{type_counts[query_type]} (expected {expected_count})"
        )

    print(f"  - Unique IDs: {len(seen_ids)}")

    if errors:
        print("\n" + "!" * 80)
        print(
            f"[FAILED] Verification failed with {len(errors)} error(s):"
        )

        for error in errors:
            print(f"  - {error}")

        print("!" * 80)
        return False

    print(
        "\n[SUCCESS] QA dataset schema, distribution, behaviors, "
        "citations, aliases, and privacy rules verified!"
    )
    print("=" * 80)

    return True


if __name__ == "__main__":
    try:
        sys.exit(0 if verify_qa_dataset() else 1)
    except Exception as exc:
        print(f"\n[ERROR] Unexpected verification failure: {exc}")
        sys.exit(1)