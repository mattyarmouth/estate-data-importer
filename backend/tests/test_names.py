import pytest

from engine.rules.names import parse_full_name, parse_name_columns, recase_token


def people(r):
    return [{k: v for k, v in p.items() if v} for p in r["people"]]


def codes(r):
    return [c for c, _ in r["issues"]]


@pytest.mark.parametrize("raw,ctype,expected", [
    ("Mr John Smith", "person", [{"title": "Mr", "first_name": "John", "last_name": "Smith"}]),
    ("SMITH, John", "person", [{"first_name": "John", "last_name": "Smith"}]),
    ("Smith, Mr John", "person", [{"title": "Mr", "first_name": "John", "last_name": "Smith"}]),
    ("Mr & Mrs Smith", "household", [{"title": "Mr", "last_name": "Smith"}, {"title": "Mrs", "last_name": "Smith"}]),
    ("Mr and Mrs Smith", "household", [{"title": "Mr", "last_name": "Smith"}, {"title": "Mrs", "last_name": "Smith"}]),
    ("John & Jane Smith", "household", [{"first_name": "John", "last_name": "Smith"},
                                        {"first_name": "Jane", "last_name": "Smith"}]),
    ("John Smith & Jane Doe", "household", [{"first_name": "John", "last_name": "Smith"},
                                            {"first_name": "Jane", "last_name": "Doe"}]),
    ("Dr A & Mr B Jones", "household", [{"title": "Dr", "initials": "A", "last_name": "Jones"},
                                        {"title": "Mr", "initials": "B", "last_name": "Jones"}]),
    ("Mr J & Mrs K Smith", "household", [{"title": "Mr", "initials": "J", "last_name": "Smith"},
                                         {"title": "Mrs", "initials": "K", "last_name": "Smith"}]),
    ("Mrs J Smith", "person", [{"title": "Mrs", "initials": "J", "last_name": "Smith"}]),
    ("Mrs J.R. Smith", "person", [{"title": "Mrs", "initials": "JR", "last_name": "Smith"}]),
    ("Mr Smith", "person", [{"title": "Mr", "last_name": "Smith"}]),
    ("Mr James Thomas", "person", [{"title": "Mr", "first_name": "James", "last_name": "Thomas"}]),
    ("Thomas James", "person", [{"first_name": "Thomas", "last_name": "James"}]),
    ("John Paul Smith", "person", [{"first_name": "John", "middle_names": "Paul", "last_name": "Smith"}]),
    ("miss sarah o'brien-jones", "person", [{"title": "Miss", "first_name": "Sarah", "last_name": "O'Brien-Jones"}]),
    ("MRS ANNE MACEY", "person", [{"title": "Mrs", "first_name": "Anne", "last_name": "Macey"}]),
    ("MR IAN MCDONALD", "person", [{"title": "Mr", "first_name": "Ian", "last_name": "McDonald"}]),
    ("Rev. Peter McDonald", "person", [{"title": "Rev", "first_name": "Peter", "last_name": "McDonald"}]),
    ("Mx Alex Morgan", "person", [{"title": "Mx", "first_name": "Alex", "last_name": "Morgan"}]),
    ("Mr Llŷr Pritchard", "person", [{"title": "Mr", "first_name": "Llŷr", "last_name": "Pritchard"}]),
    ("Mr Seán Ó Briain", "person", [{"title": "Mr", "first_name": "Seán", "last_name": "Ó Briain"}]),
    ("Mr Pieter van der Berg", "person", [{"title": "Mr", "first_name": "Pieter", "last_name": "van der Berg"}]),
    ("MR PIETER VAN DER BERG", "person", [{"title": "Mr", "first_name": "Pieter", "last_name": "van der Berg"}]),
    ("Mr John Smith Jr", "person", [{"title": "Mr", "first_name": "John", "last_name": "Smith", "suffix": "Jr"}]),
    ("Mrs Elizabeth Ward OBE", "person", [{"title": "Mrs", "first_name": "Elizabeth", "last_name": "Ward",
                                           "suffix": "OBE"}]),
    ("Rev Dr Jane Smith", "person", [{"title": "Rev Dr", "first_name": "Jane", "last_name": "Smith"}]),
    ("Professor Jane deVries", "person", [{"title": "Prof", "first_name": "Jane", "last_name": "deVries"}]),
])
def test_names_parsed(raw, ctype, expected):
    r = parse_full_name(raw)
    assert codes(r) == []
    assert r["contact_type"] == ctype
    assert people(r) == expected


