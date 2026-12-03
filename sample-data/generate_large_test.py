"""
Generate a LARGE, realistically messy contacts export for testing the importer at scale.

Unlike generate_sample_data.py (which plants each edge case once), problems here appear at realistic
rates, so a big file has hundreds of things to review, the bulk tools get a proper workout, and only
genuine duplicates are flagged (phone + surname pairs and email addresses are kept unique otherwise).

All people, addresses and emails are fictional. Phone numbers come from Ofcom's ranges reserved for
TV and radio drama, which are never allocated to real people (the importer accepts them in test mode).

Usage:
  python generate_large_test.py                      # 50,000 contacts -> contacts_export_50000.csv
  python generate_large_test.py --contacts 250000    # bigger stress test
  python generate_large_test.py --seed 9 --out ./data
"""
import argparse
import csv
import datetime as dt
import unicodedata
from pathlib import Path

from generate_sample_data import CONTACT_COLS, FIRST_F, FIRST_M, SURNAMES, Gen, dmy, excel_serial

# Ofcom drama ranges: (how to write it, block of 1,000 numbers)
MOBILE = "07700 900{n}"
LANDLINES = ["01632 960{n}", "0113 496 0{n}", "0114 496 0{n}", "0115 496 0{n}", "0116 496 0{n}",
             "0117 496 0{n}", "0118 496 0{n}", "0121 496 0{n}", "0131 496 0{n}", "0141 496 0{n}",
             "0151 496 0{n}", "0161 496 0{n}", "0191 498 0{n}", "020 7946 0{n}", "028 9018 0{n}",
             "029 2018 0{n}"]
DOMAINS = ["example.com", "example.co.uk", "example.org", "example.net"]
TYPO_DOMAINS = ["gmial.com", "hotmial.co.uk", "yaho.co.uk", "outlok.com", "example.con"]
JUNK = ["Occupier", "TBC", "test test", "Unknown", "The Occupier", "xxx", "07700 900555", "DO NOT USE"]
UNKNOWN_TYPES = ["Lead", "Prospect", "Contractor?", "Other", "Web enquiry"]
TYPE_VARIANTS = ["Tenant", "Landlord", "Applicant", "Vendor", "tenant", "LANDLORD", "Buyer", "Owner"]
CARDS = ["4111 1111 1111 1111", "5555 5555 5555 4444", "4000056655665556"]
UNICODE = [("Llŷr", "Pritchard"), ("Seán", "Ó Briain"), ("Zoë", "Brontë"), ("Siân", "Llewellyn"),
           ("Chloé", "Dubois"), ("Łukasz", "Kowalski"), ("Ayşe", "Yılmaz")]


