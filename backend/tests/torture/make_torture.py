"""Builds the 'torture folder': the worst kinds of real-world files. Run: python make_torture.py"""
import datetime as dt
from pathlib import Path

HERE = Path(__file__).parent
HEAD = "ContactID,Fullname,Tel1,Email,PCode,Created,Notes\n"


def w(name, content, enc="utf-8"):
    (HERE / name).write_bytes(content.encode(enc) if isinstance(content, str) else content)


def main():
    rows = "".join(f"C{i},Mr John Smith{i},07700 900{i:03d},j{i}@example.com,SW1A 1AA,31/01/2020,\n"
                   for i in range(1, 6))
    w("unclosed_quote.csv", HEAD + rows + 'C6,"Mrs Broken Row,07700 900006,x@example.com,SW1A 1AA,01/02/2020,\n'
      + "".join(f"C{i},Mr Lost{i},07700 900{i:03d},l{i}@example.com,SW1A 1AA,01/02/2020,\n" for i in range(7, 400)))
    w("empty.csv", "")
    w("headers_only.csv", HEAD)
    w("cp1252.csv", HEAD + "C1,Mrs Zoë Brontë,07700 900001,zoe@example.com,SW1A 1AA,31/01/2020,Deposit £950 paid\n"
      + "C2,Mr René Smith,07700 900002,rene@example.com,SW1A 1AA,13/02/2020,\n", "cp1252")
    w("bom.csv", "﻿" + HEAD + "C1,Mr John Smith,07700 900001,j@example.com,SW1A 1AA,31/01/2020,\n")
    w("semicolon.csv", HEAD.replace(",", ";") + "C1;Smith, John;07700 900001;j@example.com;SW1A 1AA;31/01/2020;\n"
      + "C2;Mrs Jane Doe;07700 900002;jd@example.com;SW1A 2AA;13/02/2020;\n")
    w("repeated_headers_blank_rows.csv", HEAD + rows + "\n,,,,,,\n" + HEAD + rows.replace("C", "D"))
    w("extra_columns.csv", HEAD + "C1,Mr John Smith,07700 900001,j@example.com,SW1A 1AA,31/01/2020,note,EXTRA1,EXTRA2\n")
    w("binary.csv", b"\x00\x01\x02\x03PDF-ish junk" * 50)
    w("huge_field.csv", HEAD + "C1,Mr John Smith,07700 900001,j@example.com,SW1A 1AA,31/01/2020," + "x" * 1_100_000 + "\n")
    w("excel_damaged.csv", HEAD + "".join(f"C{i},Mr John Smith,7.7009E+09,j{i}@example.com,SW1A 1AA,31/01/2020,\n"
                                          for i in range(1, 5)))
    swapped = "ID,Forename,Surname,Title\n" + "".join(
        f"S{i},{s},{f},Mr\n" for i, (f, s) in enumerate([("John", "Smith"), ("Peter", "Jones"), ("David", "Brown"),
                                                         ("Mark", "Taylor"), ("Paul", "Wilson"), ("Adam", "Walker"),
                                                         ("Ian", "Hughes"), ("Gary", "Evans")], 1))
    w("swapped_name_columns.csv", swapped)
    w("ambiguous_dates.csv", HEAD + "".join(f"C{i},Mr John Smith,07700 900{i:03d},j{i}@example.com,SW1A 1AA,0{i}/0{i+1}/2020,\n"
                                            for i in range(1, 6)))
    w("mixed_dates.csv", HEAD + "C1,Mr A Smith,,,,31/01/2020,\nC2,Mr B Smith,,,,01/31/2020,\nC3,Mr C Smith,,,,05/06/2020,\n")

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Contacts"
    ws.append(["ContactID", "Fullname", "Tel1", "Email", "PCode", "Created", "Notes"])
    ws.append(["X1", "MR JOHN SMITH", 7700900123, "j@example.com", "sw1a1aa", dt.datetime(2024, 4, 1), None])
    ws.append(["X2", "Smith, Jane", "07700 900124", "jane@example.com", "SW1A 2AA", dt.datetime(2019, 12, 31), "hi"])
    ws.append([None, None, None, None, None, None, None])
    ws.append(["X3", "Dr A & Mr B Jones", 1632960222, "ab@example.com", "M1 1AE", "13/02/2020", None])
    hidden = wb.create_sheet("Old data")
    hidden.append(["ignore", "me"])
    hidden.sheet_state = "hidden"
    other = wb.create_sheet("Notes")
    other.append(["Some", "notes"])
    wb.save(HERE / "hidden_sheets.xlsx")


if __name__ == "__main__":
    main()
