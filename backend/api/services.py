"""Shared logic used by the API routes and the worker."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session as DBSession

from engine import config, messages
from engine.entities import contacts
from engine.issues import BLOCKER, ISSUE_TYPES, default_option
from engine.runner import iter_records
from engine.rules import text

from . import settings
from .models import Decision, File, Issue, Recipe, Run

RECOMMENDED = {"NOTES_CARD_NUMBER": "redact", "NAME_JUNK": "exclude", "ENGINE_ERROR": "exclude"}


def upload_dir(file_id: int) -> Path:
    return settings.DATA_DIR / "uploads" / str(file_id)


def run_dir(run_id: int) -> Path:
    return settings.DATA_DIR / "runs" / str(run_id)


def export_root(run_id: int) -> Path:
    return run_dir(run_id) / "exports"


def db_recipes(db: DBSession) -> list[dict]:
    out = []
    for r in db.scalars(select(Recipe).order_by(Recipe.id.desc())):
        out.append({"recipe": r.name, "match_headers": r.match_headers, "mapping": r.mapping,
                    "version": r.version, "source": f"saved:{r.id}"})
    return out


def active_decisions(db: DBSession, project_id: int) -> dict:
    """Latest non-undone decision per (code, fingerprint) for a project."""
    rows = db.scalars(select(Decision).where(Decision.project_id == project_id, Decision.undone_at.is_(None))
                      .order_by(Decision.id)).all()
    return {(d.code, d.fp): {"action": d.action, "value": d.value} for d in rows}


def load_issues(db: DBSession, run_id: int):
    """Copy issues from the run's checkpoint files into the database (idempotent)."""
    db.execute(delete(Issue).where(Issue.run_id == run_id))
    batch = []
    for rec in iter_records(run_dir(run_id)):
        for i in rec["issues"]:
            raw = i["raw"]
            if i["code"] == "NOTES_CARD_NUMBER":
                raw = text.redact_cards(raw)  # never show card numbers in the UI
            elif i["code"] == "DUPLICATE_POSSIBLE" and raw.startswith("+44"):
                raw = "0" + raw[3:]  # show UK numbers the way people write them
            batch.append({"run_id": run_id, "row": rec["row"], "legacy_id": rec.get("legacy_id"),
                          "display_name": (rec.get("name_raw") or rec.get("addressee") or "")[:300],
                          "code": i["code"], "field": i["field"][:100], "severity": i["severity"],
                          "raw": raw[:2000], "fp": i["fp"], "data": i.get("data")})
            if len(batch) >= 5000:
                db.execute(insert(Issue), batch)
                batch = []
    if batch:
        db.execute(insert(Issue), batch)
    db.commit()


def _option_list(code: str) -> list[dict]:
    rec = RECOMMENDED.get(code) or default_option(code)
    return [{"id": o, "label": messages.option_label(o), "recommended": o == rec}
            for o in ISSUE_TYPES[code][1]]


