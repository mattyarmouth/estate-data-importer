"""
Contacts plugin: turns one mapped source row into one canonical contact record, applies human decisions,
and renders records into the import template.
"""
from __future__ import annotations

import re

from .. import config
from ..issues import BLOCKER, default_option, make_issue, options
from ..rules import dates, emails, names, phones, postcodes, text

RULE_ID_GENERATED = "ID.GENERATED@1"
RULE_ROLE = "ROLE.MAPPED@1"
RULE_EXTRA_VALUES = "TEXT.EXTRA_VALUES_TO_NOTES@1"
RULE_DECISION = "DECISION.APPLIED@1"
RULE_PHONE_EXTRA = "PHONE.EXTRA_TO_NOTES@1"
RULE_EMAIL_EXTRA = "EMAIL.EXTRA_TO_NOTES@1"

ROLE_SYNONYMS = {
    "tenant": "tenant", "tenants": "tenant", "renter": "tenant", "occupant": "tenant",
    "landlord": "landlord", "landlords": "landlord", "owner": "landlord", "lessor": "landlord",
    "applicant": "applicant", "applicants": "applicant", "buyer": "buyer", "purchaser": "buyer",
    "vendor": "vendor", "vendors": "vendor", "seller": "vendor",
    "guarantor": "guarantor", "contractor": "contractor", "supplier": "contractor", "trades": "contractor",
}


def _changes(record, rule_ids, field, before=None, after=None):
    for r in rule_ids:
        record["changes"].append({"rule": r, "field": field, "from": before, "to": after})


def _note(record, line):
    record["_notes_extra"].append(line)


