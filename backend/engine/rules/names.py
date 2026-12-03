"""
Name parsing. A contact can hold more than one person.

Principle: only fill a value we can prove. Anything uncertain becomes a blocking issue.
Name-frequency lists are used ONLY to detect contradictions, never to swap names on their own.
"""
from __future__ import annotations

import re
from functools import lru_cache

from ..cache import CACHE_ENTRIES
from ..config import name_lists

RULE_RECASE = "NAME.RECASE@1"
RULE_TITLE = "NAME.TITLE@1"
RULE_COMMA = "NAME.COMMA_SURNAME_FIRST@1"
RULE_COUPLE = "NAME.COUPLE_SPLIT@1"
RULE_FILE_ORDER = "NAME.FILE_ORDER_SURNAME_FIRST@1"
RULE_COLUMNS_SWAPPED = "NAME.COLUMNS_SWAPPED@1"

TITLES = {
    "mr": "Mr", "mrs": "Mrs", "miss": "Miss", "ms": "Ms", "mx": "Mx", "dr": "Dr", "doctor": "Dr",
    "rev": "Rev", "revd": "Revd", "reverend": "Rev", "prof": "Prof", "professor": "Prof", "sir": "Sir",
    "dame": "Dame", "lady": "Lady", "lord": "Lord", "capt": "Capt", "captain": "Capt", "major": "Major",
    "maj": "Major", "col": "Col", "colonel": "Col", "lt": "Lt", "cllr": "Cllr", "councillor": "Cllr",
    "fr": "Fr", "father": "Fr", "master": "Master", "hon": "Hon",
}
SUFFIXES = {
    "jr": "Jr", "jnr": "Jnr", "junior": "Jnr", "sr": "Sr", "snr": "Snr", "senior": "Snr", "ii": "II",
    "iii": "III", "iv": "IV", "obe": "OBE", "mbe": "MBE", "cbe": "CBE", "kbe": "KBE", "dbe": "DBE",
    "bem": "BEM", "qc": "QC", "kc": "KC", "jp": "JP", "mp": "MP", "phd": "PhD", "esq": "Esq",
}
PARTICLES = {"van", "von", "der", "den", "de", "del", "della", "di", "da", "du", "la", "le", "ó", "ap",
             "ab", "bin", "binti", "al", "el", "ter", "ten", "dos", "das", "st", "st."}
PARTICLE_CASE = {"ó": "Ó", "st": "St", "st.": "St."}
# Strong: legal/structural words - definitely an organisation
ORG_STRONG = {"ltd", "limited", "llp", "plc", "inc", "llc", "cic", "trust", "trustees", "trustee",
              "partnership", "corporation", "corp", "council", "association", "society", "charity",
              "foundation", "university", "college", "school", "church", "solicitors"}
# Weak: often a business, but also real surnames (Homes, Bank...) - ask a human
ORG_WEAK = {"estates", "lettings", "letting", "properties", "property", "holdings", "housing", "group",
            "company", "management", "investments", "services", "developments", "homes", "rentals",
            "assets", "capital", "ventures", "enterprises", "agency", "bank"}
JUNK_VALUES = {
    "occupier", "the occupier", "occupiers", "tbc", "tba", "tbd", "unknown", "n/a", "na", "none", "null",
    "nil", "test", "testing", "dummy", "sample", "tenant", "tenants", "the tenant", "the tenants",
    "landlord", "the landlord", "vendor", "applicant", "resident", "the resident", "residents",
    "owner", "the owner", "homeowner", "householder", "no name", "noname", "not known", "x", "xx", "xxx",
    "-", "--", ".", "?", "??", "asdf", "abc", "a", "deleted", "do not use", "dnu",
}
JUNK_TOKENS = {"test", "testing", "dummy", "x", "xxx", "asdf", "deleted"}
EXECUTOR_RE = re.compile(r"\b(exors?|executors?|executrix|executrices|personal representatives?|"
                         r"estate of|the late)\b", re.IGNORECASE)
PARTY_SPLIT_RE = re.compile(r"\s*(?:&|\+|\band\b)\s*", re.IGNORECASE)
INITIALS_RE = re.compile(r"^(?:[A-Za-z]\.){1,3}$|^[A-Za-z]$")
LETTER_RE = re.compile(r"[^\W\d_]")


