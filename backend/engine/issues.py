"""Issue codes, severities, decision options and the fingerprint used to remember decisions."""
from __future__ import annotations

import hashlib
from typing import Any

# severity:
#   blocker  - record waits for a human decision; not imported until decided
#   warning  - record is imported; a value may have been left out (kept in Notes) - shown for information
BLOCKER = "blocker"
WARNING = "warning"

# code -> (severity, options [(id, is_default)])
ISSUE_TYPES: dict[str, tuple[str, list[str], str | None]] = {
    # name problems
    "NAME_MISSING": (BLOCKER, ["edit", "exclude"], None),
    "NAME_JUNK": (BLOCKER, ["exclude", "edit"], None),
    "NAME_TITLES_ONLY": (BLOCKER, ["edit", "exclude"], None),
    "NAME_ORDER_UNCLEAR": (BLOCKER, ["surname_first", "first_name_first", "edit", "exclude"], None),
    "NAME_EXECUTORS": (BLOCKER, ["import_as_organisation", "edit", "exclude"], None),
    "NAME_POSSIBLE_ORGANISATION": (BLOCKER, ["import_as_organisation", "import_as_person", "edit", "exclude"], None),
    "NAME_SINGLE_WORD": (BLOCKER, ["use_as_surname", "use_as_first_name", "edit", "exclude"], None),
    "NAME_TOO_MANY_PEOPLE": (BLOCKER, ["edit", "exclude"], None),
    "NAME_UNPARSED": (BLOCKER, ["edit", "exclude"], None),
    # sensitive data
    "NOTES_CARD_NUMBER": (BLOCKER, ["redact", "remove_notes", "exclude"], None),
    # template pre-flight
    "VALUE_TOO_LONG": (BLOCKER, ["shorten_move_rest_to_notes", "exclude"], None),
    # warnings (imported) - "ok" accepts what we did; "edit_value" types the right value in
    "NAME_INITIAL_UNASSIGNED": (WARNING, ["ok", "edit"], "ok"),
    "PHONE_DAMAGED": (WARNING, ["ok", "edit_value"], "ok"),
    "PHONE_UNRECOGNISED": (WARNING, ["ok", "edit_value"], "ok"),
    "EMAIL_INVALID": (WARNING, ["ok", "edit_value"], "ok"),
    "EMAIL_POSSIBLE_TYPO": (WARNING, ["use_suggestion", "keep_as_written", "edit_value"], "keep_as_written"),
    "POSTCODE_INVALID": (WARNING, ["ok", "edit_value"], "ok"),
    "DATE_PLACEHOLDER": (WARNING, ["ok", "edit_value"], "ok"),
    "DATE_UNREADABLE": (WARNING, ["ok", "edit_value"], "ok"),
    "DATE_TWO_DIGIT_YEAR": (WARNING, ["use_suggestion", "ok", "edit_value"], "ok"),
    "DATE_CONFLICTS_WITH_FILE_FORMAT": (WARNING, ["use_other_order", "ok", "edit_value"], "ok"),
    "ROLE_UNKNOWN": (WARNING, ["edit_value", "ok"], "ok"),
    "DUPLICATE_POSSIBLE": (WARNING, ["keep_both", "exclude"], "keep_both"),
    "LEGACY_ID_DUPLICATE": (WARNING, ["ok", "exclude"], "ok"),
    "ROW_EXTRA_VALUES": (WARNING, ["ok"], "ok"),
    # engine failure for a single row (never crashes the job)
    "ENGINE_ERROR": (BLOCKER, ["exclude"], "exclude"),
}


def severity(code: str) -> str:
    return ISSUE_TYPES[code][0]


def options(code: str) -> list[str]:
    return ISSUE_TYPES[code][1]


def default_option(code: str) -> str | None:
    return ISSUE_TYPES[code][2]


def fingerprint(code: str, raw: str | None) -> str:
    norm = " ".join((raw or "").split()).casefold()
    return hashlib.sha1(f"{code}|{norm}".encode()).hexdigest()[:16]


# Problems whose right answer depends on WHICH contact it is, not just on the value. Five contacts all named
# "TBC" are five different people, so each gets its own decision (a typed name, leave out...), never one
# decision shared by every contact with the same value.
PER_CONTACT = frozenset({"NAME_JUNK", "NAME_MISSING", "NAME_TITLES_ONLY", "NAME_INITIAL_UNASSIGNED",
                         "DUPLICATE_POSSIBLE"})


def personalise(issue: dict, legacy_id: str | None, row: int) -> dict:
    """Give a per-contact problem its own fingerprint (old reference + row), so its decision applies to this
    contact only. Other problems keep the value-based fingerprint, so one decision covers every repeat."""
    if issue["code"] in PER_CONTACT:
        issue["fp"] = fingerprint(issue["code"], f"{issue['raw']}\x1f{legacy_id or ''}#{row}")
    return issue


def make_issue(code: str, field: str, raw: str | None, **data) -> dict:
    issue: dict[str, Any] = {"code": code, "field": field, "severity": severity(code), "raw": raw or "",
             "fp": fingerprint(code, raw)}
    if data:
        issue["data"] = data
    return issue
