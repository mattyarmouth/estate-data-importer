"""
Command line for developers and testing (the onboarding team uses the web app).

  python -m engine.cli profile FILE
  python -m engine.cli process FILE RUN_DIR [--mapping RECIPE.yaml]
  python -m engine.cli export RUN_DIR OUT_DIR BATCH_ID [--decisions decisions.json]
"""
from __future__ import annotations

import argparse
import json
import sys

import yaml

from .profile import apply_answers, file_questions, profile_file
from .readers import FileProblem
from .runner import ErrorBudgetExceeded, export_run, process_file


def main(argv=None):
    ap = argparse.ArgumentParser(prog="engine")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p1 = sub.add_parser("profile")
    p1.add_argument("file")
    p2 = sub.add_parser("process")
    p2.add_argument("file")
    p2.add_argument("run_dir")
    p2.add_argument("--mapping", help="recipe YAML (otherwise the suggested mapping is used)")
    p3 = sub.add_parser("export")
    p3.add_argument("run_dir")
    p3.add_argument("out_dir")
    p3.add_argument("batch_id")
    p3.add_argument("--decisions", help="JSON list of {code, fingerprint, action, value}")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "profile":
            prof = profile_file(a.file)
            prof.pop("preview")
            print(json.dumps(prof, indent=2, ensure_ascii=False))
        elif a.cmd == "process":
            prof = profile_file(a.file)
            mapping = prof["suggested_mapping"]
            if a.mapping:
                with open(a.mapping, encoding="utf-8") as f:
                    mapping = yaml.safe_load(f)["mapping"]
            q = file_questions(prof, mapping)
            for line in q["auto"]:
                print("•", line, file=sys.stderr)
            for qq in q["questions"]:
                print("? (using default)", qq["text"], file=sys.stderr)
            summary = process_file(a.file, prof["format"], mapping, apply_answers(q["defaults"], {}), a.run_dir,
                                   total_rows=prof["row_count"],
                                   progress=lambda d, t: print(f"\r{d:,}/{t or 0:,}", end="", file=sys.stderr))
            print(file=sys.stderr)
            print(json.dumps(summary, indent=2))
        elif a.cmd == "export":
            decisions = {}
            if a.decisions:
                with open(a.decisions, encoding="utf-8") as f:
                    for d in json.load(f):
                        decisions[(d["code"], d["fingerprint"])] = {"action": d["action"], "value": d.get("value")}
            print(json.dumps(export_run(a.run_dir, decisions, a.out_dir, a.batch_id), indent=2))
    except (FileProblem, ErrorBudgetExceeded) as e:
        print("Problem:", e.message, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