def _key(token: str) -> str:
    return token.strip(".,").casefold()


def _is_title(token: str) -> bool:
    return _key(token) in TITLES


def _is_suffix(token: str) -> bool:
    return _key(token) in SUFFIXES


def _is_initial(token: str) -> bool:
    return bool(INITIALS_RE.match(token.strip(",")))


def _initial_letters(token: str) -> str:
    return "".join(c for c in token if c.isalpha()).upper()


def _forename_only(t: str) -> bool:
    fn, sn = name_lists()
    k = _key(t)
    return k in fn and k not in sn


def _surname_only(t: str) -> bool:
    fn, sn = name_lists()
    k = _key(t)
    return k in sn and k not in fn


def _cap_word(w: str) -> str:
    if not w:
        return w
    return w[0].upper() + w[1:].lower()


def recase_token(token: str, *, particle_ok: bool = True) -> str:
    """Give an ALL-CAPS or all-lower-case token normal capitals. Mac- is deliberately NOT special-cased
    (Macey, Mack, Mackenzie would be wrong)."""
    k = token.casefold()
    if particle_ok and k in PARTICLES:
        return PARTICLE_CASE.get(k, k)
    parts = token.split("-")
    out = []
    for part in parts:
        p = part.lower()
        if p.startswith("mc") and len(p) > 2:
            out.append("Mc" + _cap_word(p[2:]))
        elif len(p) > 2 and p[1] == "'" and p[0] in "od":
            out.append(p[0].upper() + "'" + _cap_word(p[2:]))
        else:
            out.append(_cap_word(p))
    return "-".join(out)


def _needs_recase(s: str) -> bool:
    letters = LETTER_RE.findall(s)
    if len(letters) < 2:
        return False
    joined = "".join(letters)
    return joined.isupper() or joined.islower()


def _person(title=None, first=None, middle=None, initials=None, last=None, suffix=None) -> dict:
    return {"title": title, "first_name": first, "middle_names": middle, "initials": initials,
            "last_name": last, "suffix": suffix}


class _Party:
    __slots__ = ("suffixes", "titles", "tokens")

    def __init__(self, titles, tokens, suffixes):
        self.titles, self.tokens, self.suffixes = titles, tokens, suffixes

    @property
    def title(self):
        return " ".join(TITLES[_key(t)] for t in self.titles) or None

    @property
    def suffix(self):
        return " ".join(SUFFIXES[_key(t)] for t in self.suffixes) or None


def _split_party(text: str) -> _Party:
    tokens = [t for t in text.replace(",", " ").split() if t]
    titles: list[str] = []
    suffixes: list[str] = []
    while tokens and _is_title(tokens[0]):
        titles.append(tokens.pop(0))
    while len(tokens) > 1 and _is_suffix(tokens[-1]):
        suffixes.insert(0, tokens.pop())
    return _Party(titles, tokens, suffixes)


BASIC_TITLES = {"Mr", "Mrs", "Miss", "Ms", "Mx", "Master"}


def _titles_ok(p: _Party) -> bool:
    """'Rev Dr' is fine; 'Mr Mr' or 'Mr Mrs' (a missing '&') is not."""
    ts = [TITLES[_key(t)] for t in p.titles]
    return len(ts) == len(set(ts)) and sum(t in BASIC_TITLES for t in ts) <= 1


def _surname_group_start(tokens: list[str]) -> int:
    """Index where the surname starts: last token plus any particles before it (keeping >=1 given token)."""
    i = len(tokens) - 1
    while i - 1 >= 1 and _key(tokens[i - 1]) in PARTICLES:
        i -= 1
    return i


def _caps_token(t: str) -> bool:
    letters = "".join(LETTER_RE.findall(t))
    return len(letters) > 1 and letters.isupper() and not _is_initial(t)


def _fix(t: str, recase: bool, particle_ok: bool = False) -> str:
    """Recase when the whole name is ALL CAPS / all lower, or when this word on its own is ALL CAPS."""
    return recase_token(t, particle_ok=particle_ok) if (recase or _caps_token(t)) else t


