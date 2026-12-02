"""Golden test: every planted problem in sample-data/edge_cases_key.csv must be handled as the key says."""
import csv

import pytest

from engine.profile import apply_answers, file_questions, profile_file
from engine.runner import iter_records, process_file

from conftest import EDGE_KEY, SAMPLE_CONTACTS


@pytest.fixture(scope="module")
def records(tmp_path_factory):
    run = tmp_path_factory.mktemp("golden")
    prof = profile_file(SAMPLE_CONTACTS)
    mapping = prof["suggested_mapping"]
    q = file_questions(prof, mapping)
    assert q["questions"] == []  # everything in the sample file is provable
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, apply_answers(q["defaults"], {}), run)
    return {r["legacy_id"]: r for r in iter_records(run)}


def P(r):
    return [{k: v for k, v in p.items() if v} for p in r["people"]]


def C(r):
    return sorted(i["code"] for i in r["issues"])


EXPECT = {
    "MR & MRS J SMITH": lambda r: r["status"] == "clean" and P(r) == [
        {"title": "Mr", "last_name": "Smith"}, {"title": "Mrs", "last_name": "Smith"}]
        and "NAME_INITIAL_UNASSIGNED" in C(r) and r["addressee"] == "Mr & Mrs J Smith",
    "Smith, Jane": lambda r: P(r) == [{"first_name": "Jane", "last_name": "Smith"}] and r["status"] == "clean",
    "SMITH John": lambda r: r["status"] == "review" and "NAME_ORDER_UNCLEAR" in C(r) and r["people"] == [],
    "Taylor Grace": lambda r: r["status"] == "review" and "NAME_ORDER_UNCLEAR" in C(r) and r["people"] == [],
    "Mr James Thomas": lambda r: P(r) == [{"title": "Mr", "first_name": "James", "last_name": "Thomas"}],
    "John & Jane Brown": lambda r: P(r) == [{"first_name": "John", "last_name": "Brown"},
                                            {"first_name": "Jane", "last_name": "Brown"}],
    "John Smith & Jane Doe": lambda r: P(r) == [{"first_name": "John", "last_name": "Smith"},
                                                {"first_name": "Jane", "last_name": "Doe"}],
    "Dr A & Mr B Jones": lambda r: P(r) == [{"title": "Dr", "initials": "A", "last_name": "Jones"},
                                            {"title": "Mr", "initials": "B", "last_name": "Jones"}],
    "Harbour View Lettings Ltd": lambda r: r["contact_type"] == "organisation" and r["people"] == [],
    "Exors of the late Mrs M Taylor": lambda r: r["status"] == "review" and "NAME_EXECUTORS" in C(r),
    "The Trustees of the R Patel Settlement": lambda r: r["contact_type"] == "organisation",
    "Occupier": lambda r: r["status"] == "review" and "NAME_JUNK" in C(r),
    "TBC": lambda r: r["status"] == "review" and "NAME_JUNK" in C(r),
    "test test": lambda r: r["status"] == "review" and "NAME_JUNK" in C(r),
    "07700 900555": lambda r: r["status"] == "review" and "NAME_JUNK" in C(r),
    "Mr & Mrs": lambda r: r["status"] == "review" and "NAME_TITLES_ONLY" in C(r),
    "": lambda r: r["status"] == "review" and "NAME_MISSING" in C(r),
    "miss sarah o'brien-jones": lambda r: P(r) == [{"title": "Miss", "first_name": "Sarah",
                                                    "last_name": "O'Brien-Jones"}],
    "MRS ANNE MACEY": lambda r: P(r) == [{"title": "Mrs", "first_name": "Anne", "last_name": "Macey"}],
    "Rev. Peter McDonald": lambda r: P(r) == [{"title": "Rev", "first_name": "Peter", "last_name": "McDonald"}],
    "Mx Alex Morgan": lambda r: P(r) == [{"title": "Mx", "first_name": "Alex", "last_name": "Morgan"}],
    "Mr Llŷr Pritchard": lambda r: P(r)[0]["first_name"] == "Llŷr",
    "Mr Seán Ó Briain": lambda r: P(r) == [{"title": "Mr", "first_name": "Seán", "last_name": "Ó Briain"}],
    "Mr Pieter van der Berg": lambda r: P(r)[0]["last_name"] == "van der Berg",
    "Mr John Smith Jr": lambda r: P(r)[0]["suffix"] == "Jr" and P(r)[0]["last_name"] == "Smith",
    "Mrs Elizabeth Ward OBE": lambda r: P(r)[0]["suffix"] == "OBE" and P(r)[0]["last_name"] == "Ward",
    "7700900456": lambda r: r["phones"][0]["e164"] == "+447700900456",
    "7.7009E+09": lambda r: r["phones"] == [] and "PHONE_DAMAGED" in C(r) and "7.7009E+09" in r["notes"],
    "+44 (0)7700 900789": lambda r: r["phones"][0]["e164"] == "+447700900789",
    "07700900111 / 01632960222": lambda r: [p["e164"] for p in r["phones"]][:2] == ["+447700900111", "+441632960222"],
    "N/A": lambda r: not any(i["field"] == "Tel1" for i in r["issues"]),
    "JOHN.SMITH@EXAMPLE.COM": lambda r: r["emails"] == ["JOHN.SMITH@example.com"],
    "j.smith@gmial.com": lambda r: r["emails"] == ["j.smith@gmial.com"] and "EMAIL_POSSIBLE_TYPO" in C(r),
    "a.jones@example.com; b.jones@example.com": lambda r: r["emails"] == ["a.jones@example.com", "b.jones@example.com"],
    "not an email": lambda r: r["emails"] == [] and "EMAIL_INVALID" in C(r) and "not an email" in r["notes"],
    "sw1a1aa": lambda r: r["address"]["postcode"] == "SW1A 1AA",
    "NR30 2AB": lambda r: r["address"]["postcode"] == "NR30 2AB" and r["address"]["town"] is None,
    "ABC 123": lambda r: r["address"]["postcode"] is None and "POSTCODE_INVALID" in C(r) and "ABC 123" in r["notes"],
    "45124": lambda r: r["created_date"] == "2023-07-17",
    "2019-03-04": lambda r: r["created_date"] == "2019-03-04",
    "01/01/1900": lambda r: r["created_date"] is None and "DATE_PLACEHOLDER" in C(r),
    '=HYPERLINK("http://example.com","Click")': lambda r: r["notes"].startswith("=HYPERLINK"),  # guarded at export
    "Paid by card 4111 1111 1111 1111 exp 12/27": lambda r: r["status"] == "review" and "NOTES_CARD_NUMBER" in C(r),
    "Rent agreed Â£950 pcm": lambda r: r["notes"] == "Rent agreed £950 pcm",
    'Prefers calls after 6pm,\nhas a dog, "Biscuit"': lambda r: r["notes"] == 'Prefers calls after 6pm,\nhas a dog, "Biscuit"',
}


def contact_key_rows():
    with open(EDGE_KEY, encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if r["File"] == "contacts_export.csv"]


@pytest.mark.parametrize("row", contact_key_rows(), ids=lambda r: f"{r['RecordID']}:{r['Input'][:25]}")
def test_planted_case(records, row):
    if " + " in row["RecordID"]:  # duplicate pair
        a, b = row["RecordID"].split(" + ")
        assert "DUPLICATE_POSSIBLE" in C(records[b])
        assert records[a]["status"] == "clean" and records[b]["status"] == "clean"  # flagged, never merged
        return
    rec = records[row["RecordID"]]
    check = EXPECT[row["Input"]]
    assert check(rec), f"{row['Input']!r} -> {rec}"


def test_every_key_case_has_an_expectation():
    assert {r["Input"] for r in contact_key_rows() if " + " not in r["RecordID"]} <= set(EXPECT)


def test_filler_rows_are_clean(records):
    """Ordinary rows should not need review; only planted rows may."""
    planted = {r["RecordID"] for r in contact_key_rows()}
    unexpected = [r["legacy_id"] for r in records.values() if r["status"] == "review" and r["legacy_id"] not in planted]
    assert unexpected == []
