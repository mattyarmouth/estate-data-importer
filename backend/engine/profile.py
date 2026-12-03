"""
Pass 1: read the whole file once and work out file-level facts before anything is changed:
format, columns, suggested mapping, date order per column, name order convention, swapped name columns.
"""
from __future__ import annotations

import re
from collections import Counter
from pathlib import Path
from typing import Any

from . import config
from .readers import detect_format, iter_rows
from .rules import dates, emails, names, phones, postcodes

TARGETS = [
    # id, label, multi
    ("legacy_id", "Reference number from old system", False),
    ("full_name", "Full name (all in one)", False),
    ("title", "Title (Mr, Mrs...)", False),
    ("first_name", "First name", False),
    ("last_name", "Surname", False),
    ("company", "Company / organisation name", False),
    ("phone", "Phone number", True),
    ("email", "Email address", True),
    ("address_line1", "Address line 1", False),
    ("address_line2", "Address line 2", False),
    ("address_line3", "Address line 3", False),
    ("town", "Town / city", False),
    ("county", "County", False),
    ("postcode", "Postcode", False),
    ("role", "Contact type (tenant, landlord...)", False),
    ("created_date", "Date created", False),
    ("notes", "Notes", True),
    ("ignore", "Don't import", True),
]
TARGET_IDS = {t[0] for t in TARGETS}
MULTI_TARGETS = {t[0] for t in TARGETS if t[2]}

HEADER_SYNONYMS = {
    "legacy_id": ["id", "contactid", "contact id", "contact_id", "ref", "reference", "contact ref", "contactref",
                  "client id", "clientid", "customer id", "account no", "account number", "code"],
    "full_name": ["name", "fullname", "full name", "full_name", "contact name", "contactname", "client name",
                  "customer name", "names", "addressee"],
    "title": ["title", "salutation title", "honorific"],
    "first_name": ["first name", "firstname", "first_name", "forename", "forenames", "given name", "christian name"],
    "last_name": ["last name", "lastname", "last_name", "surname", "family name"],
    "company": ["company", "company name", "organisation", "organization", "business", "business name"],
    "phone": ["phone", "tel", "telephone", "mobile", "mob", "tel1", "tel2", "tel3", "phone1", "phone2",
              "home phone", "work phone", "mobile phone", "landline", "contact number", "phone number"],
    "email": ["email", "e-mail", "email address", "email1", "email2", "e mail"],
    "address_line1": ["address", "address1", "address 1", "addr1", "address line 1", "line1", "street"],
    "address_line2": ["address2", "address 2", "addr2", "address line 2", "line2", "locality"],
    "address_line3": ["address3", "address 3", "addr3", "address line 3", "line3"],
    "town": ["town", "city", "town/city", "post town", "posttown"],
    "county": ["county", "region"],
    "postcode": ["postcode", "post code", "pcode", "postal code", "zip", "zipcode"],
    "role": ["contacttype", "contact type", "type", "role", "category", "contact category"],
    "created_date": ["created", "date created", "created date", "created on", "added", "date added", "createddate"],
    "notes": ["notes", "note", "comments", "comment", "memo", "remarks"],
}
_SYN = {re.sub(r"[^a-z0-9]", "", s): t for t, lst in HEADER_SYNONYMS.items() for s in lst}

SAMPLES_PER_COLUMN = 6
PREVIEW_ROWS = 15


def _guess_kind(values: list[str]) -> str | None:
    vals = [v for v in values if v.strip()][:200]
    if len(vals) < 3:
        return None
    n = len(vals)
    if sum(bool(postcodes.normalise_postcode(v)) for v in vals) / n > 0.8:
        return "postcode"
    if sum("@" in v and bool(emails.parse_email_cell(v)[0]) for v in vals) / n > 0.8:
        return "email"
    if sum(dates.date_order_evidence(v) is not None or bool(dates.ISO_RE.match(v.strip())) for v in vals) / n > 0.8:
        return "date"
    if sum(bool(phones.parse_phone_cell(v, True)[0]) for v in vals) / n > 0.7:
        return "phone"
    return None