def review_groups(db: DBSession, run: Run, project_id: int) -> dict:
    decisions = active_decisions(db, project_id)
    rows = db.execute(select(Issue.code, Issue.fp, func.count(), func.min(Issue.raw), func.min(Issue.legacy_id))
                      .where(Issue.run_id == run.id).group_by(Issue.code, Issue.fp)).all()
    groups: dict[str, dict] = {}
    for code, fp, n, raw, lid in rows:
        g = groups.setdefault(code, {"code": code, "severity": ISSUE_TYPES[code][0], "records": 0,
                                     "undecided_records": 0, "values": 0, "examples": [], "actions": {}})
        g["records"] += n
        g["values"] += 1
        d = decisions.get((code, fp))
        if d:
            g["actions"][d["action"]] = g["actions"].get(d["action"], 0) + n
        else:
            g["undecided_records"] += n
            if len(g["examples"]) < 5:
                g["examples"].append({"value": raw, "reference": lid, "count": n})
    blockers, warnings = [], []
    for code, g in groups.items():
        if not g["examples"]:
            ex = db.execute(select(Issue.raw, Issue.legacy_id).where(Issue.run_id == run.id, Issue.code == code)
                            .limit(5)).all()
            g["examples"] = [{"value": r, "reference": l, "count": 1} for r, l in ex]
        out = {
            "code": code, "title": messages.issue_title(code, g["records"]),
            "description": messages.issue_description(code),
            "records": g["records"], "undecided_records": g["undecided_records"],
            "distinct_values": g["values"], "examples": g["examples"], "options": _option_list(code),
            "decided": {messages.option_label(a): n for a, n in g["actions"].items()},
            "needs_decision": g["severity"] == BLOCKER and g["undecided_records"] > 0,
        }
        (blockers if g["severity"] == BLOCKER else warnings).append(out)
    blockers.sort(key=lambda g: (-g["undecided_records"], g["code"]))
    warnings.sort(key=lambda g: (-g["records"], g["code"]))
    waiting = sum(g["undecided_records"] for g in blockers)
    health = record_health(db, run, decisions)
    changes = [{"text": messages.change_label(rule), "count": n}
               for rule, n in sorted((run.summary or {}).get("changes_by_rule", {}).items(), key=lambda x: -x[1])]
    return {"needs_decision": blockers, "for_information": warnings, "waiting_records": waiting,
            "changes": changes, "summary": _summary_counts(run), "health": health,
            "decisions": {"total": sum(g["records"] for g in blockers),
                          "decided": sum(g["records"] - g["undecided_records"] for g in blockers)}}


def record_health(db: DBSession, run: Run, decisions: dict) -> dict:
    """Per-contact outcome as things stand: ready, imported with a note, waiting for a decision, left out."""
    rows: dict[int, list] = {}
    for row, code, fp, sev in db.execute(select(Issue.row, Issue.code, Issue.fp, Issue.severity)
                                         .where(Issue.run_id == run.id)):
        rows.setdefault(row, []).append((code, fp, sev))
    waiting = left_out = with_note = 0
    for issues in rows.values():
        excluded = blocked = noted = False
        for code, fp, sev in issues:
            d = decisions.get((code, fp))
            action = d["action"] if d else (default_option(code) if sev == BLOCKER else None)
            if action == "exclude":
                excluded = True
            elif sev == BLOCKER and not action:
                blocked = True
            elif sev != BLOCKER:
                noted = True
        if excluded:
            left_out += 1
        elif blocked:
            waiting += 1
        elif noted:
            with_note += 1
    total = (run.summary or {}).get("total_rows", 0)
    return {"ready": total - waiting - left_out - with_note, "with_note": with_note, "waiting": waiting,
            "left_out": left_out, "total": total}


def _summary_counts(run: Run) -> dict:
    s = run.summary or {}
    return {"total": s.get("total_rows", 0), "clean": s.get("clean_rows", 0), "review": s.get("review_rows", 0)}


def issue_values(db: DBSession, run_id: int, project_id: int, code: str, page: int, page_size: int,
                 only_undecided: bool) -> dict:
    decisions = active_decisions(db, project_id)
    q = (select(Issue.fp, func.count(), func.min(Issue.raw), func.min(Issue.legacy_id), func.min(Issue.row))
         .where(Issue.run_id == run_id, Issue.code == code).group_by(Issue.fp).order_by(func.min(Issue.row)))
    rows = db.execute(q).all()
    items = []
    for fp, n, raw, lid, row in rows:
        d = decisions.get((code, fp))
        if only_undecided and d:
            continue
        items.append({"fingerprint": fp, "value": raw, "records": n, "reference": lid, "row": row,
                      "decision": ({"action": d["action"], "label": messages.option_label(d["action"]),
                                    "value": d["value"]} if d else None)})
    total = len(items)
    start = (page - 1) * page_size
    return {"items": items[start:start + page_size], "total": total, "page": page, "page_size": page_size,
            "title": messages.issue_title(code, sum(i["records"] for i in items)),
            "options": _option_list(code)}


