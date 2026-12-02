import csv, random, sys, datetime as dt
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from generate_sample_data import Gen, FIRST_M, FIRST_F, SURNAMES, TOWNS, dmy
g = Gen(2026)
r = g.r
HEAD = ["Ref", "Title", "Forename", "Surname", "Company", "Mobile", "Home Phone", "E-mail", "Address 1", "Address 2",
        "City", "Post Code", "Type", "Date Added", "Comments"]
mob = iter(r.sample(range(1000), 1000)); land = iter(r.sample(range(1000), 1000))
rows = []
for i in range(1, 501):
    male = r.random() < 0.5
    first = r.choice(FIRST_M if male else FIRST_F); last = r.choice(SURNAMES)
    title = "Mr" if male else r.choice(["Mrs", "Miss", "Ms"])
    a1, a2, town, county, pc = g.address()
    d = g.date_between(dt.date(2012, 1, 1), dt.date(2025, 12, 31))
    rows.append({"Ref": f"AG{i:05d}", "Title": title if r.random() < 0.85 else "", "Forename": first, "Surname": last,
                 "Company": "", "Mobile": f"07700 900{next(mob):03d}" if r.random() < 0.85 else "",
                 "Home Phone": f"01632 960{next(land):03d}" if r.random() < 0.3 else "",
                 "E-mail": f"{first.lower()}.{last.lower()}{i}@example.co.uk" if r.random() < 0.75 else "",
                 "Address 1": a1, "Address 2": a2, "City": town, "Post Code": pc,
                 "Type": r.choice(["Tenant", "Landlord", "Applicant", "Vendor", "Buyer"]), "Date Added": dmy(d), "Comments": ""})
planted = [
    ({"Title": "MR", "Forename": "JOHN", "Surname": "O'NEILL"}, "All capitals -> Mr John O'Neill"),
    ({"Title": "mrs", "Forename": "sarah", "Surname": "mcdonald"}, "All lower case -> Mrs Sarah McDonald"),
    ({"Title": "", "Forename": "Taylor", "Surname": "Grace"}, "Looks swapped -> asks you"),
    ({"Title": "Mr & Mrs", "Forename": "", "Surname": "Patel"}, "Couple -> Mr Patel & Mrs Patel"),
    ({"Title": "", "Forename": "John & Jane", "Surname": "Brown"}, "Couple -> John Brown & Jane Brown"),
    ({"Title": "", "Forename": "", "Surname": "", "Company": "Seaview Property Holdings Ltd"}, "Organisation"),
    ({"Title": "", "Forename": "Exors of the late", "Surname": "Mrs E Walker"}, "Executors -> asks you"),
    ({"Title": "", "Forename": "", "Surname": ""}, "No name -> asks you"),
    ({"Title": "", "Forename": "Tenant", "Surname": ""}, "Not a real name -> asks you"),
    ({"Title": "Dr", "Forename": "Siân", "Surname": "Llŵyd-Evans"}, "Welsh characters kept"),
    ({"Mobile": "7700900321"}, "Leading zero restored"),
    ({"Mobile": "7.70090E+09"}, "Excel-damaged phone -> kept in notes"),
    ({"Mobile": "07700 900111 or 01632 960555", "Home Phone": ""}, "Two numbers in one cell -> split"),
    ({"E-mail": "SOMEONE@EXAMPLE.CO.UK"}, "Email domain lower-cased"),
    ({"E-mail": "jo.bloggs@hotmial.com"}, "Possible typo -> suggested, not changed"),
    ({"E-mail": "no email on file"}, "Invalid email -> kept in notes"),
    ({"Post Code": "", "City": "Bath BA1 2QH"}, "Postcode moved out of the City column"),
    ({"Post Code": "n r 30"}, "Invalid postcode -> kept in notes"),
    ({"Date Added": "12/25/2021"}, "US-style date -> triggers the date question"),
    ({"Date Added": "31/12/2099"}, "Placeholder date -> left blank"),
    ({"Date Added": "44927"}, "Excel date number -> 01/01/2023"),
    ({"Comments": "Deposit Â£1,200 received"}, "Garbled £ repaired"),
    ({"Comments": "Card 5555 5555 5555 4444 on file"}, "Card number -> asks you to hide it"),
    ({"Comments": "=cmd|' /C calc'!A0"}, "Formula made safe in the import file"),
    ({"Type": "Contractor"}, "Contact type matched"),
    ({"Type": "VIP"}, "Unknown contact type -> kept in notes"),
]
key = []
positions = r.sample(range(len(rows)), len(planted))
for (o, why), pos in zip(planted, positions):
    rows[pos].update(o)
    key.append([rows[pos]["Ref"], "; ".join(f"{k}={v!r}" for k, v in o.items()), why])
# duplicate person under two refs
a, b = r.sample([i for i in range(len(rows)) if i not in positions], 2)
for p in (a, b):
    rows[p].update({"Title": "Mrs", "Forename": "Helen", "Surname": "Marsh", "E-mail": "helen.marsh@example.com"})
key.append([f'{rows[a]["Ref"]} + {rows[b]["Ref"]}', "same person twice", "Flagged as a possible duplicate, both kept"])
with open("agency_contacts_export.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=HEAD); w.writeheader(); w.writerows(rows)
with open("agency_contacts_what_to_expect.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f); w.writerow(["Ref", "What was planted", "What should happen"]); w.writerows(key)
print(len(rows), "rows,", len(key), "planted")