class Large(Gen):
    def __init__(self, seed: int):
        super().__init__(seed)
        self.used_phone_keys: set[tuple[str, str]] = set()
        self.used_emails: set[str] = set()

    def chance(self, p: float) -> bool:
        return self.r.random() < p

    def phone(self, surname_key: str, mobile: bool) -> str:
        """A drama-range number not already used by someone with the same surname (so no false duplicates)."""
        for _ in range(50):
            pattern = MOBILE if mobile else self.r.choice(LANDLINES)
            num = pattern.format(n=f"{self.r.randint(0, 999):03d}")
            key = (num.replace(" ", ""), surname_key)
            if key not in self.used_phone_keys:
                self.used_phone_keys.add(key)
                return num
        return ""

    def email(self, first: str, last: str) -> str:
        # email addresses use plain letters, as real ones almost always do (Chloé -> chloe, Łukasz -> lukasz)
        plain = unicodedata.normalize("NFKD", f"{first}.{last}".replace("ł", "l").replace("Ł", "L").replace("ı", "i"))
        base = "".join(ch for ch in plain if ch.isascii()).lower().replace(" ", "").replace("'", "")
        for _ in range(50):
            e = f"{base}{self.r.randint(1, 9999)}@{self.r.choice(DOMAINS)}"
            if e not in self.used_emails:
                self.used_emails.add(e)
                return e
        return ""

    def contact(self, cid: str) -> dict:
        row = self.filler_contact(cid)
        name, _ctype, (first, last) = self.filler_name()
        if self.chance(0.004):
            first, last = self.r.choice(UNICODE)
            name = f"{self.r.choice(['Mr', 'Ms', 'Mrs'])} {first} {last}"
        row["Fullname"] = name
        surname_key = (last or name).casefold()

        # phones and email (unique enough that only planted duplicates match)
        row["Tel1"] = self.phone(surname_key, mobile=True) if self.chance(0.85) else ""
        row["Tel2"] = self.phone(surname_key, mobile=False) if self.chance(0.35) else ""
        row["Email"] = self.email(first, last) if first and last and self.chance(0.8) else ""

        # ---- names (things that need a person's decision) ----
        r = self.r.random()
        if r < 0.0015:
            row["Fullname"] = self.r.choice(JUNK)
        elif r < 0.0020:
            row["Fullname"] = ""
        elif r < 0.0025:
            row["Fullname"] = self.r.choice(["Mr & Mrs", "Mrs", "Dr"])
        elif r < 0.0035:
            title, initial = self.r.choice(["Mr", "Mrs"]), self.r.choice("ABCDEJMPR")
            row["Fullname"] = f"Exors of the late {title} {initial} {self.r.choice(SURNAMES)}"
        elif r < 0.0060:
            row["Fullname"] = f"MR & MRS {self.r.choice('ABCDEJMPR')} {self.r.choice(SURNAMES).upper()}"
        elif r < 0.0090:
            row["Fullname"] = f"{self.r.choice(SURNAMES)} {self.r.choice(FIRST_M + FIRST_F)}"   # surname first?
        elif r < 0.0110:
            row["Fullname"] = f"{self.r.choice(SURNAMES).upper()} {self.r.choice(FIRST_M + FIRST_F)}"
        elif r < 0.0130:
            row["Fullname"] = name.lower()

        # ---- phones ----
        if row["Tel1"]:
            p = self.r.random()
            if p < 0.002:
                row["Tel1"] = row["Tel1"].replace(" ", "").lstrip("0")                  # leading 0 lost
            elif p < 0.0025:
                row["Tel1"] = "7.7009E+09"                                               # Excel damage
            elif p < 0.006:
                row["Tel1"] = "+44 (0)" + row["Tel1"][1:]
            elif p < 0.008 and row["Tel2"]:
                row["Tel1"], row["Tel2"] = f'{row["Tel1"]} / {row["Tel2"]}', ""           # two in one cell
            elif p < 0.011:
                row["Tel1"] = self.r.choice(["N/A", "none", "-"])

        # ---- emails ----
        if row["Email"]:
            e = self.r.random()
            local = row["Email"].split("@")[0]
            if e < 0.002:
                row["Email"] = f"{local}@{self.r.choice(TYPO_DOMAINS)}"
            elif e < 0.003:
                row["Email"] = self.r.choice(["not given", f"{local} at example.com", "n/a", f"{local}@"])
            elif e < 0.005:
                row["Email"] = f'{row["Email"]}; {self.email(first or "x", last or "y")}'
            elif e < 0.010:
                row["Email"] = row["Email"].upper()

        # ---- postcodes / address ----
        pc = self.r.random()
        if pc < 0.005:
            row["PCode"] = row["PCode"].replace(" ", "").lower()
        elif pc < 0.0055:
            row["PCode"] = self.r.choice(["ABC 123", "TBC", "N/A"])
        elif pc < 0.0065:
            row["Town"], row["PCode"] = row["PCode"], ""                                 # postcode in Town

        # ---- dates ----
        created = self.date_between(dt.date(2008, 1, 1), dt.date(2025, 12, 31))
        d = self.r.random()
        if d < 0.01:
            row["Created"] = excel_serial(created)
        elif d < 0.015:
            row["Created"] = created.isoformat()
        elif d < 0.016:
            row["Created"] = self.r.choice(["01/01/1900", "31/12/2099", "00/00/0000"])
        elif d < 0.0165 and created.day > 12:
            row["Created"] = created.strftime("%m/%d/%Y")                                 # American, unambiguous
        else:
            row["Created"] = dmy(created)

        # ---- contact type ----
        t = self.r.random()
        if t < 0.002:
            row["ContactType"] = self.r.choice(UNKNOWN_TYPES)
        elif t < 0.05:
            row["ContactType"] = self.r.choice(TYPE_VARIANTS)

        # ---- notes ----
        n = self.r.random()
        if n < 0.0005:
            row["Notes"] = f"Paid holding deposit by card {self.r.choice(CARDS)} exp 0{self.r.randint(1, 9)}/27"
        elif n < 0.0015:
            row["Notes"] = self.r.choice(['=HYPERLINK("http://example.com","Click")', "=1+1", "@SUM(A1:A2)"])
        elif n < 0.011:
            row["Notes"] = f"Rent agreed Â£{self.r.randint(6, 25) * 50} pcm"                # mojibake
        elif n < 0.031:
            dog = self.r.choice(["Biscuit", "Max", "Luna"])
            row["Notes"] = f'Prefers calls after {self.r.randint(5, 8)}pm,\nhas a dog called "{dog}"'
        elif n < 0.08:
            row["Notes"] = self.r.choice(["Key holder", "Viewing booked", "Guarantor required", "Pays on time",
                                          "Looking for 2 bed", "Has pets"])
        return row


def build(n: int, seed: int) -> list[list[str]]:
    g = Large(seed)
    rows = [g.contact(f"C-{i:07d}") for i in range(1, n + 1)]
    # genuine duplicates: the same person entered twice under a new ID, written slightly differently
    for i in g.r.sample(range(n), max(1, n // 200)):
        src = rows[i]
        if not src["Email"] or "@" not in src["Email"] or ";" in src["Email"]:
            continue
        dup = dict(src)
        dup["ContactID"] = f"C-{n + 1 + i:07d}"
        dup["Fullname"] = " ".join(w for w in src["Fullname"].split() if w not in ("Mr", "Mrs", "Miss", "Ms"))
        dup["Tel1"] = src["Tel1"].replace(" ", "")
        rows.append(dup)
    # a few reused old-system references
    for i in g.r.sample(range(len(rows)), max(1, n // 5000)):
        rows[i]["ContactID"] = rows[(i + 7) % len(rows)]["ContactID"]
    g.r.shuffle(rows)
    out = [[r[c] for c in CONTACT_COLS] for r in rows]
    # stray blank rows and one repeated heading row, as exports often have
    for _ in range(max(1, n // 5000)):
        out.insert(g.r.randrange(len(out)), [""] * len(CONTACT_COLS))
    out.insert(len(out) // 2, list(CONTACT_COLS))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--contacts", type=int, default=50_000)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--out", default=".")
    a = ap.parse_args()
    rows = build(a.contacts, a.seed)
    path = Path(a.out) / f"contacts_export_{a.contacts}.csv"
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\r\n")
        w.writerow(CONTACT_COLS)
        w.writerows(rows)
    print(f"Wrote {path} ({len(rows):,} lines, {path.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