class ContactBuilder:
    def __init__(self, mapping: dict[str, str], file_decisions: dict, settings: dict | None = None):
        self.mapping = mapping
        self.s = settings or config.settings()
        self.fd = file_decisions or {}
        self.by_target: dict[str, list[str]] = {}
        for col, t in mapping.items():
            self.by_target.setdefault(t, []).append(col)
        self.allow_test = bool(self.s["phones"]["allow_test_ranges"])
        self.placeholders = tuple(self.s["dates"]["placeholders"])
        self.name_order = self.fd.get("name_order", "first_first")
        self.swap = bool(self.fd.get("swap_name_columns"))
        self.date_order = self.fd.get("date_order", {})

    def _get(self, row_values, target) -> str:
        cols = self.by_target.get(target, [])
        return (row_values.get(cols[0]) or "").strip() if cols else ""

    def _get_all(self, row_values, target) -> list[tuple[str, str]]:
        return [(c, (row_values.get(c) or "").strip()) for c in self.by_target.get(target, [])]

    def build(self, row) -> dict:
        v = row.values
        rec = {
            "row": row.index, "line": row.line, "legacy_id": None, "contact_type": None, "people": [],
            "organisation_name": None, "addressee": None, "salutation": None, "phones": [], "emails": [],
            "address": {"line1": None, "line2": None, "line3": None, "town": None, "county": None, "postcode": None},
            "role": None, "created_date": None, "notes": None,
            "raw": {c: v.get(c, "") for c in self.mapping if self.mapping[c] != "ignore" and v.get(c)},
            "changes": [], "issues": [], "_notes_extra": [],
        }
        # encoding repair on every mapped value
        fixed = {}
        for c in self.mapping:
            val = v.get(c) or ""
            new, changed = text.fix_encoding(val)
            if changed:
                _changes(rec, [text.RULE_ENCODING], c, val, new)
            fixed[c] = new
        v = fixed

        # ---- reference ----
        lid = self._get(v, "legacy_id")
        if lid:
            rec["legacy_id"] = lid
        else:
            rec["legacy_id"] = f"ROW-{row.index:07d}"
            _changes(rec, [RULE_ID_GENERATED], "legacy_id", None, rec["legacy_id"])

        # ---- name ----
        company = self._get(v, "company")
        if "full_name" in self.by_target:
            raw_name = self._get(v, "full_name")
            if not raw_name and company:
                raw_name = company
            nr = names.parse_full_name(raw_name, self.name_order)
            name_field, name_raw = "full_name", raw_name
        elif {"first_name", "last_name", "title"} & self.by_target.keys():
            t, f, l = self._get(v, "title"), self._get(v, "first_name"), self._get(v, "last_name")
            if not (f or l) and company:
                nr = names.parse_full_name(company, "first_first")
                name_raw = company
            else:
                nr = names.parse_name_columns(t, f, l, self.swap, self.name_order)
                name_raw = " ".join(x for x in [t, f, l] if x)
            name_field = "name"
        else:
            nr = names.parse_full_name(company, "first_first")
            name_field, name_raw = "company", company
        self._apply_name(rec, nr, name_field, name_raw)
        if company and rec["contact_type"] in ("person", "household") and not rec["organisation_name"]:
            rec["organisation_name"] = company

        # ---- phones ----
        phone_cells = self._get_all(v, "phone")
        seen = set()
        for col, cell in phone_cells:
            nums, chg, probs = phones.parse_phone_cell(cell, self.allow_test)
            if chg:
                _changes(rec, chg, col, cell, ", ".join(n[1] for n in nums))
            for e164, national, ptype in nums:
                if e164 not in seen:
                    seen.add(e164)
                    rec["phones"].append({"e164": e164, "national": national, "type": ptype})
            for code, part in probs:
                rec["issues"].append(make_issue(code, col, part))
                label = "Damaged phone number" if code == "PHONE_DAMAGED" else "Unrecognised phone number"
                _note(rec, f"{label} from old system: {part}")

        # ---- emails ----
        for col, cell in self._get_all(v, "email"):
            valid, chg, bad, typos = emails.parse_email_cell(cell)
            if chg:
                _changes(rec, chg, col, cell, ", ".join(valid))
            for e in valid:
                if e not in rec["emails"]:
                    rec["emails"].append(e)
            for b in bad:
                rec["issues"].append(make_issue("EMAIL_INVALID", col, b))
                _note(rec, f"Unrecognised email from old system: {b}")
            for email, suggestion in typos:
                rec["issues"].append(make_issue("EMAIL_POSSIBLE_TYPO", col, email, suggestion=suggestion))

        # ---- address ----
        addr = rec["address"]
        for key, target in [("line1", "address_line1"), ("line2", "address_line2"), ("line3", "address_line3"),
                            ("town", "town"), ("county", "county")]:
            val = " ".join(self._get(v, target).split())
            addr[key] = val or None
        pc_raw = self._get(v, "postcode")
        pc = postcodes.normalise_postcode(pc_raw) if pc_raw else None
        if pc:
            addr["postcode"] = pc
            if pc != pc_raw:
                _changes(rec, [postcodes.RULE_FORMAT], "postcode", pc_raw, pc)
        else:
            # look for a postcode typed into another address field
            for key in ("town", "line3", "county", "line2", "line1"):
                val = addr[key]
                if not val:
                    continue
                found, rest = postcodes.extract_postcode(val)
                if found:
                    addr["postcode"] = found
                    addr[key] = rest or None
                    _changes(rec, [postcodes.RULE_MOVED], key, val, found)
                    break
            if pc_raw and not addr["postcode"]:
                rec["issues"].append(make_issue("POSTCODE_INVALID", "postcode", pc_raw))
                _note(rec, f"Unrecognised postcode from old system: {pc_raw}")
            elif pc_raw and addr["postcode"]:
                rec["issues"].append(make_issue("POSTCODE_INVALID", "postcode", pc_raw))
                _note(rec, f"Unrecognised postcode from old system: {pc_raw}")

        # ---- role ----
        role_raw = self._get(v, "role")
        if role_raw:
            role = ROLE_SYNONYMS.get(role_raw.casefold().strip())
            if role:
                rec["role"] = role
                if role != role_raw.casefold().strip():
                    _changes(rec, [RULE_ROLE], "role", role_raw, role)
            else:
                rec["issues"].append(make_issue("ROLE_UNKNOWN", "role", role_raw))
                _note(rec, f"Contact type from old system: {role_raw}")

        # ---- created date ----
        cols = self.by_target.get("created_date", [])
        if cols:
            draw = self._get(v, "created_date")
            order = self.date_order.get(cols[0], "dmy")
            iso, chg, prob = dates.parse_date(draw, order, self.placeholders)
            if iso:
                rec["created_date"] = iso
                if dates.RULE_EXCEL in chg:
                    _changes(rec, chg, "created_date", draw, iso)
            elif prob:
                rec["issues"].append(make_issue(prob, "created_date", draw))
                if prob != "DATE_PLACEHOLDER":
                    _note(rec, f"Date created from old system: {draw}")

        # ---- notes ----
        note_parts = [val for _, val in self._get_all(v, "notes") if val]
        notes_text = "\n".join(note_parts) if note_parts else None
        if notes_text and text.find_card_numbers(notes_text):
            rec["issues"].append(make_issue("NOTES_CARD_NUMBER", "notes", notes_text[:200]))
        rec["notes"] = notes_text

        if row.extra:
            rec["issues"].append(make_issue("ROW_EXTRA_VALUES", "row", " | ".join(row.extra)))
            _note(rec, "Extra values on this row: " + " | ".join(row.extra))
            _changes(rec, [RULE_EXTRA_VALUES], "row", None, None)

        finalise(rec)
        return rec

    def _apply_name(self, rec, nr, field, raw):
        apply_name_result(rec, nr, field, raw)