def _given(tokens: list[str], recase: bool) -> tuple[str | None, str | None, str | None]:
    """Split given-name tokens into (first, middle, initials)."""
    if not tokens:
        return None, None, None
    def fix(t: str) -> str:
        return _fix(t, recase)

    initials, first, middle = [], None, []
    for t in tokens:
        if first is None and _is_initial(t):
            initials.append(_initial_letters(t))
        elif first is None:
            first = fix(t)
        else:
            middle.append(fix(t) if not _is_initial(t) else t.upper())
    return first, (" ".join(middle) or None), ("".join(initials) or None)


def _join_surname(tokens: list[str], recase: bool) -> str:
    return " ".join(_fix(t, recase, particle_ok=(i < len(tokens) - 1)) for i, t in enumerate(tokens))


def _order_contradiction(tokens: list[str], original_tokens: list[str]) -> bool:
    """True if a first-name-first reading is contradicted (e.g. 'Taylor Grace', 'SMITH John')."""
    if len(tokens) < 2 or any(_key(t) in PARTICLES for t in tokens):
        return False
    t0, t1 = original_tokens[0], original_tokens[1]
    letters0 = "".join(LETTER_RE.findall(t0))
    letters_rest = "".join(LETTER_RE.findall("".join(original_tokens[1:])))
    caps_signal = (len(letters0) > 1 and letters0.isupper() and not _is_initial(t0) and letters_rest
                   and not letters_rest.isupper())
    dict_signal = _surname_only(t0) and (_forename_only(t1) or (_key(t1) in name_lists()[0]))
    return bool(caps_signal or dict_signal)


def _blocked(code: str, ctype: str = "unknown", **data) -> dict:
    return {"contact_type": ctype, "people": [], "organisation_name": None, "addressee": None,
            "salutation": None, "changes": [], "issues": [(code, data)]}


def _salutation(people: list[dict]) -> str | None:
    if not people:
        return None
    lasts = {p["last_name"] for p in people}
    if all(p["title"] for p in people) and all(p["last_name"] for p in people):
        if len(lasts) == 1:
            return " & ".join(p["title"] for p in people) + " " + people[0]["last_name"]
        return " & ".join(f'{p["title"]} {p["last_name"]}' for p in people)
    if all(p["first_name"] for p in people):
        return " & ".join(p["first_name"] for p in people)
    p = people[0]
    if len(people) == 1 and p["last_name"]:
        return " ".join(x for x in [p["title"], p["first_name"] if not p["title"] else None, p["last_name"]] if x)
    return None


def _addressee_person(p: dict) -> str:
    given = p["first_name"] or p["initials"]
    parts = [p["title"], given, p["middle_names"], p["last_name"], p["suffix"]]
    return " ".join(x for x in parts if x)


