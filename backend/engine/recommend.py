"""
Recommendations for the review screen.

For each problem we say WHAT we'd do, WHY (in plain English) and show a PREVIEW of what each choice
would produce. A recommendation is advice only: nothing is applied until a person confirms it.
`apply_ready` is True only when the recommendation is concrete enough to apply in bulk.
"""
from __future__ import annotations

import datetime as dt
import difflib
import re

from .entities.contacts import ROLE_SYNONYMS
from .rules import dates, emails, names, postcodes
from .rules.names import _caps_token, _forename_only, _surname_only, recase_token

ROLE_LABELS = {"tenant": "Tenant", "landlord": "Landlord", "applicant": "Applicant", "buyer": "Buyer",
               "vendor": "Vendor", "guarantor": "Guarantor", "contractor": "Contractor"}


def _rec(action, reason, value=None, apply_ready=True):
    return {"action": action, "reason": reason, "value": value, "apply_ready": apply_ready}


def _addressee(parsed: dict) -> str:
    if parsed.get("contact_type") in ("organisation", "executors"):
        return parsed.get("organisation_name") or parsed.get("addressee") or ""
    return parsed.get("addressee") or ""


def name_from_email(email_list: list[str]) -> str | None:
    """'luke.davies7@example.com' -> 'Luke Davies'. Only when the address clearly holds two name words."""
    for e in email_list or []:
        local = e.split("@")[0]
        parts = [p for p in re.split(r"[._\-]+", re.sub(r"\d+", "", local)) if p]
        if len(parts) == 2 and all(p.isalpha() and len(p) >= 2 for p in parts):
            return f"{recase_token(parts[0], particle_ok=False)} {recase_token(parts[1], particle_ok=False)}"
    return None


def _has_contact_details(ctx: dict) -> bool:
    return bool(ctx.get("phones") or ctx.get("emails"))


def previews(code: str, raw: str, data: dict | None) -> dict[str, str]:
    """What the contact would look like for each choice (names only - other fields don't change)."""
    data = data or {}
    out = {}
    if code == "NAME_ORDER_UNCLEAR":
        toks = data.get("tokens") or raw.split()
        out["surname_first"] = _addressee(names.resolve_order(toks, "surname_first"))
        out["first_name_first"] = _addressee(names.resolve_order(toks, "first_name_first"))
    elif code == "NAME_SINGLE_WORD":
        w = " ".join(raw.split())
        out["use_as_surname"] = f"Surname: {w}"
        out["use_as_first_name"] = f"First name: {w}"
    elif code in ("NAME_EXECUTORS", "NAME_POSSIBLE_ORGANISATION"):
        out["import_as_organisation"] = " ".join(raw.split())
        if code == "NAME_POSSIBLE_ORGANISATION":
            p = names.resolve_as_person(raw)
            if not p["issues"]:
                out["import_as_person"] = _addressee(p)
    elif code == "DATE_CONFLICTS_WITH_FILE_FORMAT":
        other = other_order_date(raw)
        if other:
            out["use_other_order"] = _pretty_date(other)
    elif code == "DATE_TWO_DIGIT_YEAR":
        sug = two_digit_year_suggestion(raw)
        if sug:
            out["use_suggestion"] = _pretty_date(sug)
    elif code == "EMAIL_POSSIBLE_TYPO" and data.get("suggestion"):
        out["use_suggestion"] = data["suggestion"]
    return out


def _pretty_date(iso: str) -> str:
    d = dt.date.fromisoformat(iso)
    return f"{d.day} {d.strftime('%B %Y')}"


def other_order_date(raw: str) -> str | None:
    for order in ("mdy", "dmy"):
        iso, _, prob = dates.parse_date(raw, order, ())
        if iso and not prob:
            return iso
    return None


def two_digit_year_suggestion(raw: str, today: dt.date | None = None) -> str | None:
    m = dates.NUM_RE.match((raw or "").strip())
    if not m or len(m.group(3)) != 2:
        return None
    today = today or dt.date.today()  # noqa: DTZ011 - a calendar year for a suggestion; the time zone doesn't matter
    yy = int(m.group(3))
    year = 2000 + yy if 2000 + yy <= today.year else 1900 + yy
    iso, _, prob = dates.parse_date(f"{m.group(1)}/{m.group(2)}/{year}", "dmy", ())
    return iso if not prob else None


