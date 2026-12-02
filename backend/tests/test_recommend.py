import datetime as dt

from engine.entities.contacts import apply_decisions, check_field_value
from engine.issues import fingerprint, make_issue
from engine.recommend import name_from_email, previews, recommend, two_digit_year_suggestion


def test_name_order_recommendation_and_previews():
    r = recommend("NAME_ORDER_UNCLEAR", "Taylor Grace", {"tokens": ["Taylor", "Grace"]}, {})
    assert r["action"] == "surname_first" and "usually a surname" in r["reason"]
    p = previews("NAME_ORDER_UNCLEAR", "Taylor Grace", {"tokens": ["Taylor", "Grace"]})
    assert p == {"surname_first": "Grace Taylor", "first_name_first": "Taylor Grace"}
    r = recommend("NAME_ORDER_UNCLEAR", "SMITH John", {"tokens": ["SMITH", "John"]}, {})
    assert r["action"] == "surname_first" and "capitals" in r["reason"]
    assert previews("NAME_ORDER_UNCLEAR", "SMITH John", {"tokens": ["SMITH", "John"]})["surname_first"] == "John Smith"


def test_missing_name_suggests_from_email_only_when_clear():
    assert name_from_email(["luke.davies7@example.co.uk"]) == "Luke Davies"
    assert name_from_email(["luke4@example.co.uk"]) is None
    r = recommend("NAME_MISSING", "", {}, {"emails": ["helen.marsh@example.com"]})
    assert r["action"] == "edit" and r["value"] == "Helen Marsh" and not r["apply_ready"]  # a guess: never bulk-applied
    r = recommend("NAME_TITLES_ONLY", "Mr & Mrs", {}, {"emails": ["jacob.davies@example.org"]})
    assert r["value"] == "Mr & Mrs Davies"
    r = recommend("NAME_JUNK", "Occupier", {}, {"phones": ["07700900111"]})
    assert r["action"] == "edit" and not r["apply_ready"]          # has contact details: don't throw away
    r = recommend("NAME_JUNK", "Occupier", {}, {})
    assert r["action"] == "exclude" and r["apply_ready"]


def test_field_recommendations():
    r = recommend("EMAIL_POSSIBLE_TYPO", "jo@hotmial.com", {"suggestion": "jo@hotmail.com"}, {})
    assert r["action"] == "use_suggestion" and "hotmial.com" in r["reason"]
    assert recommend("EMAIL_INVALID", "jo @example.com", {}, {})["value"] == "jo@example.com"
    assert recommend("EMAIL_INVALID", "no email on file", {}, {})["action"] == "ok"
    r = recommend("DATE_CONFLICTS_WITH_FILE_FORMAT", "12/25/2021", {}, {})
    assert r["action"] == "use_other_order" and r["value"] == "2021-12-25" and "25 December 2021" in r["reason"]
    assert recommend("POSTCODE_INVALID", "sw1a-1aa.", {}, {})["value"] == "SW1A 1AA"
    assert recommend("POSTCODE_INVALID", "n r 30", {}, {})["action"] == "ok"
    assert recommend("ROLE_UNKNOWN", "Tennant", {}, {})["value"] == "tenant"
    assert recommend("ROLE_UNKNOWN", "VIP", {}, {})["action"] == "ok"
    assert two_digit_year_suggestion("01/04/24", dt.date(2026, 12, 2)) == "2024-04-01"
    assert two_digit_year_suggestion("01/04/85", dt.date(2026, 12, 2)) == "1985-04-01"


def test_duplicate_recommendation_depends_on_name():
    same = recommend("DUPLICATE_POSSIBLE", "h@example.com", {}, {"name": "Mrs Helen Marsh",
                                                                 "other": {"name": "Mrs Helen Marsh", "reference": "AG1"}})
    assert same["action"] == "exclude" and "AG1" in same["reason"]
    diff = recommend("DUPLICATE_POSSIBLE", "07700900111", {}, {"name": "Mr John Smith",
                                                               "other": {"name": "Mrs Jane Smith", "reference": "AG2"}})
    assert diff["action"] == "keep_both"