@lru_cache(maxsize=CACHE_ENTRIES)
def parse_full_name(raw: str, order: str = "first_first") -> dict:
    """Parse a full-name string. `order` is the file convention: first_first | last_first.
    Returns a dict: contact_type, people, organisation_name, addressee, salutation, changes, issues.
    The result is cached and MUST NOT be mutated by callers."""
    s = " ".join((raw or "").split())
    if not s:
        return _blocked("NAME_MISSING")

    k = s.casefold().strip(" .")
    tokens_k = [t.strip(".,") for t in k.split()]
    if (k in JUNK_VALUES or "@" in s or sum(c.isdigit() for c in s) >= 5
            or (tokens_k and all(t in JUNK_TOKENS for t in tokens_k)) or not LETTER_RE.search(s)):
        return _blocked("NAME_JUNK")

    recase = _needs_recase(s)
    changes = []
    if recase or any(_caps_token(t) and not _is_title(t) and not _is_suffix(t) for t in s.split()):
        changes.append(RULE_RECASE)

    def clean_display(text: str) -> str:
        if not recase and not any(_caps_token(t) for t in text.split()):
            return text
        out = []
        for i, t in enumerate(text.split()):
            if _is_title(t):
                out.append(TITLES[_key(t)])
            elif _is_suffix(t) and i > 0:
                out.append(SUFFIXES[_key(t)])
            elif _is_initial(t):
                out.append(t.upper())
            elif t in {"&", "+"} or t.casefold() == "and":
                out.append("&" if t != "+" else "+")
            else:
                out.append(recase_token(t, particle_ok=i > 0))
        return " ".join(out)

    if EXECUTOR_RE.search(s):
        return {**_blocked("NAME_EXECUTORS", "executors"), "addressee": clean_display(s), "changes": changes}

    words = {w.strip(".,()").casefold() for w in s.split()}
    if words & ORG_STRONG or re.search(r"&\s*co\.?$", s, re.IGNORECASE):
        return {"contact_type": "organisation", "people": [], "organisation_name": s,
                "addressee": s, "salutation": None, "changes": [], "issues": []}
    if words & ORG_WEAK:
        return {**_blocked("NAME_POSSIBLE_ORGANISATION"), "changes": changes}

    # ---- comma: "Smith, John" ----
    if "," in s:
        if s.count(",") > 1 or PARTY_SPLIT_RE.search(s):
            return _blocked("NAME_UNPARSED")
        left, right = (x.strip() for x in s.split(",", 1))
        rp = _split_party(right)
        if not _titles_ok(rp):
            return _blocked("NAME_UNPARSED")
        lp_tokens = left.split()
        if not lp_tokens or (not rp.tokens and not rp.titles):
            return _blocked("NAME_UNPARSED")
        if any(_is_title(t) for t in lp_tokens):
            return _blocked("NAME_UNPARSED")
        first, middle, initials = _given(rp.tokens, recase)
        person = _person(rp.title, first, middle, initials, _join_surname(lp_tokens, recase), rp.suffix)
        if any(t != TITLES[_key(t)] for t in rp.titles):
            changes.append(RULE_TITLE)
        changes.append(RULE_COMMA)
        return {"contact_type": "person", "people": [person], "organisation_name": None,
                "addressee": _addressee_person(person), "salutation": _salutation([person]),
                "changes": changes, "issues": []}

    parts = [p for p in PARTY_SPLIT_RE.split(s)]
    if any(not p.strip() for p in parts) and len(parts) > 1:
        # "Mr &" or "& Mrs Smith"
        if all(not p.strip() or all(_is_title(t) for t in p.split()) for p in parts):
            return _blocked("NAME_TITLES_ONLY")
        return _blocked("NAME_UNPARSED")
    if len(parts) > 2:
        return _blocked("NAME_TOO_MANY_PEOPLE")

    parties = [_split_party(p) for p in parts]
    if not all(_titles_ok(p) for p in parties):
        return _blocked("NAME_UNPARSED")
    title_changed = any(t != TITLES[_key(t)] for p in parties for t in p.titles)
    if title_changed:
        changes.append(RULE_TITLE)

    # ---- single person ----
    if len(parties) == 1:
        p = parties[0]
        toks = p.tokens
        if not toks:
            return _blocked("NAME_TITLES_ONLY") if p.titles else _blocked("NAME_UNPARSED")
        if len(toks) == 1:
            if _is_initial(toks[0]):
                return _blocked("NAME_UNPARSED")
            if not p.titles:
                return _blocked("NAME_SINGLE_WORD", word=toks[0])
            person = _person(p.title, None, None, None, _join_surname(toks, recase), p.suffix)
        else:
            if all(_is_initial(t) for t in toks):
                return _blocked("NAME_UNPARSED")
            if order == "last_first":
                # file confirmed surname-first: "Smith John" -> John Smith
                if _forename_only(toks[0]) and _surname_only(toks[-1]):
                    return _blocked("NAME_ORDER_UNCLEAR", tokens=toks)
                last = _join_surname([toks[0]], recase)
                first, middle, initials = _given(toks[1:], recase)
                changes.append(RULE_FILE_ORDER)
            else:
                if _order_contradiction(toks, toks):
                    return _blocked("NAME_ORDER_UNCLEAR", tokens=toks)
                g = _surname_group_start(toks)
                if _is_initial(toks[-1]):
                    return _blocked("NAME_UNPARSED")
                last = _join_surname(toks[g:], recase)
                first, middle, initials = _given(toks[:g], recase)
            person = _person(p.title, first, middle, initials, last, p.suffix)
        return {"contact_type": "person", "people": [person], "organisation_name": None,
                "addressee": _addressee_person(person), "salutation": _salutation([person]),
                "changes": changes, "issues": []}

    # ---- two people ----
    p1, p2 = parties
    issues: list[tuple[str, dict]] = []
    if not p2.tokens:
        if not p1.tokens:
            return _blocked("NAME_TITLES_ONLY")
        return _blocked("NAME_UNPARSED")
    if order == "last_first":
        return _blocked("NAME_UNPARSED")
    if len(p2.tokens) == 1 and not p2.titles:
        # "John & Jane" - no surname we can rely on
        return _blocked("NAME_UNPARSED")
    if _order_contradiction(p2.tokens, p2.tokens) and len(p2.tokens) >= 2:
        return _blocked("NAME_UNPARSED")
    if len(p2.tokens) == 1:
        if _is_initial(p2.tokens[0]):
            return _blocked("NAME_UNPARSED")
        shared_last_tokens, p2_given = p2.tokens, []
    else:
        g = _surname_group_start(p2.tokens)
        if _is_initial(p2.tokens[-1]):
            return _blocked("NAME_UNPARSED")
        shared_last_tokens, p2_given = p2.tokens[g:], p2.tokens[:g]
    shared_last = _join_surname(shared_last_tokens, recase)

    people = []
    if not p1.tokens:
        if not p1.titles:
            return _blocked("NAME_UNPARSED")
        if p2_given:
            # "Mr & Mrs J Smith": we can't prove whose initial/first name it is
            issues.append(("NAME_INITIAL_UNASSIGNED", {}))
            people.append(_person(p1.title, None, None, None, shared_last, p1.suffix))
            people.append(_person(p2.title, None, None, None, shared_last, p2.suffix))
        else:
            people.append(_person(p1.title, None, None, None, shared_last, p1.suffix))
            people.append(_person(p2.title, None, None, None, shared_last, p2.suffix))
    else:
        if len(p1.tokens) == 1 or all(_is_initial(t) for t in p1.tokens):
            # "John & Jane Brown", "Dr A & Mr B Jones": first person shares the surname
            f1, m1, i1 = _given(p1.tokens, recase)
            people.append(_person(p1.title, f1, m1, i1, shared_last, p1.suffix))
        else:
            # "John Smith & Jane Doe": first person has their own surname...
            if _is_initial(p1.tokens[-1]) or _forename_only(p1.tokens[-1]):
                # ..unless their last word looks like a first name ("Mary Ann & John Smith")
                return _blocked("NAME_UNPARSED")
            if _order_contradiction(p1.tokens, p1.tokens):
                return _blocked("NAME_UNPARSED")
            g1 = _surname_group_start(p1.tokens)
            f1, m1, i1 = _given(p1.tokens[:g1], recase)
            people.append(_person(p1.title, f1, m1, i1, _join_surname(p1.tokens[g1:], recase), p1.suffix))
        f2, m2, i2 = _given(p2_given, recase)
        people.append(_person(p2.title, f2, m2, i2, shared_last, p2.suffix))

    changes.append(RULE_COUPLE)
    addressee = clean_display(s)
    return {"contact_type": "household", "people": people, "organisation_name": None,
            "addressee": addressee, "salutation": _salutation(people) if not issues else
            (" & ".join(p["title"] for p in people) + " " + shared_last if all(p["title"] for p in people) else None),
            "changes": changes, "issues": issues}