@pytest.mark.parametrize("raw,code", [
    ("", "NAME_MISSING"), ("   ", "NAME_MISSING"),
    ("Occupier", "NAME_JUNK"), ("THE OCCUPIER", "NAME_JUNK"), ("TBC", "NAME_JUNK"), ("test test", "NAME_JUNK"),
    ("07700 900555", "NAME_JUNK"), ("john@example.com", "NAME_JUNK"), ("???", "NAME_JUNK"),
    ("Mr & Mrs", "NAME_TITLES_ONLY"), ("Mr", "NAME_TITLES_ONLY"),
    ("SMITH John", "NAME_ORDER_UNCLEAR"), ("Taylor Grace", "NAME_ORDER_UNCLEAR"),
    ("Exors of the late Mrs M Taylor", "NAME_EXECUTORS"), ("Executors of J Smith", "NAME_EXECUTORS"),
    ("Smith Lettings", "NAME_POSSIBLE_ORGANISATION"), ("Mr John Homes", "NAME_POSSIBLE_ORGANISATION"),
    ("Madonna", "NAME_SINGLE_WORD"),
    ("John & Jane", "NAME_UNPARSED"), ("Mary Ann & John Smith", "NAME_UNPARSED"),
    ("Smith, John, Jr", "NAME_UNPARSED"), ("Mr J", "NAME_UNPARSED"),
    ("A & B & C Smith", "NAME_TOO_MANY_PEOPLE"),
    ("Mr Mrs Smith", "NAME_UNPARSED"), ("Mr Mr John", "NAME_UNPARSED"),
])
def test_names_blocked(raw, code):
    r = parse_full_name(raw)
    assert codes(r) == [code]
    assert r["people"] == []


@pytest.mark.parametrize("raw", ["MR & MRS J SMITH", "Mr & Mrs John Smith"])
def test_initial_or_first_name_never_assigned_to_one_partner(raw):
    r = parse_full_name(raw)
    assert codes(r) == ["NAME_INITIAL_UNASSIGNED"]
    assert people(r) == [{"title": "Mr", "last_name": "Smith"}, {"title": "Mrs", "last_name": "Smith"}]
    assert "J" in r["addressee"]  # kept exactly on the addressee line
    assert r["salutation"] == "Mr & Mrs Smith"


@pytest.mark.parametrize("raw", ["Harbour View Lettings Ltd", "The Trustees of the R Patel Settlement",
                                 "Smith & Jones Estates Ltd", "Norwich Lettings LLP", "Bloggs & Co"])
def test_organisations(raw):
    r = parse_full_name(raw)
    assert r["contact_type"] == "organisation"
    assert r["organisation_name"] == raw
    assert r["people"] == []


def test_surname_first_file_convention():
    r = parse_full_name("Smith John", "last_first")
    assert people(r) == [{"first_name": "John", "last_name": "Smith"}]
    # contradiction even in a surname-first file
    assert codes(parse_full_name("John Smith", "last_first")) == ["NAME_ORDER_UNCLEAR"]


def test_mixed_case_left_alone():
    r = parse_full_name("Mr John deBono")
    assert people(r)[0]["last_name"] == "deBono"


def test_name_columns():
    r = parse_name_columns("MRS", "JANE", "SMITH", swapped=False)
    assert people(r) == [{"title": "Mrs", "first_name": "Jane", "last_name": "Smith"}]
    r = parse_name_columns("", "Smith", "Jane", swapped=True)
    assert people(r) == [{"first_name": "Jane", "last_name": "Smith"}]
    assert codes(parse_name_columns("", "Taylor", "Grace", swapped=False)) == ["NAME_ORDER_UNCLEAR"]
    assert codes(parse_name_columns("", "", "", swapped=False)) == ["NAME_MISSING"]
    r = parse_name_columns("", "John & Jane", "Brown", swapped=False)
    assert r["contact_type"] == "household"
    # couple titles in the Title column (common in agency CRMs)
    r = parse_name_columns("Mr & Mrs", "", "Patel", swapped=False)
    assert r["contact_type"] == "household"
    assert people(r) == [{"title": "Mr", "last_name": "Patel"}, {"title": "Mrs", "last_name": "Patel"}]
    r = parse_name_columns("MR AND MRS", "J", "SMITH", swapped=False)
    assert people(r) == [{"title": "Mr", "last_name": "Smith"}, {"title": "Mrs", "last_name": "Smith"}]


def test_recase_token():
    assert recase_token("MACEY") == "Macey"
    assert recase_token("O'NEILL") == "O'Neill"
    assert recase_token("SMITH-JONES") == "Smith-Jones"
    assert recase_token("MCKAY") == "McKay"
