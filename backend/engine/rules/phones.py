"""UK phone numbers via Google's libphonenumber. Only numbers that are provably valid go into phone fields."""
from __future__ import annotations

import re
from functools import lru_cache

from ..cache import CACHE_ENTRIES

import phonenumbers
from phonenumbers import PhoneNumberFormat, PhoneNumberType

RULE_LEADING_ZERO = "PHONE.LEADING_ZERO@1"
RULE_SPLIT = "PHONE.SPLIT@1"
RULE_FORMAT = "PHONE.FORMAT@1"

NULLS = {"", "n/a", "na", "none", "nil", "-", "--", "0", "tbc", "unknown", "no", "null", "x", "."}
SCI_RE = re.compile(r"^\s*\d(?:\.\d+)?[eE]\+?\d+\s*$")
SPLIT_RE = re.compile(r"\s*(?:/|;|,|\||\bor\b|&|\band\b)\s*", re.I)
EXT_RE = re.compile(r"\s*(?:ext\.?|extension|x)\s*\d+\s*$", re.I)
# Ofcom numbers reserved for TV/radio drama - never real. Only accepted when allow_test_ranges is on.
TEST_RANGES = ("7700900", "1632960", "1134960", "1144960", "1154960", "1164960", "1174960", "1184960",
               "1214960", "1314960", "1414960", "1514960", "1614960", "1914980", "2079460", "2890180",
               "2920180", "8081570", "9098790")

_TYPE = {PhoneNumberType.MOBILE: "mobile", PhoneNumberType.FIXED_LINE: "landline",
         PhoneNumberType.FIXED_LINE_OR_MOBILE: "landline"}


@lru_cache(maxsize=CACHE_ENTRIES)
def parse_phone_cell(raw: str, allow_test_ranges: bool = False) -> tuple:
    """Returns (numbers, changes, problems).
    numbers: tuple of (e164, national, type); problems: tuple of (code, raw_part)."""
    s = (raw or "").strip()
    if s.casefold() in NULLS:
        return (), (), ()
    if SCI_RE.match(s):
        return (), (), (("PHONE_DAMAGED", s),)
    parts = [p for p in SPLIT_RE.split(s) if p.strip()]
    changes, numbers, problems = [], [], []
    if len(parts) > 1:
        changes.append(RULE_SPLIT)
    for part in parts:
        part = EXT_RE.sub("", part.strip())
        part = re.sub(r"\(0\)", "", part)
        plus = part.lstrip().startswith("+") or part.lstrip().startswith("00")
        digits = re.sub(r"\D", "", part)
        if part.lstrip().startswith("00"):
            digits = digits[2:]
        if not digits:
            problems.append(("PHONE_UNRECOGNISED", part))
            continue
        if plus:
            candidate = "+" + digits
        elif len(digits) == 12 and digits.startswith("44"):
            candidate = "+" + digits
        elif len(digits) == 10 and digits[0] in "127":
            candidate = "0" + digits
            changes.append(RULE_LEADING_ZERO)
        else:
            candidate = digits
        try:
            num = phonenumbers.parse(candidate, "GB")
        except phonenumbers.NumberParseException:
            problems.append(("PHONE_UNRECOGNISED", part))
            continue
        nsn = str(num.national_number)
        is_test = allow_test_ranges and num.country_code == 44 and nsn.startswith(TEST_RANGES) and len(nsn) == 10
        if not (phonenumbers.is_valid_number(num) or is_test):
            problems.append(("PHONE_UNRECOGNISED", part))
            continue
        if is_test and not phonenumbers.is_valid_number(num):
            ptype = "mobile" if nsn.startswith("7") else "landline"
        else:
            ptype = _TYPE.get(phonenumbers.number_type(num), "other")
        e164 = phonenumbers.format_number(num, PhoneNumberFormat.E164)
        national = "0" + nsn if num.country_code == 44 else e164
        if part.replace(" ", "") != national:
            changes.append(RULE_FORMAT)
        numbers.append((e164, national, ptype))
    return tuple(numbers), tuple(dict.fromkeys(changes)), tuple(problems)