def parse_name_columns(title: str, first: str, last: str, swapped: bool, order: str = "first_first") -> dict:
    """Separate title / first name / surname columns."""
    title, first, last = (" ".join((x or "").split()) for x in (title, first, last))
    if swapped:
        first, last = last, first
    if not first and not last:
        if title:
            return _blocked("NAME_TITLES_ONLY")
        return _blocked("NAME_MISSING")
    combined = " ".join(x for x in [title, first, last] if x)
    if PARTY_SPLIT_RE.search(title) or PARTY_SPLIT_RE.search(first) or PARTY_SPLIT_RE.search(last) or "," in combined:
        r = parse_full_name(combined, order)
        return r
    r = parse_full_name(combined, "first_first")
    if r["issues"] and r["issues"][0][0] in {"NAME_JUNK", "NAME_EXECUTORS", "NAME_POSSIBLE_ORGANISATION"}:
        return r
    if r["contact_type"] == "organisation":
        return r
    # Structure is given by the columns: trust it, but check for a contradiction
    recase = _needs_recase(combined)
    first_tokens, last_tokens = first.split(), last.split()
    if (len(first_tokens) == 1 and len(last_tokens) == 1
            and _surname_only(first_tokens[0]) and _forename_only(last_tokens[0])):
        return _blocked("NAME_ORDER_UNCLEAR", tokens=[first_tokens[0], last_tokens[0]])
    t = None
    changes = [RULE_RECASE] if recase else []
    if title:
        if not all(_is_title(x) for x in title.split()):
            return _blocked("NAME_UNPARSED")
        t = " ".join(TITLES[_key(x)] for x in title.split())
        if t != title:
            changes.append(RULE_TITLE)
    if swapped:
        changes.append(RULE_COLUMNS_SWAPPED)
    f, m, i = _given(first_tokens, recase)
    suffix = None
    if len(last_tokens) > 1 and _is_suffix(last_tokens[-1]):
        suffix = SUFFIXES[_key(last_tokens.pop())]
    person = _person(t, f, m, i, _join_surname(last_tokens, recase) if last_tokens else None, suffix)
    if not person["last_name"] and not t:
        return _blocked("NAME_SINGLE_WORD", word=first)
    return {"contact_type": "person", "people": [person], "organisation_name": None,
            "addressee": _addressee_person(person), "salutation": _salutation([person]),
            "changes": changes, "issues": []}