def apply_name_result(rec: dict, nr: dict, field: str, raw: str):
    rec["contact_type"] = nr["contact_type"]
    rec["people"] = [dict(p) for p in nr["people"]]
    rec["organisation_name"] = nr["organisation_name"]
    rec["addressee"] = nr["addressee"]
    rec["salutation"] = nr["salutation"]
    rec["name_raw"] = raw
    if nr["changes"]:
        _changes(rec, nr["changes"], field, raw, nr["addressee"])
    for code, data in nr["issues"]:
        rec["issues"].append(make_issue(code, field, raw, **data))


def finalise(rec: dict):
    """Merge extra notes into the notes field and set the record status."""
    extra = rec.pop("_notes_extra", [])
    if extra:
        rec["notes"] = "\n".join(([rec["notes"]] if rec["notes"] else []) + extra)
    rec["status"] = "review" if any(i["severity"] == BLOCKER for i in rec["issues"]) else "clean"


# ---------------- decisions ----------------

def effective_decision(issue: dict, decisions: dict) -> dict | None:
    d = decisions.get((issue["code"], issue["fp"]))
    if d:
        return d
    opt = default_option(issue["code"])
    return {"action": opt, "value": None, "default": True} if opt else None


def apply_decisions(rec: dict, decisions: dict, allow_test_phones: bool = False) -> tuple[dict, str | None]:
    """Apply human decisions to a canonical record. Returns (record, exclusion_reason_code | None).
    exclusion reason: 'excluded:<code>' | 'waiting:<code>' | None."""
    if not rec["issues"]:
        return rec, None  # fast path: most records have nothing to decide
    # copy only what this function changes (much faster than a deep copy)
    rec = {**rec, "changes": list(rec["changes"]), "people": [dict(p) for p in rec["people"]],
           "emails": list(rec["emails"])}
    rec.setdefault("_notes_extra", [])
    remaining = []
    for issue in rec["issues"]:
        d = effective_decision(issue, decisions)
        code = issue["code"]
        if not d:
            remaining.append(issue)
            continue
        action = d["action"]
        if action not in options(code):
            remaining.append(issue)
            continue
        if action == "exclude":
            return rec, f"excluded:{code}"
        resolved = True
        if code == "NAME_ORDER_UNCLEAR" and action in ("surname_first", "first_name_first"):
            nr = names.resolve_order(issue.get("data", {}).get("tokens") or issue["raw"].split(), action)
            _replace_name(rec, nr, issue)
        elif code == "NAME_SINGLE_WORD" and action in ("use_as_surname", "use_as_first_name"):
            _replace_name(rec, names.resolve_single_word(issue["raw"], action), issue)
        elif code in ("NAME_EXECUTORS", "NAME_POSSIBLE_ORGANISATION") and action == "import_as_organisation":
            raw = " ".join(issue["raw"].split())
            rec.update({"contact_type": "executors" if code == "NAME_EXECUTORS" else "organisation",
                        "people": [], "organisation_name": raw, "addressee": raw, "salutation": None})
        elif code == "NAME_POSSIBLE_ORGANISATION" and action == "import_as_person":
            nr = names.resolve_as_person(issue["raw"])
            if nr["issues"]:
                resolved = False
            else:
                _replace_name(rec, nr, issue)
        elif action == "edit":
            nr = names.parse_full_name(d.get("value") or "", "first_first")
            if nr["issues"] and any(c not in ("NAME_INITIAL_UNASSIGNED",) for c, _ in nr["issues"]):
                resolved = False
            else:
                _replace_name(rec, nr, issue)
        elif code == "NOTES_CARD_NUMBER":
            if action == "redact":
                rec["notes"] = text.redact_cards(rec["notes"] or "")
            elif action == "remove_notes":
                rec["notes"] = None
        elif code == "EMAIL_POSSIBLE_TYPO" and action == "use_suggestion":
            sug = issue.get("data", {}).get("suggestion")
            rec["emails"] = [sug if e == issue["raw"] else e for e in rec["emails"]]
        elif action == "edit_value":
            resolved = apply_field_value(rec, issue, d.get("value"), allow_test_phones)
        elif code == "DATE_CONFLICTS_WITH_FILE_FORMAT" and action == "use_other_order":
            from ..recommend import other_order_date
            resolved = _set_date(rec, issue, other_order_date(issue["raw"]))
        elif code == "DATE_TWO_DIGIT_YEAR" and action == "use_suggestion":
            from ..recommend import two_digit_year_suggestion
            resolved = _set_date(rec, issue, two_digit_year_suggestion(issue["raw"]))
        elif code == "VALUE_TOO_LONG":
            pass  # handled at render time
        if resolved:
            if not d.get("default"):
                rec["changes"].append({"rule": RULE_DECISION, "field": issue["field"], "from": issue["raw"],
                                       "to": action})
            if issue["severity"] != BLOCKER or code == "VALUE_TOO_LONG":
                remaining.append({**issue, "resolved": action})
        else:
            remaining.append(issue)
    rec["issues"] = remaining
    finalise(rec)
    waiting = [i for i in rec["issues"] if i["severity"] == BLOCKER and not i.get("resolved")]
    if waiting:
        return rec, f"waiting:{waiting[0]['code']}"
    return rec, None


