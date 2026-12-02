#!/usr/bin/env python3
"""
Generate messy, fictional estate-agent export data for testing the Estate Data Importer.

Outputs (in --out directory):
  contacts_export.csv   - contacts as an old CRM might export them
  tenancies_export.csv  - tenancies linked to those contacts
  edge_cases_key.csv    - every deliberately planted problem + what the engine should do

All data is fictional:
  - Phone numbers use Ofcom's drama/test ranges (07700 900xxx, 01632 960xxx, 020 7946 0xxx)
  - Emails use example.com / example.co.uk / example.org
  - Postcodes are format-valid but NOT guaranteed to exist (use dedicated fixtures
    for postcode-existence tests)

Usage:
  python generate_sample_data.py                         # 1,000 contacts (default)
  python generate_sample_data.py --contacts 1000000      # performance test file
  python generate_sample_data.py --seed 7 --out ./data   # different random set
Same seed + same row count = identical files.
"""
import argparse
import csv
import datetime as dt
import os
import random

TODAY = dt.date(2026, 12, 2)
EXCEL_EPOCH = dt.date(1899, 12, 30)

FIRST_M = ["Oliver", "George", "Harry", "Jack", "Noah", "Charlie", "Jacob", "Alfie", "Freddie",
           "Oscar", "Leo", "Arthur", "Henry", "Archie", "Theo", "Daniel", "Matthew", "Ryan",
           "Adam", "Mohammed", "Ben", "Samuel", "Joseph", "Luke", "Callum", "Ethan", "Paul",
           "Mark", "Stephen", "Andrew", "David", "Michael", "Richard", "Robert", "Gareth"]
FIRST_F = ["Olivia", "Amelia", "Isla", "Ava", "Mia", "Ivy", "Lily", "Isabella", "Sophia", "Rosie",
           "Grace", "Freya", "Emily", "Poppy", "Ella", "Chloe", "Sophie", "Hannah", "Lucy",
           "Rebecca", "Sarah", "Laura", "Emma", "Rachel", "Claire", "Helen", "Karen", "Fatima",
           "Priya", "Zara", "Megan", "Bethan", "Niamh", "Katie", "Jessica"]
SURNAMES = ["Smith", "Jones", "Brown", "Taylor", "Wilson", "Johnson", "Davies", "Robinson",
            "Wright", "Wood", "Evans", "Walker", "Green", "Hall", "Hughes", "Edwards", "Clarke",
            "Patel", "Khan", "Turner", "Hill", "Cooper", "Ward", "Harris", "Martin", "Jackson",
            "Baker", "Parker", "Bennett", "Shaw", "Price", "Chapman", "Kelly", "Marshall",
            "Pritchard", "Fletcher", "Holmes", "Reeves", "Gibson", "Dawson"]
TOWNS = [("London", "Greater London", "SW1A"), ("London", "Greater London", "E14"),
         ("Manchester", "Greater Manchester", "M1"), ("Leeds", "West Yorkshire", "LS1"),
         ("Bristol", "", "BS1"), ("Birmingham", "West Midlands", "B1"),
         ("Cardiff", "South Glamorgan", "CF10"), ("Norwich", "Norfolk", "NR1"),
         ("Great Yarmouth", "Norfolk", "NR30"), ("Brighton", "East Sussex", "BN1"),
         ("York", "North Yorkshire", "YO1"), ("Swansea", "", "SA1"), ("Bath", "Somerset", "BA1"),
         ("Cambridge", "Cambridgeshire", "CB1"), ("Nottingham", "Nottinghamshire", "NG1")]
STREETS = ["High Street", "Station Road", "Church Lane", "Victoria Road", "Mill Lane", "Park Avenue",
           "Queens Road", "The Crescent", "Kings Way", "Manor Close", "Orchard Way", "Elm Grove",
           "Marine Parade", "Market Place", "Chapel Street", "Grange Road"]
INWARD_LETTERS = "ABDEFGHJLNPQRSTUWXYZ"
SCHEMES = ["DPS", "dps", "Deposit Protection Service", "TDS", "TDS Custodial", "mydeposits",
           "My Deposits", ""]

CONTACT_COLS = ["ContactID", "Fullname", "Tel1", "Tel2", "Email", "Addr1", "Addr2", "Town",
                "County", "PCode", "ContactType", "Created", "Notes"]
TENANCY_COLS = ["TenancyRef", "PropertyRef", "PropertyAddress", "PropertyPostcode", "TenantRefs",
                "StartDate", "EndDate", "Rent", "Deposit", "DepositScheme", "DepositRef", "Status"]