def name_order_evidence(raw: str) -> str | None:
    """For file profiling: 'ff' (first-name-first), 'lf' (surname-first) or None (no evidence)."""
    s = " ".join((raw or "").split())
    if not s or "," in s or "&" in s or " and " in s.casefold():
        return None
    p = _split_party(s)
    t = p.tokens
    if len(t) != 2:
        return None
    if _forename_only(t[0]) and _surname_only(t[1]):
        return "ff"
    if _surname_only(t[0]) and _forename_only(t[1]):
        return "lf"
    return None


def name_kind_counts(raw: str) -> tuple[int, int]:
    """(is forename-only, is surname-only) for a single-word value. Used to spot swapped columns."""
    t = (raw or "").strip()
    if not t or " " in t:
        return 0, 0
    return int(_forename_only(t)), int(_surname_only(t))


# ---- applying decisions ----
def resolve_order(tokens: list[str], decision: str) -> dict:
    """Re-parse a NAME_ORDER_UNCLEAR name after a human decided the order."""
    raw = " ".join(tokens)
    recase = _needs_recase(raw)
    p = _split_party(raw)
    toks = p.tokens
    if decision == "surname_first":
        last = _join_surname([toks[0]], recase)
        first, middle, initials = _given(toks[1:], recase)
    else:
        g = _surname_group_start(toks)
        last = _join_surname(toks[g:], recase)
        first, middle, initials = _given(toks[:g], recase)
    person = _person(p.title, first, middle, initials, last, p.suffix)
    return {"contact_type": "person", "people": [person], "organisation_name": None,
            "addressee": _addressee_person(person), "salutation": _salutation([person]),
            "changes": [RULE_RECASE] if recase else [], "issues": []}


def resolve_single_word(raw: str, decision: str) -> dict:
    word = " ".join(raw.split())
    recase = _needs_recase(word)
    w = recase_token(word, particle_ok=False) if recase else word
    person = _person(None, w if decision == "use_as_first_name" else None, None, None,
                     w if decision == "use_as_surname" else None, None)
    return {"contact_type": "person", "people": [person], "organisation_name": None,
            "addressee": w, "salutation": w if decision == "use_as_first_name" else None,
            "changes": [], "issues": []}


def resolve_as_person(raw: str) -> dict:
    """NAME_POSSIBLE_ORGANISATION -> human says it's a person: parse ignoring the business-word check."""
    s = " ".join(raw.split())
    p = _split_party(s)
    if len(p.tokens) < 1 or PARTY_SPLIT_RE.search(s):
        return _blocked("NAME_UNPARSED")
    recase = _needs_recase(s)
    if len(p.tokens) == 1:
        if not p.titles:
            return _blocked("NAME_SINGLE_WORD", word=p.tokens[0])
        person = _person(p.title, None, None, None, _join_surname(p.tokens, recase), p.suffix)
    else:
        g = _surname_group_start(p.tokens)
        f, m, i = _given(p.tokens[:g], recase)
        person = _person(p.title, f, m, i, _join_surname(p.tokens[g:], recase), p.suffix)
    return {"contact_type": "person", "people": [person], "organisation_name": None,
            "addressee": _addressee_person(person), "salutation": _salutation([person]),
            "changes": [], "issues": []}
