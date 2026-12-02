"""1,000,000-row performance test. Opt-in (takes a few minutes): RUN_SLOW=1 pytest tests/test_performance.py"""
import os
import subprocess
import sys
import time

import pytest

from engine.profile import apply_answers, file_questions, profile_file
from engine.runner import export_run, process_file

from conftest import REPO

pytestmark = pytest.mark.skipif(not os.environ.get("RUN_SLOW"), reason="set RUN_SLOW=1 to run")


def test_one_million_rows_under_five_minutes(tmp_path):
    subprocess.run([sys.executable, str(REPO / "sample-data" / "generate_sample_data.py"), "--contacts", "1000000",
                    "--out", str(tmp_path)], check=True, capture_output=True)
    f = tmp_path / "contacts_export.csv"
    t = time.time()
    prof = profile_file(f)
    q = file_questions(prof, prof["suggested_mapping"])
    process_file(f, prof["format"], prof["suggested_mapping"], apply_answers(q["defaults"], {}), tmp_path / "run")
    m = export_run(tmp_path / "run", {}, tmp_path / "out", "PERF")
    elapsed = time.time() - t
    assert m["counts"]["rows_in"] == 1_000_000
    assert m["counts"]["rows_in"] == m["counts"]["imported"] + m["counts"]["not_imported"]
    assert elapsed < 300, f"took {elapsed:.0f}s"