def excel_serial(d: dt.date) -> str:
    return str((d - EXCEL_EPOCH).days)


def dmy(d: dt.date) -> str:
    return d.strftime("%d/%m/%Y")


def add_months(d: dt.date, months: int) -> dt.date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    day = min(d.day, [31, 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28,
                      31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])
    return dt.date(y, m, day)


class Gen:
    def __init__(self, seed: int):
        self.r = random.Random(seed)

    # ---------- basic fakes ----------
    def postcode(self, outward=None):
        outward = outward or self.r.choice(TOWNS)[2]
        return f"{outward} {self.r.randint(0, 9)}{self.r.choice(INWARD_LETTERS)}{self.r.choice(INWARD_LETTERS)}"

    def mobile(self):
        n = f"{self.r.randint(0, 999):03d}"
        return self.r.choice([f"07700 900{n}", f"07700900{n}", f"07700 900 {n}"])

    def landline(self):
        n = f"{self.r.randint(0, 999):03d}"
        return self.r.choice([f"01632 960{n}", f"020 7946 0{n}"])

    def date_between(self, start: dt.date, end: dt.date) -> dt.date:
        return start + dt.timedelta(days=self.r.randint(0, (end - start).days))

    def address(self):
        town, county, outward = self.r.choice(TOWNS)
        street = f"{self.r.randint(1, 220)} {self.r.choice(STREETS)}"
        if self.r.random() < 0.2:
            addr1, addr2 = f"Flat {self.r.randint(1, 30)}", street
        else:
            addr1, addr2 = street, ""
        return addr1, addr2, town, county if self.r.random() < 0.7 else "", self.postcode(outward)

    # ---------- filler contact ----------
    def filler_name(self):
        r = self.r.random()
        male = self.r.random() < 0.5
        first = self.r.choice(FIRST_M if male else FIRST_F)
        last = self.r.choice(SURNAMES)
        title = "Mr" if male else self.r.choice(["Mrs", "Miss", "Ms"])
        if r < 0.45:
            return f"{title} {first} {last}", "person", (first, last)
        if r < 0.60:
            return f"{first} {last}", "person", (first, last)
        if r < 0.70:
            return f"Mr & Mrs {last}", "household", (None, last)
        if r < 0.75:
            return f"{self.r.choice(FIRST_M)} & {self.r.choice(FIRST_F)} {last}", "household", (None, last)
        if r < 0.82:
            return f"{title} {first} {last}".upper(), "person", (first, last)
        if r < 0.88:
            return f"{last}, {first}", "person", (first, last)
        if r < 0.94:
            return f"{title} {first[0]} {last}", "person", (None, last)
        org = self.r.choice([f"{last} Property Holdings Ltd", f"{self.r.choice(TOWNS)[0]} Lettings LLP",
                             f"{last} & {self.r.choice(SURNAMES)} Estates Ltd"])
        return org, "organisation", (None, None)

    def filler_contact(self, cid: str):
        name, ctype, (first, last) = self.filler_name()
        addr1, addr2, town, county, pc = self.address()
        email = ""
        if first and self.r.random() < 0.8:
            email = f"{first.lower()}.{last.lower()}{self.r.randint(1, 999)}@" + \
                    self.r.choice(["example.com", "example.co.uk", "example.org"])
        created = self.date_between(dt.date(2008, 1, 1), dt.date(2025, 12, 31))
        return {
            "ContactID": cid, "Fullname": name,
            "Tel1": self.mobile() if self.r.random() < 0.9 else "",
            "Tel2": self.landline() if self.r.random() < 0.4 else "",
            "Email": email, "Addr1": addr1, "Addr2": addr2, "Town": town, "County": county,
            "PCode": pc, "ContactType": self.r.choice(["Tenant", "Landlord", "Applicant", "Vendor"]),
            "Created": dmy(created), "Notes": "",
        }


