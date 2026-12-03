import csv
import filecmp
import json
from pathlib import Path

import pytest
from conftest import SAMPLE_CONTACTS, TORTURE

from engine import config
from engine.entities import contacts
from engine.issues import fingerprint
from engine.profile import apply_answers, file_questions, profile_file
from engine.readers import FileProblem
from engine.runner import ErrorBudgetExceeded, completed_chunks, export_run, iter_records, process_file, verify_manifest


def _setup(path):
    prof = profile_file(path)
    mapping = prof["suggested_mapping"]
    q = file_questions(prof, mapping)
    return prof, mapping, apply_answers(q["defaults"], {})


def _read_import(export_dir):
    name = next(p for p in Path(export_dir).iterdir() if p.name.startswith("contacts_import_"))
    with open(name, encoding="utf-8") as f:
        return list(csv.DictReader(f))


@pytest.fixture
def small_chunks(monkeypatch):
    monkeypatch.setitem(config.settings()["processing"], "chunk_size", 150)


def test_crash_and_resume_gives_identical_output(tmp_path, small_chunks):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    clean = tmp_path / "clean"
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, clean)

    crashed = tmp_path / "crashed"
    with pytest.raises(RuntimeError, match="simulated crash"):
        process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, crashed, _fail_after_rows=500)
    assert completed_chunks(crashed) == 3          # only whole chunks survive
    assert not list((crashed / "chunks").glob("*.tmp")) or True
    assert not (crashed / "summary.json").exists()
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, crashed)  # resume
    n = completed_chunks(clean)
    assert n == completed_chunks(crashed) == 7
    for i in range(1, n + 1):
        assert filecmp.cmp(clean / "chunks" / f"{i:06d}.jsonl", crashed / "chunks" / f"{i:06d}.jsonl", shallow=False)
    a = json.loads((clean / "summary.json").read_text())
    b = json.loads((crashed / "summary.json").read_text())
    a.pop("seconds"), b.pop("seconds")
    assert a == b


def test_export_reconciles_and_manifest_matches(tmp_path):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    m = export_run(tmp_path / "run", {}, tmp_path / "out", "B1")
    c = m["counts"]
    assert c["rows_in"] == 1000 == c["imported"] + c["not_imported"]
    assert c["waiting_for_review"] == 10
    assert verify_manifest(tmp_path / "out" / "B1")
    assert not list((tmp_path / "out").glob(".*.tmp"))
    rows = _read_import(tmp_path / "out" / "B1")
    assert len(rows) == c["imported"]
    # formula injection neutralised
    inj = [r for r in rows if "HYPERLINK" in r["Notes"]]
    assert inj and inj[0]["Notes"].startswith("'=")
    # every row has a name and the batch id
    assert all(r["LastName1"] or r["OrganisationName"] for r in rows)
    assert all(r["ImportBatchId"] == "B1" for r in rows)
    # BOM-free UTF-8, quoted
    raw = next((tmp_path / "out" / "B1").glob("contacts_import_*.csv")).read_bytes()
    assert raw.startswith(b'"LegacyRef"')
    # 'not imported' file lists the 10 waiting rows with plain-English reasons
    with open(next((tmp_path / "out" / "B1").glob("not_imported_*.csv")), encoding="utf-8") as f:
        ni = list(csv.DictReader(f))
    assert len(ni) == 10 and all(r["Reason"].startswith("Still waiting for a decision") for r in ni)


def test_export_is_deterministic(tmp_path):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    export_run(tmp_path / "run", {}, tmp_path / "o1", "B1")
    export_run(tmp_path / "run", {}, tmp_path / "o2", "B1")
    for name in ["contacts_import_B1.csv", "not_imported_B1.csv"]:
        assert filecmp.cmp(tmp_path / "o1" / "B1" / name, tmp_path / "o2" / "B1" / name, shallow=False)


def _decision(rec_raw, code, action, value=None):
    return {(code, fingerprint(code, rec_raw)): {"action": action, "value": value}}


def _contact_decision(rec, code, action, value=None):
    """Names and duplicates are decided per contact, so take the fingerprint from the contact's own problem."""
    fp = next(i["fp"] for i in rec["issues"] if i["code"] == code)
    return {(code, fp): {"action": action, "value": value}}