def recommend(code: str, raw: str, data: dict | None, ctx: dict | None) -> dict | None:
    data, ctx = data or {}, ctx or {}
    if code == "NAME_ORDER_UNCLEAR":
        toks = data.get("tokens") or raw.split()
        if len(toks) >= 2:
            t0, t1 = toks[0], toks[1]
            if _caps_token(t0) and not _caps_token(t1):
                return _rec("surname_first", f"'{t0}' is in capitals and '{t1}' isn't. Old systems often write "
                                             "surnames in capitals, so this is probably surname first.")
            if _surname_only(t0) and not _surname_only(t1):
                return _rec("surname_first", f"'{t0}' is usually a surname and '{t1}' is usually a first name.")
            if _forename_only(t0) and _surname_only(t1):
                return _rec("first_name_first", f"'{t0}' is usually a first name and '{t1}' a surname.")
        return None
    if code == "NAME_EXECUTORS":
        return _rec("import_as_organisation", "Executors act for the estate, so the contact is the estate rather "
                                              "than a person. It keeps the full wording.")
    if code == "NAME_POSSIBLE_ORGANISATION":
        return _rec("import_as_organisation", "It contains a business word (like 'Lettings' or 'Properties').")
    if code == "NAME_SINGLE_WORD":
        w = " ".join(raw.split())
        if _surname_only(w):
            return _rec("use_as_surname", f"'{w}' is usually a surname.")
        if _forename_only(w):
            return _rec("use_as_first_name", f"'{w}' is usually a first name.")
        return None
    if code in ("NAME_MISSING", "NAME_JUNK", "NAME_TITLES_ONLY"):
        guess = name_from_email(ctx.get("emails") or [])
        if guess:
            if code == "NAME_TITLES_ONLY" and raw.strip():
                titles = " ".join(raw.split())
                guess = f"{titles} {guess.split()[-1]}"
            # a guess: offered one at a time, never applied in bulk
            return _rec("edit", f"Taken from their email address ({ctx['emails'][0]}). Check it's right before "
                                "you use it.", value=guess, apply_ready=False)
        if _has_contact_details(ctx):
            return _rec("edit", "This contact has a phone number or email, so it's worth finding the real name "
                                "(for example in the old system) rather than leaving it out.", apply_ready=False)
        return _rec("exclude", "There's no name and no way to contact them, so there's nothing useful to import.")
    if code in ("NAME_UNPARSED", "NAME_TOO_MANY_PEOPLE"):
        return _rec("edit", "Type the name the way you'd write it on a letter, for example 'Mr & Mrs Smith'.",
                    apply_ready=False)
    if code == "NAME_INITIAL_UNASSIGNED":
        return _rec("ok", "Nothing is lost: both people are imported and the initial stays on the addressee line.")
    if code == "NOTES_CARD_NUMBER":
        return _rec("redact", "Card numbers must never be stored (card-security rules). Hiding it keeps the rest "
                              "of the note and the last 4 digits for reference.")
    if code == "VALUE_TOO_LONG":
        return _rec("shorten_move_rest_to_notes", "Nothing is lost: the full text is kept in the notes.")
    if code == "EMAIL_POSSIBLE_TYPO" and data.get("suggestion"):
        bad, good = raw.split("@")[-1], data["suggestion"].split("@")[-1]
        return _rec("use_suggestion", f"'{bad}' looks like a misspelling of '{good}'. Emails sent to a misspelt "
                                      "address won't arrive.", value=data["suggestion"])
    if code == "EMAIL_INVALID":
        fixed = re.sub(r"\s+", "", raw).replace(",", ".").rstrip(".")
        valid: tuple[str, ...] = emails.parse_email_cell(fixed)[0] if "@" in fixed else ()
        if len(valid) == 1:
            return _rec("edit_value", f"Looks like '{valid[0]}' with a typing slip (spaces or a comma).",
                        value=valid[0])
        if "@" not in raw:
            return _rec("ok", "There's no email address here, so nothing is lost by leaving it blank.")
        return _rec("ok", "It can't be repaired safely. What was there is kept in the notes.")
    if code == "PHONE_DAMAGED":
        return _rec("ok", "The digits were lost when the file was saved in Excel, so the number can't be "
                          "recovered from this file. Ask the customer if you need it.")
    if code == "PHONE_UNRECOGNISED":
        return _rec("ok", "It isn't a valid UK number. What was there is kept in the notes.")
    if code == "POSTCODE_INVALID":
        compact = re.sub(r"[^A-Za-z0-9]", "", raw).upper()
        pc = postcodes.normalise_postcode(compact)
        if pc:
            return _rec("edit_value", f"Looks like {pc} with extra characters.", value=pc)
        return _rec("ok", "It isn't a real postcode format. What was there is kept in the notes.")
    if code == "DATE_PLACEHOLDER":
        return _rec("ok", "Dates like 01/01/1900 or 31/12/2099 were never real dates.")
    if code == "DATE_UNREADABLE":
        return _rec("ok", "It isn't a real date. What was there is kept in the notes.")
    if code == "DATE_TWO_DIGIT_YEAR":
        sug = two_digit_year_suggestion(raw)
        if sug:
            return _rec("use_suggestion", f"Most likely {_pretty_date(sug)} – a date in the future would be "
                                          "unlikely for when a contact was added.", value=sug)
        return None
    if code == "DATE_CONFLICTS_WITH_FILE_FORMAT":
        flipped = other_order_date(raw)
        if flipped:
            return _rec("use_other_order", f"It only makes sense the other way round: {_pretty_date(flipped)}.",
                        value=flipped)
        return _rec("ok", "It isn't a real date either way round.")
    if code == "ROLE_UNKNOWN":
        k = raw.strip().casefold()
        close = difflib.get_close_matches(k, list(ROLE_SYNONYMS), n=1, cutoff=0.8)
        if close:
            role = ROLE_SYNONYMS[close[0]]
            return _rec("edit_value", f"'{raw}' looks like '{ROLE_LABELS[role]}'.", value=role)
        return _rec("ok", f"'{raw}' isn't one of the contact types in the new system. It's kept in the notes; "
                          "choose a type if you know it.")
    if code == "DUPLICATE_POSSIBLE":
        other: dict = ctx.get("other") or {}
        same_name = other.get("name") and other.get("name", "").casefold() == (ctx.get("name") or "").casefold()
        if same_name:
            return _rec("exclude", f"Same name and the same contact details as {other.get('reference')}, so this "
                                   "is very likely the same person entered twice.")
        return _rec("keep_both", "The names are different, so they may be different people sharing an email or "
                                 "phone (for example a couple). Both are kept.")
    if code == "LEGACY_ID_DUPLICATE":
        return _rec("ok", "Both are kept so nothing is lost. Check the old system if it matters.")
    if code == "ROW_EXTRA_VALUES":
        return _rec("ok", "Nothing is lost: the extra values are kept in the notes.")
    if code == "ENGINE_ERROR":
        return _rec("exclude", "We couldn't read this row at all.")
    return None