NOTE_PREFIX = {
    "PHONE_DAMAGED": "Damaged phone number from old system: ",
    "PHONE_UNRECOGNISED": "Unrecognised phone number from old system: ",
    "EMAIL_INVALID": "Unrecognised email from old system: ",
    "POSTCODE_INVALID": "Unrecognised postcode from old system: ",
    "DATE_UNREADABLE": "Date created from old system: ",
    "DATE_TWO_DIGIT_YEAR": "Date created from old system: ",
    "DATE_CONFLICTS_WITH_FILE_FORMAT": "Date created from old system: ",
    "ROLE_UNKNOWN": "Contact type from old system: ",
}
ROLES = {"tenant", "landlord", "applicant", "vendor", "buyer", "guarantor", "contractor"}


def _drop_note(rec, issue):
    """Once a value has been fixed, the 'kept in notes' line for it is no longer needed."""
    prefix = NOTE_PREFIX.get(issue["code"])
    if not prefix or not rec.get("notes"):
        return
    line = prefix + issue["raw"]
    kept = [l for l in rec["notes"].split("\n") if l != line]
    rec["notes"] = "\n".join(kept) or None


def _set_date(rec, issue, iso):
    if not iso:
        return False
    rec["created_date"] = iso
    _drop_note(rec, issue)
    return True