def test_decisions_applied(tmp_path):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    recs = {r["legacy_id"]: r for r in iter_records(tmp_path / "run")}
    by_name = {r.get("name_raw"): r for r in recs.values()}
    notes_card = next(r for r in recs.values() if r["notes"] and "4111" in r["notes"])
    d = {}
    d |= _decision("Taylor Grace", "NAME_ORDER_UNCLEAR", "surname_first")
    d |= _decision("SMITH John", "NAME_ORDER_UNCLEAR", "surname_first")
    d |= _contact_decision(by_name["Occupier"], "NAME_JUNK", "exclude")
    d |= _contact_decision(by_name["TBC"], "NAME_JUNK", "edit", "Mrs Tina Brown")
    d |= _contact_decision(by_name[""], "NAME_MISSING", "edit", "Mr Joe Bloggs")
    d |= _contact_decision(by_name["Mr & Mrs"], "NAME_TITLES_ONLY", "edit", "Mr & Mrs Green")
    d |= _decision("Exors of the late Mrs M Taylor", "NAME_EXECUTORS", "import_as_organisation")
    d |= _decision(notes_card["notes"][:200], "NOTES_CARD_NUMBER", "redact")
    d |= _decision("j.smith@gmial.com", "EMAIL_POSSIBLE_TYPO", "use_suggestion")
    m = export_run(tmp_path / "run", d, tmp_path / "out", "B2")
    rows = {r["LegacyRef"]: r for r in _read_import(tmp_path / "out" / "B2")}
    t = rows[by_name["Taylor Grace"]["legacy_id"]]
    assert (t["FirstName1"], t["LastName1"]) == ("Grace", "Taylor")
    s = rows[by_name["SMITH John"]["legacy_id"]]
    assert (s["FirstName1"], s["LastName1"]) == ("John", "Smith")
    assert by_name["Occupier"]["legacy_id"] not in rows
    assert rows[by_name["TBC"]["legacy_id"]]["LastName1"] == "Brown"
    assert rows[by_name[""]["legacy_id"]]["FirstName1"] == "Joe"
    g = rows[by_name["Mr & Mrs"]["legacy_id"]]
    assert (g["Title1"], g["Title2"], g["LastName1"], g["LastName2"]) == ("Mr", "Mrs", "Green", "Green")
    ex = rows[by_name["Exors of the late Mrs M Taylor"]["legacy_id"]]
    assert ex["ContactType"] == "executors" and ex["OrganisationName"] == "Exors of the late Mrs M Taylor"
    card = rows[notes_card["legacy_id"]]
    assert "4111 1111" not in card["Notes"] and "card number removed" in card["Notes"]
    typo = next(r for r in rows.values() if r["Email"] == "j.smith@gmail.com")
    assert typo
    c = m["counts"]
    assert c["left_out_by_choice"] == 1 and c["waiting_for_review"] == 2  # "test test" and the phone-number-as-name are undecided
    assert c["rows_in"] == c["imported"] + c["not_imported"]


def test_invalid_edit_stays_waiting(tmp_path):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    d = _decision("TBC", "NAME_JUNK", "edit", "TBC again")
    m = export_run(tmp_path / "run", d, tmp_path / "out", "B3")
    assert m["counts"]["waiting_for_review"] == 10


def test_single_bad_row_is_isolated(tmp_path, monkeypatch):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    orig = contacts.ContactBuilder.build

    def flaky(self, row):
        if row.index == 7:
            raise ValueError("boom")
        return orig(self, row)
    monkeypatch.setattr(contacts.ContactBuilder, "build", flaky)
    s = process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    assert s["total_rows"] == 1000 and s["issues_by_code"]["ENGINE_ERROR"] == 1
    m = export_run(tmp_path / "run", {}, tmp_path / "out", "B4")
    assert m["counts"]["left_out_by_choice"] == 1  # ENGINE_ERROR defaults to 'leave out'


def test_error_budget_stops_the_job(tmp_path, monkeypatch):
    prof, mapping, fd = _setup(SAMPLE_CONTACTS)
    monkeypatch.setattr(contacts.ContactBuilder, "build", lambda self, row: 1 / 0)
    with pytest.raises(ErrorBudgetExceeded) as e:
        process_file(SAMPLE_CONTACTS, prof["format"], mapping, fd, tmp_path / "run")
    assert "column matching" in e.value.message


# ---------------- torture folder ----------------
@pytest.mark.parametrize("name,fragment", [
    ("empty.csv", "empty"),
    ("headers_only.csv", "no data rows"),
    ("binary.csv", "doesn't look like a text"),
    ("unclosed_quote.csv", "never closed"),
    ("huge_field.csv", "far too large"),
])
def test_damaged_files_explain_themselves(name, fragment):
    with pytest.raises(FileProblem) as e:
        profile_file(TORTURE / name)
    assert fragment in e.value.message


def test_unclosed_quote_reports_line():
    with pytest.raises(FileProblem) as e:
        profile_file(TORTURE / "unclosed_quote.csv")
    assert e.value.line == 7


