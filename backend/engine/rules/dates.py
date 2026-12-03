"""Dates are plain calendar dates (no time, no timezone) - this avoids the BST off-by-one-day bug."""
from __future__ import annotations

import datetime as dt
import re
from functools import lru_cache

from ..cache import CACHE_ENTRIES

RULE_EXCEL = "DATE.EXCEL_NUMBER@1"
RULE_ISO = "DATE.ISO@1"

EXCEL_EPOCH = dt.date(1899, 12, 30)
ISO_RE = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$")
NUM_RE = re.compile(r"^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$")
SERIAL_RE = re.compile(r"^(\d{5})(?:\.0+)?$")
MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct",
                                      "nov", "dec"], 1)}
TEXT1_RE = re.compile(r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$")
TEXT2_RE = re.compile(r"^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$")
NULLS = {"", "n/a", "na", "none", "-", "tbc", "unknown", "null", "0", "00/00/0000"}


def _month(name: str) -> int | None:
    n = name.casefold()
    if n == "sept":
        n = "sep"
    return MONTHS.get(n[:3]) if (n[:3] in MONTHS and (len(n) == 3 or n.startswith(
        ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
         "november", "december"][MONTHS[n[:3]] - 1][:len(n)]))) else None


def date_order_evidence(raw: str) -> str | None:
    """'dmy' if the value proves day-first, 'mdy' if it proves month-first, 'ambiguous' if d/m numeric
    but unprovable, None if not a d/m/y numeric date."""
    m = NUM_RE.match((raw or "").strip())
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2))
    if a > 12 and b <= 12:
        return "dmy"
    if b > 12 and a <= 12:
        return "mdy"
    if a <= 12 and b <= 12:
        return "ambiguous" if a != b else None
    return None


@lru_cache(maxsize=CACHE_ENTRIES)
def parse_date(raw: str, order: str = "dmy", placeholders: tuple = ()) -> tuple:
    """Returns (iso_date | None, changes, problem_code | None)."""
    s = (raw or "").strip()
    if s.casefold() in NULLS:
        return None, (), None
    changes = []
    d = None
    m = ISO_RE.match(s)
    if m:
        try:
            d = dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None, (), "DATE_UNREADABLE"
    elif serial := SERIAL_RE.match(s):
        n = int(serial.group(1))
        if not 1 <= n <= 2958465:
            return None, (), "DATE_UNREADABLE"
        d = EXCEL_EPOCH + dt.timedelta(days=n)
        changes.append(RULE_EXCEL)
    elif m := NUM_RE.match(s):
        a, b, y = int(m.group(1)), int(m.group(2)), m.group(3)
        if len(y) == 2:
            return None, (), "DATE_TWO_DIGIT_YEAR"
        day, month = (a, b) if order == "dmy" else (b, a)
        if month > 12 and day <= 12:
            return None, (), "DATE_CONFLICTS_WITH_FILE_FORMAT"
        try:
            d = dt.date(int(y), month, day)
        except ValueError:
            return None, (), "DATE_UNREADABLE"
    elif (m1 := TEXT1_RE.match(s)) or (m2 := TEXT2_RE.match(s)):
        if m1:
            day, mon, year = int(m1.group(1)), _month(m1.group(2)), int(m1.group(3))
        else:
            if m2 is None:  # can't happen: we only get here when TEXT2 matched
                return None, (), "DATE_UNREADABLE"
            mon, day, year = _month(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        if not mon:
            return None, (), "DATE_UNREADABLE"
        try:
            d = dt.date(year, mon, day)
        except ValueError:
            return None, (), "DATE_UNREADABLE"
    else:
        return None, (), "DATE_UNREADABLE"
    iso = d.isoformat()
    if iso in placeholders:
        return None, (), "DATE_PLACEHOLDER"
    if not changes:
        changes.append(RULE_ISO)
    return iso, tuple(changes), None
