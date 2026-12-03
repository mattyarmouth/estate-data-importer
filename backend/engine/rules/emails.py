"""Email addresses: validate, split multiples, lower-case the domain. Typos are suggested, never auto-fixed."""
from __future__ import annotations

import re
from functools import lru_cache

from ..cache import CACHE_ENTRIES

RULE_SPLIT = "EMAIL.SPLIT@1"
RULE_LOWER = "EMAIL.LOWERCASE_DOMAIN@1"

EMAIL_RE = re.compile(
    r"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
    r"@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$")
NULLS = {"", "n/a", "na", "none", "nil", "-", "tbc", "unknown", "no email", "noemail", "x", "."}
TYPOS = {
    "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com",
    "gmal.com": "gmail.com", "gnail.com": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com",
    "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com", "hotmail.con": "hotmail.com",
    "hotmial.co.uk": "hotmail.co.uk", "hotmail.co": "hotmail.co.uk", "hotmal.co.uk": "hotmail.co.uk",
    "yahooo.com": "yahoo.com", "yaho.com": "yahoo.com", "yahoo.co": "yahoo.co.uk", "yahoo.couk": "yahoo.co.uk",
    "outlok.com": "outlook.com", "outloo.com": "outlook.com", "outlook.con": "outlook.com",
    "btinternet.co": "btinternet.com", "btinternt.com": "btinternet.com", "btinterent.com": "btinternet.com",
    "iclould.com": "icloud.com", "icloud.co": "icloud.com", "live.co": "live.co.uk", "sky.co": "sky.com",
}


@lru_cache(maxsize=CACHE_ENTRIES)
def parse_email_cell(raw: str) -> tuple:
    """Returns (valid_emails, changes, problems, typo_suggestions)
    problems: tuple of raw invalid parts; typo_suggestions: tuple of (email, suggested)."""
    s = (raw or "").strip()
    if s.casefold() in NULLS:
        return (), (), (), ()
    parts: list[str] = []
    for chunk in re.split(r"[;,]", s):
        chunk = chunk.strip()
        if not chunk:
            continue
        if chunk.count("@") > 1 and re.search(r"\s", chunk):
            parts.extend(p for p in chunk.split() if p)
        else:
            parts.append(chunk)
    changes, valid, problems, typos = [], [], [], []
    if len(parts) > 1:
        changes.append(RULE_SPLIT)
    for p in parts:
        p = p.strip().strip("<>").strip()
        if p.casefold().startswith("mailto:"):
            p = p[7:]
        if not EMAIL_RE.match(p) or ".." in p or len(p) > 254 or len(p.split("@")[0]) > 64:
            problems.append(p)
            continue
        local, domain = p.rsplit("@", 1)
        if domain != domain.lower():
            changes.append(RULE_LOWER)
        domain = domain.lower()
        email = f"{local}@{domain}"
        if domain in TYPOS:
            typos.append((email, f"{local}@{TYPOS[domain]}"))
        if email not in valid:
            valid.append(email)
    return tuple(valid), tuple(dict.fromkeys(changes)), tuple(problems), tuple(typos)