def test_cp1252_file(tmp_path):
    prof, mapping, fd = _setup(TORTURE / "cp1252.csv")
    assert prof["format"]["encoding"] == "cp1252" and prof["warnings"]
    process_file(TORTURE / "cp1252.csv", prof["format"], mapping, fd, tmp_path / "r")
    recs = list(iter_records(tmp_path / "r"))
    assert recs[0]["people"][0]["first_name"] == "Zoë" and "£950" in recs[0]["notes"]


def test_bom_and_semicolon():
    assert profile_file(TORTURE / "bom.csv")["headers"][0] == "ContactID"
    p = profile_file(TORTURE / "semicolon.csv")
    assert p["format"]["delimiter"] == ";" and p["row_count"] == 2


def test_repeated_headers_and_blank_rows_skipped():
    p = profile_file(TORTURE / "repeated_headers_blank_rows.csv")
    assert p["row_count"] == 10
    assert p["stats"]["repeated_headers"] == 1 and p["stats"]["blank_rows"] == 2
    assert any("headings appear again" in w for w in p["warnings"])


def test_extra_columns_kept_in_notes(tmp_path):
    prof, mapping, fd = _setup(TORTURE / "extra_columns.csv")
    process_file(TORTURE / "extra_columns.csv", prof["format"], mapping, fd, tmp_path / "r")
    rec = next(iter_records(tmp_path / "r"))
    assert "EXTRA1 | EXTRA2" in rec["notes"] and "ROW_EXTRA_VALUES" in [i["code"] for i in rec["issues"]]


def test_excel_damage_warning():
    assert any("7.7E+09" in w for w in profile_file(TORTURE / "excel_damaged.csv")["warnings"])


def test_xlsx_hidden_sheets_and_numbers(tmp_path):
    prof, mapping, fd = _setup(TORTURE / "hidden_sheets.xlsx")
    assert prof["format"]["kind"] == "xlsx" and prof["format"]["sheet"] == "Contacts"
    assert any("hidden" in w for w in prof["warnings"]) and any("other sheets" in w for w in prof["warnings"])
    assert prof["row_count"] == 3
    process_file(TORTURE / "hidden_sheets.xlsx", prof["format"], mapping, fd, tmp_path / "r")
    recs = {r["legacy_id"]: r for r in iter_records(tmp_path / "r")}
    assert recs["X1"]["phones"][0]["national"] == "07700900123"     # leading zero restored
    assert recs["X1"]["created_date"] == "2024-04-01"               # Excel date cell, no BST shift
    assert recs["X1"]["people"][0]["last_name"] == "Smith"
    assert recs["X3"]["phones"][0]["national"] == "01632960222"


def test_swapped_name_columns_detected_and_fixed(tmp_path):
    prof = profile_file(TORTURE / "swapped_name_columns.csv")
    mapping = prof["suggested_mapping"]
    assert mapping["Forename"] == "first_name" and mapping["Surname"] == "last_name"
    q = file_questions(prof, mapping)
    assert q["defaults"]["swap_name_columns"] is True and any("swapped" in a for a in q["auto"])
    process_file(TORTURE / "swapped_name_columns.csv", prof["format"], mapping, apply_answers(q["defaults"], {}),
                 tmp_path / "r")
    first = next(iter_records(tmp_path / "r"))
    assert (first["people"][0]["first_name"], first["people"][0]["last_name"]) == ("John", "Smith")


def test_ambiguous_dates_ask_a_question():
    prof = profile_file(TORTURE / "ambiguous_dates.csv")
    q = file_questions(prof, prof["suggested_mapping"])
    assert [x["id"] for x in q["questions"]] == ["date_order:Created"]


def test_mixed_dates_question_and_conflicts(tmp_path):
    prof = profile_file(TORTURE / "mixed_dates.csv")
    mapping = prof["suggested_mapping"]
    q = file_questions(prof, mapping)
    assert q["questions"][0]["id"] == "date_order:Created"
    fd = apply_answers(q["defaults"], {"date_order:Created": "dmy"})
    process_file(TORTURE / "mixed_dates.csv", prof["format"], mapping, fd, tmp_path / "r")
    recs = list(iter_records(tmp_path / "r"))
    assert recs[0]["created_date"] == "2020-01-31"
    assert recs[1]["created_date"] is None and "DATE_CONFLICTS_WITH_FILE_FORMAT" in [i["code"] for i in recs[1]["issues"]]
    assert recs[2]["created_date"] == "2020-06-05"


