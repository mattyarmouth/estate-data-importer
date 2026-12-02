import pytest

from engine.rules import dates, emails, phones, postcodes, text


# ---------- phones ----------
@pytest.mark.parametrize("raw,expected", [
    ("07700 900123", [("+447700900123", "07700900123", "mobile")]),
    ("7700900456", [("+447700900456", "07700900456", "mobile")]),
    ("+44 (0)7700 900789", [("+447700900789", "07700900789", "mobile")]),
    ("447700900111", [("+447700900111", "07700900111", "mobile")]),
    ("07700900111 / 01632960222", [("+447700900111", "07700900111", "mobile"),
                                   ("+441632960222", "01632960222", "landline")]),
    ("020 7946 0018", [("+442079460018", "02079460018", "landline")]),
    ("020 7946 0018 ext 22", [("+442079460018", "02079460018", "landline")]),
])
def test_phones_valid(raw, expected):
    nums, _, probs = phones.parse_phone_cell(raw, True)
    assert list(nums) == expected and probs == ()


def test_leading_zero_restore_is_logged():
    _, changes, _ = phones.parse_phone_cell("7700900456", True)
    assert phones.RULE_LEADING_ZERO in changes


@pytest.mark.parametrize("raw", ["N/A", "", "-", "none", "0"])
def test_phone_blanks(raw):
    assert phones.parse_phone_cell(raw, True) == ((), (), ())


def test_phone_damaged_by_excel():
    nums, _, probs = phones.parse_phone_cell("7.7009E+09", True)
    assert nums == () and probs == (("PHONE_DAMAGED", "7.7009E+09"),)


def test_drama_numbers_rejected_in_production_mode():
    nums, _, probs = phones.parse_phone_cell("07700 900123", False)
    assert nums == () and probs[0][0] == "PHONE_UNRECOGNISED"


def test_phone_garbage_unrecognised():
    nums, _, probs = phones.parse_phone_cell("12345", True)
    assert nums == () and probs[0][0] == "PHONE_UNRECOGNISED"


# ---------- emails ----------
def test_emails():
    assert emails.parse_email_cell("JOHN.SMITH@EXAMPLE.COM")[0] == ("JOHN.SMITH@example.com",)
    v, ch, bad, typos = emails.parse_email_cell("a.jones@example.com; b.jones@example.com")
    assert v == ("a.jones@example.com", "b.jones@example.com") and emails.RULE_SPLIT in ch
    v, _, bad, _ = emails.parse_email_cell("not an email")
    assert v == () and bad == ("not an email",)
    v, _, _, typos = emails.parse_email_cell("j.smith@gmial.com")
    assert v == ("j.smith@gmial.com",)  # kept as written - never auto-fixed
    assert typos == (("j.smith@gmial.com", "j.smith@gmail.com"),)
    assert emails.parse_email_cell("a..b@example.com")[2] == ("a..b@example.com",)
    assert emails.parse_email_cell("<mailto:x@example.org>")[0] == ("x@example.org",)


# ---------- postcodes ----------
@pytest.mark.parametrize("raw,expected", [
    ("sw1a1aa", "SW1A 1AA"), ("SW1A 1AA", "SW1A 1AA"), ("nr30 2ab", "NR30 2AB"), ("M1 1AE", "M1 1AE"),
    ("ABC 123", None), ("", None), ("SW1A 1AAA", None), ("QA1 1AA", None),
])
def test_postcodes(raw, expected):
    assert postcodes.normalise_postcode(raw) == expected


def test_extract_postcode():
    assert postcodes.extract_postcode("NR30 2AB") == ("NR30 2AB", "")
    assert postcodes.extract_postcode("Great Yarmouth NR30 2AB") == ("NR30 2AB", "Great Yarmouth")
    assert postcodes.extract_postcode("Flat 2") == (None, "Flat 2")


# ---------- dates ----------
PH = ("1900-01-01", "2099-12-31", "1899-12-30")


@pytest.mark.parametrize("raw,order,expected", [
    ("31/01/2023", "dmy", ("2023-01-31", None)),
    ("03/04/2022", "dmy", ("2022-04-03", None)),
    ("03/04/2022", "mdy", ("2022-03-04", None)),
    ("2019-03-04", "dmy", ("2019-03-04", None)),
    ("45124", "dmy", ("2023-07-17", None)),
    ("1st Jan 2019", "dmy", ("2019-01-01", None)),
    ("September 3, 2020", "dmy", ("2020-09-03", None)),
    ("01/04/2024", "dmy", ("2024-04-01", None)),   # BST: must NOT become 31 March
    ("01/04/24", "dmy", (None, "DATE_TWO_DIGIT_YEAR")),
    ("01/01/1900", "dmy", (None, "DATE_PLACEHOLDER")),
    ("31/12/2099", "dmy", (None, "DATE_PLACEHOLDER")),
    ("31/02/2023", "dmy", (None, "DATE_UNREADABLE")),
    ("01/31/2023", "dmy", (None, "DATE_CONFLICTS_WITH_FILE_FORMAT")),
    ("yesterday", "dmy", (None, "DATE_UNREADABLE")),
    ("", "dmy", (None, None)),
])
def test_dates(raw, order, expected):
    iso, _, prob = dates.parse_date(raw, order, PH)
    assert (iso, prob) == expected


def test_date_order_evidence():
    assert dates.date_order_evidence("31/01/2023") == "dmy"
    assert dates.date_order_evidence("01/31/2023") == "mdy"
    assert dates.date_order_evidence("03/04/2022") == "ambiguous"
    assert dates.date_order_evidence("2023-01-01") is None


# ---------- text ----------
def test_text_safety():
    assert text.fix_encoding("Rent agreed Â£950 pcm") == ("Rent agreed £950 pcm", True)
    assert text.fix_encoding("Plain text") == ("Plain text", False)
    assert text.fix_encoding("Siân & Llŷr") == ("Siân & Llŷr", False)
    assert text.find_card_numbers("card 4111 1111 1111 1111 exp")
    assert not text.find_card_numbers("call 07700 900123 or 01632 960222")
    assert not text.find_card_numbers("ref 1234567890123")  # fails Luhn
    assert "4111" not in text.redact_cards("card 4111 1111 1111 1111").replace("ends 1111", "")
    assert text.neutralise_formula("=SUM(1+1)") == ("'=SUM(1+1)", True)
    assert text.neutralise_formula("@cmd") == ("'@cmd", True)
    assert text.neutralise_formula("Hello") == ("Hello", False)