def check_field_value(code: str, value: str, allow_test_phones: bool = False) -> tuple[bool, str | None, str]:
    """Validate a value typed in by a reviewer. Returns (ok, normalised value, plain-English message)."""
    value = (value or "").strip()
    if code in ("EMAIL_INVALID", "EMAIL_POSSIBLE_TYPO"):
        valid, _, bad, _ = emails.parse_email_cell(value)
        if len(valid) == 1 and not bad:
            return True, valid[0], ""
        return False, None, "That isn't a valid email address."
    if code in ("PHONE_DAMAGED", "PHONE_UNRECOGNISED"):
        nums, _, probs = phones.parse_phone_cell(value, allow_test_phones)
        if len(nums) == 1 and not probs:
            return True, nums[0][1], ""
        return False, None, "That isn't a valid UK phone number."
    if code == "POSTCODE_INVALID":
        pc = postcodes.normalise_postcode(value)
        return (True, pc, "") if pc else (False, None, "That isn't a valid UK postcode.")
    if code.startswith("DATE_"):
        iso, _, prob = dates.parse_date(value, "dmy", ())
        if iso and not prob:
            return True, iso, ""
        return False, None, "That isn't a valid date. Use the date picker or write it like 25/12/2021."
    if code == "ROLE_UNKNOWN":
        v = ROLE_SYNONYMS.get(value.casefold(), value.casefold())
        return (True, v, "") if v in ROLES else (False, None, "Choose one of the contact types.")
    return False, None, "This value can't be typed in."


def apply_field_value(rec, issue, value, allow_test_phones=False) -> bool:
    code = issue["code"]
    ok, norm, _ = check_field_value(code, value or "", allow_test_phones)
    if not ok:
        return False
    if code in ("EMAIL_INVALID", "EMAIL_POSSIBLE_TYPO"):
        if code == "EMAIL_POSSIBLE_TYPO" and issue["raw"] in rec["emails"]:
            rec["emails"] = [norm if e == issue["raw"] else e for e in rec["emails"]]
        elif norm not in rec["emails"]:
            rec["emails"] = rec["emails"] + [norm]
    elif code in ("PHONE_DAMAGED", "PHONE_UNRECOGNISED"):
        nums, _, _ = phones.parse_phone_cell(value, allow_test_phones)
        e164, national, ptype = nums[0]
        if all(p["e164"] != e164 for p in rec["phones"]):
            rec["phones"] = rec["phones"] + [{"e164": e164, "national": national, "type": ptype}]
    elif code == "POSTCODE_INVALID":
        rec["address"] = {**rec["address"], "postcode": norm}
    elif code.startswith("DATE_"):
        rec["created_date"] = norm
    elif code == "ROLE_UNKNOWN":
        rec["role"] = norm
    _drop_note(rec, issue)
    return True


def _replace_name(rec, nr, issue):
    rec["contact_type"] = nr["contact_type"]
    rec["people"] = [dict(p) for p in nr["people"]]
    rec["organisation_name"] = nr["organisation_name"] or (rec["organisation_name"] if nr["contact_type"] != "organisation" else None)
    rec["addressee"] = nr["addressee"]
    rec["salutation"] = nr["salutation"]


# ---------------- rendering into the import template ----------------

_PATH_RE = re.compile(r"^(\w+)\[(\d+)\]\.(\w+)$|^(\w+)\[(\d+)\]$|^(\w+)\.(\w+)$|^phone:(\w+)$|^(\w+)$")


def _getter(path: str):
    """Compile a template 'from' path into a fast getter(rec, ctx)."""
    m = _PATH_RE.match(path)
    if not m:
        raise ValueError(f"Bad template path: {path}")
    if m.group(1):
        key, i, sub = m.group(1), int(m.group(2)), m.group(3)
        return lambda rec, ctx: (rec.get(key) or [])[i].get(sub) if i < len(rec.get(key) or []) else None
    if m.group(4):
        key, i = m.group(4), int(m.group(5))
        return lambda rec, ctx: (rec.get(key) or [])[i] if i < len(rec.get(key) or []) else None
    if m.group(6):
        key, sub = m.group(6), m.group(7)
        return lambda rec, ctx: (rec.get(key) or {}).get(sub)
    if m.group(8):
        slot = m.group(8)
        return lambda rec, ctx: ctx["phone_slots"].get(slot)
    key = m.group(9)
    if key == "batch_id":
        return lambda rec, ctx: ctx["batch_id"]
    return lambda rec, ctx: rec.get(key)


