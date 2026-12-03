"""Property-based tests: parsers must never crash, and must never invent data that wasn't in the input."""
import datetime as dt
import re
import unicodedata

import phonenumbers
from hypothesis import given, settings
from hypothesis import strategies as st

from engine import config
from engine.entities import contacts
from engine.issues import ISSUE_TYPES
from engine.readers import Row
from engine.rules import dates, emails, names, phones, postcodes, text

WORDS = ["John", "jane", "SMITH", "Smith", "o'brien", "Mc", "van", "der", "Berg", "Mr", "Mrs", "Dr", "Ms", "&",
         "and", ",", "J", "J.R.", "Taylor", "Grace", "Ltd", "Lettings", "Exors", "Jr", "OBE", "Llŷr", "Ó",
         "Briain", "-", "Seán", "Occupier", "Anne", "Macey", "Homes", "the", "late"]
name_strings = st.one_of(
    st.lists(st.sampled_from(WORDS), min_size=0, max_size=7).map(" ".join),
    st.text(max_size=40),
)


def _norm(s):
    return unicodedata.normalize("NFC", s).casefold()


@settings(max_examples=1500, deadline=None)
@given(name_strings)
def test_name_parser_never_crashes_and_never_invents(raw):
    for order in ("first_first", "last_first"):
        r = names.parse_full_name(raw, order)
        assert set(r) == {"contact_type", "people", "organisation_name", "addressee", "salutation", "changes", "issues"}
        for code, _ in r["issues"]:
            assert code in ISSUE_TYPES
        blocked = any(ISSUE_TYPES[c][0] == "blocker" for c, _ in r["issues"])
        if blocked:
            assert r["people"] == []
        src = _norm(raw)
        for p in r["people"]:
            assert p["last_name"] or p["title"] or p["first_name"]
            for key in ("first_name", "middle_names", "last_name"):
                if p[key]:
                    for word in p[key].split():
                        assert _norm(word) in src, (raw, p)
            if p["initials"]:
                for ch in p["initials"]:
                    assert ch.casefold() in src
            if p["title"]:
                assert all(t in names.TITLES.values() for t in p["title"].split())


@settings(max_examples=1000, deadline=None)
@given(st.text(alphabet="0123456789 +()-/.Eext", max_size=30))
def test_phone_parser_only_outputs_valid_numbers(raw):
    nums, _, _probs = phones.parse_phone_cell(raw, False)
    for e164, _national, ptype in nums:
        assert phonenumbers.is_valid_number(phonenumbers.parse(e164))
        assert ptype in {"mobile", "landline", "other"}


@settings(max_examples=1000, deadline=None)
@given(st.text(max_size=40))
def test_email_parser(raw):
    valid, _, _bad, _typos = emails.parse_email_cell(raw)
    for e in valid:
        assert emails.EMAIL_RE.match(e)


@settings(max_examples=1000, deadline=None)
@given(st.one_of(st.text(alphabet="0123456789/-. ", max_size=12), st.dates().map(lambda d: d.strftime("%d/%m/%Y")),
                 st.integers(0, 100000).map(str)))
def test_date_parser(raw):
    for order in ("dmy", "mdy"):
        iso, _, prob = dates.parse_date(raw, order, ())
        if iso:
            dt.date.fromisoformat(iso)
            assert prob is None


@given(st.dates(min_value=dt.date(1950, 1, 1), max_value=dt.date(2090, 1, 1)))
def test_date_round_trip_has_no_timezone_shift(d):
    assert dates.parse_date(d.strftime("%d/%m/%Y"), "dmy", ())[0] == d.isoformat()


@settings(max_examples=500, deadline=None)
@given(st.text(max_size=12))
def test_postcode(raw):
    pc = postcodes.normalise_postcode(raw)
    if pc:
        assert re.match(r"^[A-Z0-9]{2,4} [0-9][A-Z]{2}$", pc)


@settings(max_examples=500, deadline=None)
@given(st.text(max_size=200))
def test_text_helpers(raw):
    text.fix_encoding(raw)
    redacted = text.redact_cards(raw)
    assert not text.find_card_numbers(redacted)
    out, _ = text.neutralise_formula(raw)
    assert not out.startswith(text.FORMULA_START)


@settings(max_examples=400, deadline=None)
@given(st.dictionaries(st.sampled_from(["ID", "Name", "Phone", "Email", "PC", "Created", "Notes"]),
                       st.text(max_size=30), min_size=7, max_size=7))
def test_contact_builder_never_crashes(values):
    mapping = {"ID": "legacy_id", "Name": "full_name", "Phone": "phone", "Email": "email", "PC": "postcode",
               "Created": "created_date", "Notes": "notes"}
    b = contacts.ContactBuilder(mapping, {"date_order": {"Created": "dmy"}})
    rec = b.build(Row(1, 2, values, []))
    assert rec["status"] in ("clean", "review")
    row, _problems, _ = contacts.render(rec, config.template(), "B")
    assert set(row) == {c["name"] for c in config.template()["columns"]}
    contacts.apply_decisions(rec, {})