# ---------- planted contact edge cases: (overrides, field, expected) ----------
def contact_edge_cases():
    serial_date = dt.date(2023, 7, 17)
    return [
        ({"Fullname": "MR & MRS J SMITH"}, "Fullname",
         "Household, 2 people (Mr Smith, Mrs Smith), first names blank; initial J kept on salutation only; flagged"),
        ({"Fullname": "Smith, Jane"}, "Fullname", "Person: Jane / Smith (comma = surname first); auto"),
        ({"Fullname": "SMITH John"}, "Fullname",
         "Must NOT import as first name 'SMITH'. Review (or auto only via a proven caps-surname rule)"),
        ({"Fullname": "Taylor Grace"}, "Fullname", "Contradicts first-name-first convention; not split; review"),
        ({"Fullname": "Mr James Thomas"}, "Fullname", "Person: Mr / James / Thomas; auto (follows file convention)"),
        ({"Fullname": "John & Jane Brown"}, "Fullname", "Household, 2 people sharing surname Brown; auto"),
        ({"Fullname": "John Smith & Jane Doe"}, "Fullname", "2 people with separate surnames; auto"),
        ({"Fullname": "Dr A & Mr B Jones"}, "Fullname", "2 people: Dr A Jones, Mr B Jones (initials, no first names); auto"),
        ({"Fullname": "Harbour View Lettings Ltd"}, "Fullname", "Organisation; no person split; auto"),
        ({"Fullname": "Exors of the late Mrs M Taylor"}, "Fullname", "Executors contact type; review"),
        ({"Fullname": "The Trustees of the R Patel Settlement"}, "Fullname", "Organisation/trust; no person split"),
        ({"Fullname": "Occupier"}, "Fullname", "Junk name; not imported or review"),
        ({"Fullname": "TBC"}, "Fullname", "Junk name; not imported or review"),
        ({"Fullname": "test test"}, "Fullname", "Junk/test record; not imported or review"),
        ({"Fullname": "07700 900555"}, "Fullname", "Phone number in name field; junk; review"),
        ({"Fullname": "Mr & Mrs"}, "Fullname", "Titles only, no surname; review"),
        ({"Fullname": ""}, "Fullname", "Missing name; review"),
        ({"Fullname": "miss sarah o'brien-jones"}, "Fullname", "Miss / Sarah / O'Brien-Jones (re-cased from lowercase)"),
        ({"Fullname": "MRS ANNE MACEY"}, "Fullname", "Mrs / Anne / Macey; must NOT become 'MacEy'"),
        ({"Fullname": "Rev. Peter McDonald"}, "Fullname", "Rev / Peter / McDonald; case preserved"),
        ({"Fullname": "Mx Alex Morgan"}, "Fullname", "Mx / Alex / Morgan"),
        ({"Fullname": "Mr Llŷr Pritchard"}, "Fullname", "Unicode preserved exactly: Llŷr"),
        ({"Fullname": "Mr Seán Ó Briain"}, "Fullname", "Unicode + particle preserved: first Seán, last Ó Briain"),
        ({"Fullname": "Mr Pieter van der Berg"}, "Fullname", "Last name 'van der Berg' (particle kept)"),
        ({"Fullname": "Mr John Smith Jr"}, "Fullname", "Suffix Jr; last name Smith"),
        ({"Fullname": "Mrs Elizabeth Ward OBE"}, "Fullname", "Suffix OBE; last name Ward"),
        ({"Tel1": "7700900456"}, "Tel1", "Leading zero restored -> +447700900456 (rule-logged)"),
        ({"Tel1": "7.7009E+09"}, "Tel1", "Scientific notation: digits lost, unrecoverable; flag, do not import number"),
        ({"Tel1": "+44 (0)7700 900789"}, "Tel1", "-> +447700900789"),
        ({"Tel1": "07700900111 / 01632960222"}, "Tel1", "Split into 2 numbers: mobile +447700900111, landline +441632960222"),
        ({"Tel1": "N/A"}, "Tel1", "Treated as blank"),
        ({"Email": "JOHN.SMITH@EXAMPLE.COM"}, "Email", "Valid; domain lower-cased"),
        ({"Email": "j.smith@gmial.com"}, "Email", "Likely typo: suggested only, NOT auto-fixed"),
        ({"Email": "a.jones@example.com; b.jones@example.com"}, "Email", "Split into 2 emails"),
        ({"Email": "not an email"}, "Email", "Invalid; flagged; not imported"),
        ({"PCode": "sw1a1aa"}, "PCode", "-> SW1A 1AA"),
        ({"PCode": "", "Town": "NR30 2AB"}, "Town", "Postcode found in Town column; detected and moved/flagged"),
        ({"PCode": "ABC 123"}, "PCode", "Invalid postcode format; flagged"),
        ({"Created": excel_serial(serial_date)}, "Created", f"Excel serial date -> {serial_date.isoformat()}"),
        ({"Created": "2019-03-04"}, "Created", "ISO date -> 2019-03-04 (unambiguous)"),
        ({"Created": "01/01/1900"}, "Created", "Placeholder date; treated as blank + flagged"),
        ({"Notes": '=HYPERLINK("http://example.com","Click")'}, "Notes", "CSV injection neutralised in output"),
        ({"Notes": "Paid by card 4111 1111 1111 1111 exp 12/27"}, "Notes", "Card-like number (Luhn-valid test number) flagged"),
        ({"Notes": "Rent agreed Â£950 pcm"}, "Notes", "Mojibake fixed: £950 pcm"),
        ({"Notes": "Prefers calls after 6pm,\nhas a dog, \"Biscuit\""}, "Notes",
         "Quoted field with comma, newline and quotes parsed as ONE field"),
    ]


