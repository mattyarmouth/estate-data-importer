"""Promo / demo data: a tidy-ish export from a fictional agency, Harbour & Hale Lettings.

Unlike agency_contacts_export.csv (which plants every edge case for testing), this looks like a real customer file:
mostly clean, with the everyday mess our rules fix on their own and a handful of judgement calls for the AI check.
Run: python generate_promo_sample.py  ->  harbour_hale_contacts.csv
"""
import csv, datetime as dt, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from generate_sample_data import Gen, FIRST_M, FIRST_F, SURNAMES, dmy

g = Gen(2025)
r = g.r
HEAD = ["Ref", "Title", "Forename", "Surname", "Company", "Mobile", "Home Phone", "E-mail", "Address 1", "Address 2",
        "City", "Post Code", "Type", "Date Added", "Comments"]
N = 1200
mob = iter(r.sample(range(1000), 1000)); land = iter(r.sample(range(1000), 1000))
rows = []
for i in range(1, N + 1):
    male = r.random() < 0.5
    first = r.choice(FIRST_M if male else FIRST_F); last = r.choice(SURNAMES)
    a1, a2, town, county, pc = g.address()
    d = g.date_between(dt.date(2014, 1, 1), dt.date(2025, 11, 30))
    m = next(mob, None) if r.random() < 0.8 else None
    rows.append({"Ref": f"HH{i:05d}", "Title": ("Mr" if male else r.choice(["Mrs", "Miss", "Ms"])) if r.random() < .9 else "",
                 "Forename": first, "Surname": last, "Company": "",
                 "Mobile": f"07700 900{m:03d}" if m is not None else "",
                 "Home Phone": f"01632 960{next(land, 0):03d}" if r.random() < 0.15 else "",
                 "E-mail": f"{first.lower()}.{last.lower()}{i}@{r.choice(['example.co.uk', 'example.com', 'example.org'])}" if r.random() < 0.85 else "",
                 "Address 1": a1, "Address 2": a2, "City": town, "Post Code": pc,
                 "Type": r.choice(["Tenant", "Tenant", "Landlord", "Applicant", "Vendor", "Buyer"]),
                 "Date Added": dmy(d), "Comments": ""})

# Everyday mess our rules fix with certainty
rule_fixes = [
    {"Title": "MR", "Forename": "DANIEL", "Surname": "O'BRIEN"},
    {"Title": "MRS", "Forename": "KATHERINE", "Surname": "MACLEOD"},
    {"Title": "mrs", "Forename": "sarah", "Surname": "mcdonald"},
    {"Title": "", "Forename": "james", "Surname": "fitzgerald"},
    {"Title": "Mr & Mrs", "Forename": "", "Surname": "Patel"},
    {"Title": "Mr & Mrs", "Forename": "R", "Surname": "Chapman"},
    {"Title": "", "Forename": "Tom & Lucy", "Surname": "Harrington"},
    {"Title": "Dr", "Forename": "Siân", "Surname": "Llywelyn-Evans"},
    {"Mobile": "7700900321"},
    {"Mobile": "+44 7700 900654"},
    {"Mobile": "07700900987"},
    {"Mobile": "07700 900111 / 01632 960555", "Home Phone": ""},
    {"E-mail": "Oliver.Grant@Example.CO.UK"},
    {"Post Code": "ls1 4ap"},
    {"Post Code": "M11AE"},
    {"Post Code": "", "City": "Bath BA1 2QH"},
    {"Date Added": "44927"},
    {"Comments": "Deposit Â£1,200 received"},
    {"Type": "Let Only Landlord"},
]
# Judgement calls rules can't settle -> the AI check (each has evidence in the email)
ai_calls = [
    {"Title": "", "Forename": "Hughes", "Surname": "Eleanor", "E-mail": "eleanor.hughes@example.co.uk"},
    {"Title": "", "Forename": "Bennett", "Surname": "Callum", "E-mail": "c.bennett@example.co.uk"},
    {"Title": "", "Forename": "Occupier", "Surname": "", "E-mail": "grace.whitfield@example.co.uk"},
    {"Title": "", "Forename": "TBC", "Surname": "", "E-mail": "marcus.reid@example.co.uk"},
    {"Title": "Mrs", "Forename": "", "Surname": "", "E-mail": "anna.kowalski@example.co.uk"},
    {"E-mail": "priya.shah@hotmial.com", "Forename": "Priya", "Surname": "Shah"},
    {"E-mail": "liam.carter@gmial.com", "Forename": "Liam", "Surname": "Carter"},
    {"Type": "Prospective Tenant"},
    {"Type": "Seller"},
    # no evidence: the AI should leave these for a person
    {"Title": "", "Forename": "Morgan", "Surname": "Rhys", "E-mail": ""},
    {"Title": "", "Forename": "Test", "Surname": "", "E-mail": "", "Mobile": "07700 900999"},
]
positions = r.sample(range(len(rows)), len(rule_fixes) + len(ai_calls))
for o, pos in zip(rule_fixes + ai_calls, positions):
    rows[pos].update(o)
# the same person entered twice
a, b = r.sample([i for i in range(len(rows)) if i not in positions], 2)
for p in (a, b):
    rows[p].update({"Title": "Mrs", "Forename": "Helen", "Surname": "Marsh", "E-mail": "helen.marsh@example.co.uk"})

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "harbour_hale_contacts.csv")
with open(out, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=HEAD); w.writeheader(); w.writerows(rows)
print(len(rows), "rows,", len(rule_fixes), "rule fixes,", len(ai_calls), "AI calls ->", out)