_COMPILED: dict[int, list] = {}


def _compiled(tpl: dict) -> dict:
    k = id(tpl)
    if k not in _COMPILED:
        _COMPILED[k] = {
            "cols": [(c, _getter(c["from"]), c.get("required"), c.get("allowed"), c.get("max_length"),
                      c.get("format") == "date", c["from"] == "notes") for c in tpl["columns"]],
            "slots": [c["from"].split(":", 1)[1] for c in tpl["columns"] if c["from"].startswith("phone:")],
            "email_slots": sum(1 for c in tpl["columns"] if c["from"].startswith("emails[")),
            "date_format": tpl.get("date_format", "%d/%m/%Y"),
            "national": tpl.get("phone_format", "national") == "national",
            "require_any": tpl.get("require_any", []),
        }
    return _COMPILED[k]


def render(rec: dict, tpl: dict, batch_id: str) -> tuple[dict, list[dict], list[str]]:
    """Render a canonical record into the template's columns.
    Returns (row, problems, changes) - problems are pre-flight failures:
      {'kind': 'too_long'|'required'|'allowed', 'column':..., 'value':...}"""
    ct = _compiled(tpl)
    slots_wanted = ct["slots"]
    slots: dict[str, str] = {}
    leftovers = []
    for p in rec["phones"]:
        value = p["national"] if ct["national"] else p["e164"]
        t = p["type"]
        if t in slots_wanted and t not in slots:
            slots[t] = value
        elif "other" in slots_wanted and "other" not in slots:
            slots["other"] = value
        else:
            leftovers.append(value)
    notes_extra, changes = [], []
    if leftovers:
        notes_extra.append("Other phone numbers: " + ", ".join(leftovers))
        changes.append(RULE_PHONE_EXTRA)
    if len(rec["emails"]) > ct["email_slots"]:
        notes_extra.append("Other email addresses: " + ", ".join(rec["emails"][ct["email_slots"]:]))
        changes.append(RULE_EMAIL_EXTRA)
    ctx = {"phone_slots": slots, "batch_id": batch_id}
    row, problems = {}, []
    for col, get, required, allowed, max_length, is_date, is_notes in ct["cols"]:
        val = get(rec, ctx)
        if is_notes and notes_extra:
            val = "\n".join(([val] if val else []) + notes_extra)
        if val is None:
            val = ""
        elif is_date and val:
            y, mo, d = val.split("-")
            val = ct["date_format"].replace("%d", d).replace("%m", mo).replace("%Y", y)
        elif not isinstance(val, str):
            val = str(val)
        name = col["name"]
        row[name] = val
        if required and not val:
            problems.append({"kind": "required", "column": name, "value": ""})
        if allowed and val and val not in allowed:
            problems.append({"kind": "allowed", "column": name, "value": val})
        if max_length and len(val) > max_length:
            problems.append({"kind": "too_long", "column": name, "value": val})
    for group in ct["require_any"]:
        if not any(row.get(c) for c in group):
            problems.append({"kind": "required", "column": " or ".join(group), "value": ""})
    return row, problems, changes


def shorten_to_fit(row: dict, rec: dict, tpl: dict, problems: list[dict]) -> dict:
    """Apply the 'shorten and keep the full text in notes' decision."""
    notes_col = next((c["name"] for c in tpl["columns"] if c["from"] == "notes"), None)
    limits = {c["name"]: c.get("max_length") for c in tpl["columns"]}
    for p in problems:
        if p["kind"] != "too_long" or p["column"] == notes_col:
            continue
        full = row[p["column"]]
        row[p["column"]] = full[: limits[p["column"]]]
        if notes_col:
            row[notes_col] = "\n".join(x for x in [row[notes_col], f"Full {p['column']}: {full}"] if x)
    if notes_col and limits.get(notes_col) and len(row[notes_col]) > limits[notes_col]:
        row[notes_col] = row[notes_col][: limits[notes_col]]
    return row