def find_records(run_id: int, query: str, limit: int = 20) -> list[dict]:
    """Search a run's records by reference, name, email or postcode using DuckDB over the checkpoint files."""
    import duckdb
    rd = run_dir(run_id)
    pattern = str(rd / "chunks" / "*.jsonl")
    if not list((rd / "chunks").glob("*.jsonl")):
        return []
    con = duckdb.connect()
    try:
        sql = f"""
          SELECT "row", legacy_id, name_raw, addressee, status
          FROM read_json(?, format='newline_delimited',
               columns={{'row':'BIGINT','legacy_id':'VARCHAR','name_raw':'VARCHAR','addressee':'VARCHAR',
                        'status':'VARCHAR','emails':'VARCHAR[]','address':'STRUCT(postcode VARCHAR)'}})
          WHERE legacy_id ILIKE ? OR name_raw ILIKE ? OR addressee ILIKE ?
             OR list_contains(list_transform(emails, lambda x: lower(x)), lower(?)) OR address.postcode ILIKE ?
          ORDER BY "row" LIMIT {int(limit)}"""
        like = f"%{query}%"
        rows = con.execute(sql, [pattern, like, like, like, query.strip(), query.strip()]).fetchall()
    finally:
        con.close()
    return [{"row": r[0], "reference": r[1], "name": r[2] or r[3] or "", "status": r[4]} for r in rows]


def record_detail(db: DBSession, run: Run, file: File, row: int) -> dict | None:
    rd = run_dir(run.id)
    meta = json.loads((rd / "meta.json").read_text(encoding="utf-8"))
    chunk_no = (row - 1) // meta["chunk_size"] + 1
    path = rd / "chunks" / f"{chunk_no:06d}.jsonl"
    if not path.exists():
        return None
    rec = None
    with open(path, encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            if r["row"] == row:
                rec = r
                break
    if rec is None:
        return None
    from engine.runner import load_duplicate_issues
    rec["issues"].extend(load_duplicate_issues(rd).get(row, []))
    decisions = active_decisions(db, file.project_id)
    rec2, excl = contacts.apply_decisions(rec, decisions, config.settings()["phones"]["allow_test_ranges"])
    tpl = config.template(meta["template"])
    final, problems, render_changes = contacts.render(rec2, tpl, "—")
    if excl:
        kind, code = excl.split(":", 1)
        outcome = messages.NOT_IMPORTED_TEXT[kind].format(title=messages.short_title(code))
        status = "excluded" if kind == "excluded" else "waiting"
    else:
        outcome, status = "Will be imported", "imported"
    changes = []
    for c in rec2["changes"] + [{"rule": r, "field": "", "from": None, "to": None} for r in render_changes]:
        label = messages.change_label(c["rule"])
        if label not in [x["text"] for x in changes]:
            changes.append({"text": label, "from": c.get("from"), "to": c.get("to")})
    issues = []
    for i in rec["issues"]:
        d = decisions.get((i["code"], i["fp"]))
        raw = text.redact_cards(i["raw"]) if i["code"] == "NOTES_CARD_NUMBER" else i["raw"]
        issues.append({"text": messages.short_title(i["code"]), "value": raw,
                       "decision": messages.option_label(d["action"]) if d else None,
                       "needs_decision": i["severity"] == BLOCKER and not d})
    original = {k: (text.redact_cards(v) if isinstance(v, str) else v) for k, v in rec["raw"].items()}
    final = {k: (text.redact_cards(v) if isinstance(v, str) else v) for k, v in final.items() if k != "ImportBatchId"}
    return {"file": file.original_name, "row": rec["row"], "line": rec["line"], "reference": rec.get("legacy_id"),
            "status": status, "outcome": outcome, "original": original, "final": final, "changes": changes,
            "issues": issues}