def test_check_field_value():
    assert check_field_value("EMAIL_INVALID", "Jo@Example.COM") == (True, "Jo@example.com", "")
    assert check_field_value("EMAIL_INVALID", "nope")[0] is False
    assert check_field_value("PHONE_DAMAGED", "020 7946 0018") == (True, "02079460018", "")
    assert check_field_value("POSTCODE_INVALID", "nr302ab") == (True, "NR30 2AB", "")
    assert check_field_value("DATE_UNREADABLE", "2021-12-25") == (True, "2021-12-25", "")
    assert check_field_value("DATE_UNREADABLE", "25/12/2021") == (True, "2021-12-25", "")
    assert check_field_value("ROLE_UNKNOWN", "Landlord") == (True, "landlord", "")
    assert check_field_value("ROLE_UNKNOWN", "VIP")[0] is False


def _rec(**kw):
    base = {"row": 1, "line": 2, "legacy_id": "A1", "contact_type": "person",
            "people": [{"title": "Mr", "first_name": "A", "middle_names": None, "initials": None, "last_name": "B",
                        "suffix": None}], "organisation_name": None, "addressee": "Mr A B", "salutation": "Mr B",
            "phones": [], "emails": [], "address": {"line1": None, "line2": None, "line3": None, "town": None,
                                                    "county": None, "postcode": None},
            "role": None, "created_date": None, "notes": None, "raw": {}, "changes": [], "issues": [],
            "status": "clean"}
    base.update(kw)
    return base


def test_apply_field_fixes_and_note_cleanup():
    i = make_issue("DATE_CONFLICTS_WITH_FILE_FORMAT", "created_date", "12/25/2021")
    rec = _rec(issues=[i], notes="Called once\nDate created from old system: 12/25/2021")
    out, excl = apply_decisions(rec, {(i["code"], i["fp"]): {"action": "use_other_order", "value": None}})
    assert excl is None and out["created_date"] == "2021-12-25" and out["notes"] == "Called once"

    e = make_issue("EMAIL_POSSIBLE_TYPO", "Email", "jo@hotmial.com", suggestion="jo@hotmail.com")
    out, _ = apply_decisions(_rec(issues=[e], emails=["jo@hotmial.com"]),
                             {(e["code"], e["fp"]): {"action": "edit_value", "value": "jo.b@hotmail.com"}})
    assert out["emails"] == ["jo.b@hotmail.com"]

    p = make_issue("PHONE_DAMAGED", "Tel1", "7.7E+09")
    out, _ = apply_decisions(_rec(issues=[p], notes="Damaged phone number from old system: 7.7E+09"),
                             {(p["code"], p["fp"]): {"action": "edit_value", "value": "020 7946 0018"}})
    assert out["phones"][0]["national"] == "02079460018" and out["notes"] is None

    r = make_issue("ROLE_UNKNOWN", "role", "VIP")
    out, _ = apply_decisions(_rec(issues=[r], notes="Contact type from old system: VIP"),
                             {(r["code"], r["fp"]): {"action": "edit_value", "value": "landlord"}})
    assert out["role"] == "landlord" and out["notes"] is None

    pc = make_issue("POSTCODE_INVALID", "postcode", "n r 30")
    out, _ = apply_decisions(_rec(issues=[pc]), {(pc["code"], pc["fp"]): {"action": "edit_value", "value": "NR30 2AB"}})
    assert out["address"]["postcode"] == "NR30 2AB"

    # an invalid typed value changes nothing
    out, _ = apply_decisions(_rec(issues=[pc]), {(pc["code"], pc["fp"]): {"action": "edit_value", "value": "rubbish"}})
    assert out["address"]["postcode"] is None


def test_leave_duplicate_copy_out():
    d = make_issue("DUPLICATE_POSSIBLE", "email", "h@example.com", other_row=3, other_ref="AG3")
    _, excl = apply_decisions(_rec(issues=[d]), {(d["code"], d["fp"]): {"action": "exclude", "value": None}})
    assert excl == "excluded:DUPLICATE_POSSIBLE"
    _, excl = apply_decisions(_rec(issues=[d]), {})
    assert excl is None  # default keeps both
