"""UK postcodes: format validation and normalisation. (Existence checks against the ONS Postcode
Directory can be plugged in via `existence_check` - not bundled.)"""
from __future__ import annotations

import re

RULE_FORMAT = "POSTCODE.FORMAT@1"
RULE_MOVED = "POSTCODE.MOVED@1"

_OUTWARD = (r"(?:[A-PR-UWYZ][0-9][0-9]?|[A-PR-UWYZ][A-HK-Y][0-9][0-9]?"
            r"|[A-PR-UWYZ][0-9][A-HJKPSTUW]|[A-PR-UWYZ][A-HK-Y][0-9][ABEHMNPRVWXY])")
_INWARD = r"[0-9][ABD-HJLNP-UW-Z]{2}"
FULL_RE = re.compile(rf"^({_OUTWARD}|GIR)\s*({_INWARD}|0AA)$", re.IGNORECASE)
FIND_RE = re.compile(rf"(?<![A-Z0-9])({_OUTWARD})\s?({_INWARD})(?![A-Z0-9])", re.IGNORECASE)


def normalise_postcode(raw: str) -> str | None:
    s = " ".join((raw or "").split())
    m = FULL_RE.match(s)
    if not m:
        return None
    return f"{m.group(1).upper()} {m.group(2).upper()}"


def extract_postcode(text: str) -> tuple[str | None, str]:
    """Find exactly one postcode in a piece of address text. Returns (postcode, remaining text)."""
    if not text:
        return None, text
    found = list(FIND_RE.finditer(text))
    if len(found) != 1:
        return None, text
    m = found[0]
    rest = (text[:m.start()] + text[m.end():]).strip(" ,")
    return f"{m.group(1).upper()} {m.group(2).upper()}", rest