def suggest_mapping(headers: list[str], column_values: dict[str, list[str]]) -> dict[str, str]:
    mapping, used = {}, set()
    for h in headers:
        t = _SYN.get(re.sub(r"[^a-z0-9]", "", h.casefold()))
        if t and (t in MULTI_TARGETS or t not in used):
            mapping[h] = t
            used.add(t)
    kind_to_target = {"postcode": "postcode", "email": "email", "phone": "phone", "date": "created_date"}
    for h in headers:
        if h in mapping:
            continue
        kind = _guess_kind(column_values.get(h, []))
        t = kind_to_target.get(kind) if kind else None
        if t and (t in MULTI_TARGETS or t not in used):
            mapping[h] = t
            used.add(t)
        else:
            mapping[h] = "ignore"
    return mapping


def match_recipe(headers: list[str], recipes: list[dict]) -> dict | None:
    hs = {h.casefold() for h in headers}
    for r in recipes:
        if {h.casefold() for h in r.get("match_headers", [])} == hs:
            return r
    return None


def profile_file(path: str | Path, progress=None, recipes: list[dict] | None = None) -> dict:
    """Full pass over the file. Returns a JSON-serialisable profile."""
    s = config.settings()["processing"]
    fmt = detect_format(path)
    stats: dict = {}
    headers, rows = iter_rows(path, fmt, max_field_chars=s["max_field_chars"],
                              max_record_lines=s["max_record_lines"], stats=stats)
    samples: dict[str, list[str]] = {h: [] for h in headers}
    sample_set: dict[str, set] = {h: set() for h in headers}
    first_values: dict[str, list[str]] = {h: [] for h in headers}
    non_empty: Counter[str] = Counter()
    date_ev: dict[str, Counter] = {h: Counter() for h in headers}
    date_examples: dict[str, dict] = {h: {} for h in headers}
    name_ev: dict[str, Counter] = {h: Counter() for h in headers}
    name_examples: dict[str, dict] = {h: {} for h in headers}
    word_kind: dict[str, Counter] = {h: Counter() for h in headers}
    preview: list[list[str]] = []
    extra_rows = 0
    count = 0
    for row in rows:
        count += 1
        if row.extra:
            extra_rows += 1
        if len(preview) < PREVIEW_ROWS:
            preview.append([row.values[h] for h in headers])
        for h in headers:
            v = row.values[h]
            if not v or not v.strip():
                continue
            non_empty[h] += 1
            if len(first_values[h]) < 200:
                first_values[h].append(v)
            if len(samples[h]) < SAMPLES_PER_COLUMN and v not in sample_set[h]:
                sample_set[h].add(v)
                samples[h].append(v[:80])
            ev = dates.date_order_evidence(v)
            if ev:
                date_ev[h][ev] += 1
                date_examples[h].setdefault(ev, v)
            if len(v) < 60 and not any(c.isdigit() for c in v):
                ne = names.name_order_evidence(v)
                if ne:
                    name_ev[h][ne] += 1
                    if len(name_examples[h].setdefault(ne, [])) < 3:
                        name_examples[h][ne].append(v)
                f_only, s_only = names.name_kind_counts(v)
                word_kind[h]["forename"] += f_only
                word_kind[h]["surname"] += s_only
        if progress and count % 20000 == 0:
            progress(count, None)
    if count == 0:
        from .readers import FileProblem
        raise FileProblem("This file has column headings but no data rows.")

    recipe = match_recipe(headers, (recipes or []) + config.file_recipes())
    suggested = suggest_mapping(headers, first_values)
    columns = [{
        "name": h, "samples": samples[h], "filled": non_empty[h], "kind": _guess_kind(first_values[h]),
        "date_evidence": dict(date_ev[h]), "date_examples": date_examples[h],
        "name_evidence": dict(name_ev[h]), "name_examples": name_examples[h],
        "word_kind": dict(word_kind[h]),
    } for h in headers]
    warnings = list(fmt.warnings)
    if stats.get("blank_rows"):
        n = stats["blank_rows"]
        warnings.append(f"{n:,} blank row was skipped." if n == 1 else f"{n:,} blank rows were skipped.")
    if stats.get("repeated_headers"):
        n = stats["repeated_headers"]
        times = "once more" if n == 1 else f"{n:,} more times"
        warnings.append(f"The column headings appear {times} inside the file "
                        "(files joined together?). Those lines were skipped.")
    if extra_rows:
        warnings.append(f"{extra_rows:,} rows have more values than there are columns. "
                        "The extra values will be kept in the notes.")
    excel_damage = sum(1 for h in headers for v in first_values[h] if phones.SCI_RE.match(v))
    if excel_damage:
        warnings.append("Some values look like '7.7E+09'. This usually means the file was opened and saved in Excel, "
                        "which damages phone numbers. Ask the customer for an export straight from their old system.")
    return {
        "format": fmt.to_dict(), "headers": headers, "row_count": count, "columns": columns, "preview": preview,
        "warnings": warnings, "stats": stats,
        "suggested_mapping": recipe["mapping"] if recipe else suggested,
        "recipe": {"name": recipe["recipe"], "source": recipe["source"], "version": recipe.get("version", 1)}
        if recipe else None,
    }