def build_contacts(g: Gen, n: int):
    edge = contact_edge_cases()
    n = max(n, len(edge) + 10)
    rows = [g.filler_contact(f"C-{i:06d}") for i in range(1, n + 1)]
    key = []
    positions = g.r.sample(range(len(rows)), len(edge) + 1)
    for (overrides, field, expected), pos in zip(edge, positions):
        rows[pos].update(overrides)
        key.append(["contacts_export.csv", rows[pos]["ContactID"], field, overrides.get(field, ""), expected])
    # Duplicate person under two IDs
    a, b = positions[-1], (positions[-1] + 1) % len(rows)
    dup = {"Fullname": "Mr Oliver Grant", "Email": "oliver.grant@example.com", "Tel1": "07700 900321"}
    rows[a].update(dup)
    rows[b].update({**dup, "Fullname": "Oliver Grant", "Tel1": "07700900321"})
    key.append(["contacts_export.csv", f'{rows[a]["ContactID"]} + {rows[b]["ContactID"]}', "Fullname",
                "Mr Oliver Grant / Oliver Grant", "Likely duplicate (same email + phone); flag, never auto-merge"])
    return rows, key


def build_tenancies(g: Gen, contacts):
    contact_ids = [c["ContactID"] for c in contacts]
    rows = []
    n_props = max(30, len(contacts) // 2)
    for p in range(1, n_props + 1):
        addr1, addr2, town, _, pc = g.address()
        prop_addr = ", ".join(x for x in [addr1, addr2, town] if x)
        prop_pc = pc if g.r.random() < 0.9 else pc.replace(" ", "").lower()
        start = g.date_between(dt.date(2015, 1, 1), dt.date(2023, 6, 1))
        for _ in range(g.r.randint(1, 3)):
            if start > TODAY:
                break
            months = g.r.choice([6, 12, 12, 12, 24])
            periodic = g.r.random() < 0.15
            end = add_months(start, months) - dt.timedelta(days=1)
            rent = g.r.randrange(600, 2500, 25)
            deposit = round(rent * 12 / 52 * 5, 2)
            if periodic:
                status, end_str = "Current", ""
            else:
                status = "Ended" if end < TODAY else ("Pending" if start > TODAY else "Current")
                end_str = dmy(end)
            rows.append({
                "TenancyRef": "", "PropertyRef": f"P-{p:05d}", "PropertyAddress": prop_addr,
                "PropertyPostcode": prop_pc,
                "TenantRefs": ";".join(g.r.sample(contact_ids, g.r.choice([1, 1, 2]))),
                "StartDate": dmy(start), "EndDate": end_str,
                "Rent": g.r.choice([f"£{rent:,} pcm", str(rent) + " pcm", f"£{rent}.00 PCM", f"£{rent:,} pcm"]),
                "Deposit": f"£{deposit:,.2f}", "DepositScheme": g.r.choice(SCHEMES),
                "DepositRef": f"DR{g.r.randint(100000, 999999)}" if g.r.random() < 0.8 else "",
                "Status": status,
            })
            if periodic:
                break
            start = end + dt.timedelta(days=g.r.randint(1, 30))
    g.r.shuffle(rows)
    for i, r in enumerate(rows, 1):
        r["TenancyRef"] = f"T-{i:06d}"

    key = []
    s = dt.date(2022, 9, 15)
    edge = [
        ({"StartDate": "15/09/2023", "EndDate": "14/09/2022", "Status": "Ended"}, "EndDate", "End before start; review"),
        ({"StartDate": "14/05/2024", "EndDate": "", "Status": "Current"}, "EndDate",
         "Blank end date = periodic tenancy; VALID; no end date invented"),
        ({"StartDate": "01/06/2024", "EndDate": "31/12/2099"}, "EndDate", "Placeholder end date; treat as blank + flag"),
        ({"StartDate": "01/01/1900"}, "StartDate", "Placeholder start date; treat as blank + review"),
        ({"StartDate": "01/03/2025", "EndDate": "14/03/2025", "Status": "Ended"}, "EndDate", "Length under 1 month; flag"),
        ({"StartDate": "01/02/2016", "EndDate": "31/01/2024", "Status": "Ended"}, "EndDate", "Length over 5 years; flag"),
        ({"StartDate": "01/05/2022", "EndDate": "30/04/2023", "Status": "Current"}, "Status",
         "Status Current but end date in past; flag (likely periodic); status NOT changed"),
        ({"StartDate": "01/04/24", "EndDate": "31/03/25"}, "StartDate", "Two-digit years; review unless unambiguous"),
        ({"StartDate": excel_serial(dt.date(2024, 4, 1))}, "StartDate", "Excel serial -> 2024-04-01"),
        ({"StartDate": "01/04/2024", "EndDate": "31/03/2025"}, "StartDate",
         "BST test: must stay 2024-04-01 (NOT 2024-03-31)"),
        ({"Rent": "275 pw"}, "Rent", "Amount 275, frequency weekly; NOT converted"),
        ({"Rent": "£150 pppw"}, "Rent", "Amount 150, frequency per_person_weekly"),
        ({"Rent": "Â£950 pcm"}, "Rent", "Mojibake fixed; amount 950, monthly"),
        ({"Rent": "1200"}, "Rent", "Amount 1200, frequency unknown; review unless a column default is confirmed"),
        ({"Rent": "TBC"}, "Rent", "Unresolved; review"),
        ({"Rent": "£1,000 pcm", "Deposit": "£2,500.00"}, "Deposit",
         "Deposit above 5 weeks' rent (~£1,153.85); warning only"),
        ({"DepositScheme": "Barclays"}, "DepositScheme", "Unknown scheme; other/review"),
        ({"TenantRefs": "C-999999"}, "TenantRefs", "Tenant ref not found in contacts (orphan); flag"),
        ({"Status": "Periodic", "EndDate": ""}, "Status",
         "Status 'Periodic': map via synonym to current + is_periodic, else review"),
        ({"PropertyPostcode": "nr302ab"}, "PropertyPostcode", "-> NR30 2AB"),
    ]
    positions = g.r.sample(range(len(rows)), len(edge))
    for (overrides, field, expected), pos in zip(edge, positions):
        rows[pos].update(overrides)
        key.append(["tenancies_export.csv", rows[pos]["TenancyRef"], field, overrides.get(field, ""), expected])

    # Overlapping tenancies on the same property
    o1, o2 = [p for p in range(len(rows)) if p not in positions][:2]
    rows[o2]["PropertyRef"] = rows[o1]["PropertyRef"]
    rows[o2]["PropertyAddress"] = rows[o1]["PropertyAddress"]
    rows[o2]["PropertyPostcode"] = rows[o1]["PropertyPostcode"]
    rows[o1].update({"StartDate": dmy(s), "EndDate": dmy(add_months(s, 12) - dt.timedelta(days=1)), "Status": "Ended"})
    rows[o2].update({"StartDate": dmy(add_months(s, 6)), "EndDate": dmy(add_months(s, 18) - dt.timedelta(days=1)),
                     "Status": "Ended"})
    key.append(["tenancies_export.csv", f'{rows[o1]["TenancyRef"]} + {rows[o2]["TenancyRef"]}', "StartDate",
                f'{rows[o1]["StartDate"]}-{rows[o1]["EndDate"]} vs {rows[o2]["StartDate"]}-{rows[o2]["EndDate"]}',
                "Overlapping tenancies on same property; flag"])
    return rows, key


def write_csv(path, cols, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols, quoting=csv.QUOTE_MINIMAL)
        w.writeheader()
        w.writerows(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--contacts", type=int, default=1000, help="number of contact rows (default 1000)")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", default=".")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    g = Gen(args.seed)
    contacts, key_c = build_contacts(g, args.contacts)
    tenancies, key_t = build_tenancies(g, contacts)

    write_csv(os.path.join(args.out, "contacts_export.csv"), CONTACT_COLS, contacts)
    write_csv(os.path.join(args.out, "tenancies_export.csv"), TENANCY_COLS, tenancies)
    with open(os.path.join(args.out, "edge_cases_key.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["File", "RecordID", "Field", "Input", "ExpectedBehaviour"])
        w.writerows(key_c + key_t)

    print(f"contacts:  {len(contacts):,} rows")
    print(f"tenancies: {len(tenancies):,} rows")
    print(f"edge cases planted: {len(key_c) + len(key_t)}")


if __name__ == "__main__":
    main()
