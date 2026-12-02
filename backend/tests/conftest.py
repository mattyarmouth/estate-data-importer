import os
import sys
from pathlib import Path

os.environ.setdefault("IMPORTER_ALLOW_TEST_PHONE_RANGES", "1")
BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
sys.path.insert(0, str(BACKEND))

SAMPLE_CONTACTS = REPO / "sample-data" / "contacts_export.csv"
EDGE_KEY = REPO / "sample-data" / "edge_cases_key.csv"
TORTURE = BACKEND / "tests" / "torture"
