"""Free-text safety: encoding repair, card-number detection, spreadsheet-formula neutralising."""
from __future__ import annotations

import re

import ftfy

RULE_ENCODING = "TEXT.ENCODING@1"
RULE_FORMULA = "TEXT.FORMULA_GUARD@1"

_MOJIBAKE_HINT = re.compile("[ÂÃâÅÐÑ€™]")
CARD_RE = re.compile(r"(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])")
FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def fix_encoding(s: str) -> tuple[str, bool]:
    """Repair mojibake like 'Â£' -> '£'. Only touches text that shows mojibake signs."""
    if not s or not _MOJIBAKE_HINT.search(s):
        return s, False
    fixed = ftfy.fix_encoding(s)
    return fixed, fixed != s


def luhn_ok(digits: str) -> bool:
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        alt = not alt
    return total % 10 == 0


def find_card_numbers(s: str) -> list[tuple[int, int]]:
    """Spans of likely payment card numbers (13-19 digits passing the Luhn check)."""
    spans = []
    for m in CARD_RE.finditer(s or ""):
        digits = re.sub(r"\D", "", m.group(0))
        if 13 <= len(digits) <= 19 and luhn_ok(digits) and len(set(digits)) > 1:
            spans.append(m.span())
    return spans


def redact_cards(s: str) -> str:
    out, last = [], 0
    for a, b in find_card_numbers(s):
        digits = re.sub(r"\D", "", s[a:b])
        out.append(s[last:a])
        out.append("[card number removed - ends " + digits[-4:] + "]")
        last = b
    out.append(s[last:])
    return "".join(out)


def neutralise_formula(value: str) -> tuple[str, bool]:
    """Stop a cell being run as a formula when opened in a spreadsheet (CSV injection)."""
    if value and value[0] in "=+-@\t\r":
        return "'" + value, True
    return value, False