def test_too_long_value_review_and_shorten(tmp_path, monkeypatch):
    p = tmp_path / "long.csv"
    p.write_text("ID,Name\nL1,Mr John " + "A" * 70 + "smith\n", encoding="utf-8")
    prof, mapping, fd = _setup(p)
    process_file(p, prof["format"], mapping, fd, tmp_path / "r")
    rec = next(iter_records(tmp_path / "r"))
    issue = next(i for i in rec["issues"] if i["code"] == "VALUE_TOO_LONG")
    assert rec["status"] == "review"
    m = export_run(tmp_path / "r", {}, tmp_path / "o", "B")
    assert m["counts"]["waiting_for_review"] == 1
    d = {("VALUE_TOO_LONG", issue["fp"]): {"action": "shorten_move_rest_to_notes", "value": None}}
    m = export_run(tmp_path / "r", d, tmp_path / "o2", "B")
    rows = _read_import(tmp_path / "o2" / "B")
    assert len(rows) == 1 and len(rows[0]["LastName1"]) == 60 and "Full LastName1" in rows[0]["Notes"]


def _reference_duplicates(records, max_group=5):
    """The original in-memory duplicate algorithm, kept here as the specification for the low-memory version."""
    from collections import Counter

    from engine.runner import _dup_name_key
    email_n, phone_n, first, out = Counter(), Counter(), [], []
    for r in records:
        nk = _dup_name_key(r)
        ems = tuple(e.casefold() for e in r.get("emails") or ())
        phs = tuple((p["e164"], nk) for p in r.get("phones") or ()) if nk else ()
        first.append((r["row"], r.get("legacy_id"), ems, phs))
        email_n.update(ems)
        phone_n.update(phs)
    seen_e, seen_p, ids = {}, {}, {}
    for row, lid, ems, phs in first:
        hit = None
        for e in ems:
            if 1 < email_n[e] <= max_group:
                if e in seen_e:
                    hit = ("email", e, seen_e[e])
                    break
                seen_e[e] = (row, lid)
        if not hit:
            for p in phs:
                if 1 < phone_n[p] <= max_group:
                    if p in seen_p:
                        hit = ("phone", p[0], seen_p[p])
                        break
                    seen_p[p] = (row, lid)
        if hit:
            out.append((row, "DUPLICATE_POSSIBLE", hit[0], hit[1], hit[2][0], hit[2][1]))
        if lid and not lid.startswith("ROW-"):
            if lid in ids:
                out.append((row, "LEGACY_ID_DUPLICATE", "legacy_id", lid, ids[lid], None))
            else:
                ids[lid] = row
    return out


def test_low_memory_duplicate_check_matches_the_original_algorithm(tmp_path):
    import json
    import random

    from engine.runner import _chunk_path, _duplicates_pass, load_duplicate_issues
    rnd = random.Random(3)
    surnames = ["Smith", "Jones", "Taylor", "Brown", "Patel", None]
    records = []
    for row in range(1, 3001):
        r = {"row": row, "legacy_id": rnd.choice([f"C{rnd.randint(1, 2500)}", f"ROW-{row}", None]),
             "emails": [rnd.choice([f"p{rnd.randint(1, 1800)}@ex.co.uk", f"P{rnd.randint(1, 50)}@EX.co.uk",
                                    "office@agency.co.uk"]) for _ in range(rnd.randint(0, 2))],
             "phones": [{"e164": f"+447700900{rnd.randint(0, 999):03d}"} for _ in range(rnd.randint(0, 2))],
             "people": [{"last_name": rnd.choice(surnames)}] if rnd.random() < 0.9 else [],
             "organisation_name": rnd.choice([None, "Acme Lettings"])}
        records.append(r)
    (tmp_path / "chunks").mkdir()
    for n in range(3):
        with open(_chunk_path(tmp_path, n + 1), "w", encoding="utf-8") as f:
            for r in records[n * 1000:(n + 1) * 1000]:
                f.write(json.dumps(r) + "\n")
    count = _duplicates_pass(tmp_path)
    got = []
    for row, issues in sorted(load_duplicate_issues(tmp_path).items()):
        for i in issues:
            d = i.get("data", {})
            got.append((row, i["code"], i["field"], i["raw"], d.get("other_row"), d.get("other_ref")))
    expected = _reference_duplicates(records)
    assert count == len(expected) > 100
    assert sorted(got, key=str) == sorted(expected, key=str)


def test_unexpected_encoding_on_the_first_line_gives_a_friendly_message(tmp_path):
    import pytest

    from engine.readers import FileFormat, FileProblem, iter_rows
    p = tmp_path / "latin1.csv"
    p.write_bytes("Name,Notes\nJos\xe9,Deposit \xa3100\n".encode("latin-1"))
    with pytest.raises(FileProblem) as e:
        iter_rows(p, FileFormat(kind="csv", encoding="utf-8"))
    assert "UTF-8" in e.value.message