def validate_mapping(mapping: dict[str, str], headers: list[str]) -> list[str]:
    """Plain-English problems with a mapping (empty list = OK)."""
    problems = []
    unknown = [h for h in mapping if h not in headers]
    if unknown:
        problems.append(f"These columns aren't in the file: {', '.join(unknown)}.")
    bad = [t for t in mapping.values() if t not in TARGET_IDS]
    if bad:
        problems.append("Some columns are matched to an unknown field.")
    used = Counter(t for t in mapping.values() if t not in MULTI_TARGETS)
    dup = [t for t, n in used.items() if n > 1]
    labels = {t[0]: t[1] for t in TARGETS}
    problems.extend(f"More than one column is matched to '{labels[t]}'. Choose one." for t in dup)
    targets = set(mapping.values())
    if "full_name" in targets and ({"first_name", "last_name"} & targets):
        problems.append("Choose either 'Full name' or separate first name / surname columns, not both.")
    if not ({"full_name", "last_name", "first_name", "company"} & targets):
        problems.append("Match at least one name column (full name, surname or company).")
    return problems


def file_questions(profile: dict, mapping: dict[str, str]) -> dict:
    """Work out file-level decisions. Returns {'auto': [...], 'questions': [...], 'defaults': {...}}.
    Anything provable is decided automatically and explained; anything else becomes a question."""
    cfg = config.settings()["names"]
    cols = {c["name"]: c for c in profile["columns"]}
    auto: list[str] = []
    questions: list[dict[str, Any]] = []
    date_order: dict[str, str] = {}
    defaults: dict[str, Any] = {"date_order": date_order, "name_order": "first_first", "swap_name_columns": False}

    for col, target in mapping.items():
        if target != "created_date":
            continue
        ev = cols[col]["date_evidence"]
        ex = cols[col]["date_examples"]
        dmy, mdy, amb = ev.get("dmy", 0), ev.get("mdy", 0), ev.get("ambiguous", 0)
        qid = f"date_order:{col}"
        if dmy and not mdy:
            date_order[col] = "dmy"
            auto.append(f"Dates in '{col}' are written day first – we can tell because '{ex.get('dmy')}' appears.")
        elif mdy and not dmy:
            date_order[col] = "mdy"
            auto.append(f"Dates in '{col}' are written month first (American style) – we can tell because "
                        f"'{ex.get('mdy')}' appears.")
        elif dmy and mdy:
            date_order[col] = "dmy"
            questions.append({
                "id": qid, "text": f"Dates in '{col}' are mixed. Some are day first (e.g. '{ex.get('dmy')}') and "
                                  f"some are month first (e.g. '{ex.get('mdy')}'). Which is right for most of them?",
                "options": [{"id": "dmy", "label": "Day first (31/01/2024)"},
                            {"id": "mdy", "label": "Month first (01/31/2024)"}],
                "default": "dmy",
                "note": "Dates that don't fit your answer will be left blank and kept in the notes."})
        elif amb:
            date_order[col] = "dmy"
            questions.append({
                "id": qid, "text": f"We can't tell how dates in '{col}' are written – for example "
                                  f"'{ex.get('ambiguous')}' could be either. Are they day first?",
                "options": [{"id": "dmy", "label": "Yes, day first (UK style)"},
                            {"id": "mdy", "label": "No, month first (American style)"}],
                "default": "dmy", "note": None})

    name_cols = [c for c, t in mapping.items() if t == "full_name"]
    if name_cols:
        c = cols[name_cols[0]]
        ff, lf = c["name_evidence"].get("ff", 0), c["name_evidence"].get("lf", 0)
        total = ff + lf
        ex = c["name_examples"]
        if total == 0:
            auto.append("We'll read names as first name then surname (the usual UK order).")
        elif lf / total <= 1 - cfg["convention_threshold"]:
            auto.append(f"Names are written first name then surname, e.g. '{(ex.get('ff') or [''])[0]}'. "
                        "Any that look reversed will be shown to you for checking.")
        elif lf / total >= cfg["convention_threshold"] and lf >= cfg["min_evidence_for_swap"]:
            defaults["name_order"] = "last_first"
            auto.append(f"Names in this file are written surname first, e.g. '{(ex.get('lf') or [''])[0]}'. "
                        "We'll read them that way.")
        else:
            questions.append({
                "id": "name_order",
                "text": "Names in this file are written in different orders. For example "
                        f"'{(ex.get('ff') or [''])[0]}' looks first-name-first but "
                        f"'{(ex.get('lf') or [''])[0]}' looks surname-first. How are most names written?",
                "options": [{"id": "first_first", "label": "First name, then surname"},
                            {"id": "last_first", "label": "Surname, then first name"}],
                "default": "first_first",
                "note": "Names that look the other way round will still be shown to you for checking."})

    first_cols = [c for c, t in mapping.items() if t == "first_name"]
    if first_cols:
        wk = cols[first_cols[0]]["word_kind"]
        f_n, s_n = wk.get("forename", 0), wk.get("surname", 0)
        total = f_n + s_n
        if total and s_n / total >= cfg["convention_threshold"] and s_n >= cfg["min_evidence_for_swap"]:
            defaults["swap_name_columns"] = True
            auto.append(f"The '{first_cols[0]}' column mostly contains surnames, so the first name and surname "
                        "columns look swapped. We'll swap them back.")
        elif total and s_n / total > 1 - cfg["convention_threshold"] and s_n >= cfg["min_evidence_for_swap"]:
            questions.append({
                "id": "swap_name_columns",
                "text": f"The '{first_cols[0]}' column has a mix of first names and surnames. "
                        "Are the first name and surname columns the right way round?",
                "options": [{"id": "no", "label": "Yes, they're the right way round"},
                            {"id": "yes", "label": "No, swap them"}],
                "default": "no", "note": None})
    return {"auto": auto, "questions": questions, "defaults": defaults}


def apply_answers(defaults: dict, answers: dict) -> dict:
    d = {"date_order": dict(defaults["date_order"]), "name_order": defaults["name_order"],
         "swap_name_columns": defaults["swap_name_columns"]}
    for qid, ans in answers.items():
        if qid.startswith("date_order:"):
            d["date_order"][qid.split(":", 1)[1]] = ans
        elif qid == "name_order":
            d["name_order"] = ans
        elif qid == "swap_name_columns":
            d["swap_name_columns"] = ans == "yes"
    return d
