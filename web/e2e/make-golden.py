"""Builds e2e/fixtures/expected_contacts_import.csv: what the happy-path e2e test must download, byte for byte
(apart from the batch id). Uses the engine directly with the same decisions the test makes in the browser.
Run: IMPORTER_ALLOW_TEST_PHONE_RANGES=1 ../.venv/bin/python e2e/make-golden.py"""
import csv, io, shutil, sys, tempfile
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parents[1] / "backend"))
from engine.profile import apply_answers, file_questions, profile_file
from engine.runner import export_run, iter_records, process_file

src = HERE / "fixtures" / "contacts_export.csv"
tmp = Path(tempfile.mkdtemp())
prof = profile_file(src)
q = file_questions(prof, prof["suggested_mapping"])
process_file(src, prof["format"], prof["suggested_mapping"], apply_answers(q["defaults"], {}), tmp / "run")
rule = {"NAME_JUNK": ("exclude", None), "NAME_ORDER_UNCLEAR": ("surname_first", None),
        "NAME_EXECUTORS": ("import_as_organisation", None), "NAME_MISSING": ("edit", "Mr Joe Bloggs"),
        "NAME_TITLES_ONLY": ("edit", "Mr & Mrs Green"), "NOTES_CARD_NUMBER": ("redact", None)}
decisions = {}
for rec in iter_records(tmp / "run"):
    for i in rec["issues"]:
        if i["code"] in rule:
            a, v = rule[i["code"]]
            decisions[(i["code"], i["fp"])] = {"action": a, "value": v}
m = export_run(tmp / "run", decisions, tmp / "out", "BATCH")
assert m["counts"]["imported"] == 996, m["counts"]
shutil.copy(tmp / "out" / "BATCH" / "contacts_import_BATCH.csv", HERE / "fixtures" / "expected_contacts_import.csv")
print(m["counts"])
