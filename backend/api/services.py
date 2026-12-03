"""Shared logic used by the API routes and the worker."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session as DBSession

from engine import config, messages
from engine.entities import contacts
from engine.issues import BLOCKER, ISSUE_TYPES, PER_CONTACT, default_option, severity
from engine.rules import names, text
from engine.runner import iter_records

from . import settings
from .models import Decision, File, Issue, Recipe, Run


def upload_dir(file_id: int) -> Path:
    return settings.DATA_DIR / "uploads" / str(file_id)


def run_dir(run_id: int) -> Path:
    return settings.DATA_DIR / "runs" / str(run_id)


def export_root(run_id: int) -> Path:
    return run_dir(run_id) / "exports"


def db_recipes(db: DBSession) -> list[dict]:
    return [{"recipe": r.name, "match_headers": r.match_headers, "mapping": r.mapping,
             "version": r.version, "source": f"saved:{r.id}"}
            for r in db.scalars(select(Recipe).order_by(Recipe.id.desc()))]


def active_decisions(db: DBSession, project_id: int) -> dict:
    """Latest non-undone decision per (code, fingerprint) for a project."""
    rows = db.scalars(select(Decision).where(Decision.project_id == project_id, Decision.undone_at.is_(None))
                      .order_by(Decision.id)).all()
    return {(d.code, d.fp): {"action": d.action, "value": d.value, "source": d.source or "person", "reason": d.reason}
            for d in rows}


def record_context(rec: dict) -> dict:
    """The details a reviewer needs to recognise a contact. Card numbers are hidden."""
    a = rec.get("address") or {}
    return {
        "name": rec.get("name_raw") or rec.get("addressee") or "",
        "read_as": rec.get("addressee") or rec.get("organisation_name") or "",
        "reference": rec.get("legacy_id"), "row": rec.get("row"), "line": rec.get("line"),
        "phones": [p["national"] for p in rec.get("phones") or []],
        "emails": list(rec.get("emails") or []),
        "address": ", ".join(x for x in [a.get("line1"), a.get("line2"), a.get("town"), a.get("postcode")] if x),
        "role": rec.get("role"), "created": rec.get("created_date"),
        "notes": text.redact_cards(rec["notes"])[:300] if rec.get("notes") else None,
    }


def load_issues(db: DBSession, run_id: int):
    """Copy issues from the run's checkpoint files into the database (idempotent)."""
    from engine.runner import load_duplicate_issues
    db.execute(delete(Issue).where(Issue.run_id == run_id))
    wanted = {i["data"]["other_row"] for lst in load_duplicate_issues(run_dir(run_id)).values() for i in lst
              if i.get("data", {}).get("other_row")}
    others: dict[int, dict] = {}
    batch = []
    for rec in iter_records(run_dir(run_id)):
        ctx = record_context(rec)
        if rec["row"] in wanted:
            others[rec["row"]] = ctx
        for i in rec["issues"]:
            raw = i["raw"]
            if i["code"] == "NOTES_CARD_NUMBER":
                raw = text.redact_cards(raw)  # never show card numbers in the UI
            elif i["code"] == "DUPLICATE_POSSIBLE" and raw.startswith("+44"):
                raw = "0" + raw[3:]  # show UK numbers the way people write them
            c = ctx
            other_row = (i.get("data") or {}).get("other_row")
            if other_row:
                c = {**ctx, "other": others.get(other_row)}
            batch.append({"run_id": run_id, "row": rec["row"], "legacy_id": rec.get("legacy_id"),
                          "display_name": (rec.get("name_raw") or rec.get("addressee") or "")[:300],
                          "code": i["code"], "field": i["field"][:100], "severity": i["severity"],
                          "raw": raw[:2000], "fp": i["fp"], "data": i.get("data"), "context": c})
            if len(batch) >= 5000:
                db.execute(insert(Issue), batch)
                batch = []
    if batch:
        db.execute(insert(Issue), batch)
    db.commit()


def _option_list(code: str) -> list[dict]:
    return [{"id": o, "label": messages.option_label(o, code), "default": o == default_option(code)}
            for o in ISSUE_TYPES[code][1]]


class ChoiceError(ValueError):
    """A choice (by a person, our rules or the AI) that can't be used, with a plain-English reason."""


def check_choice(code: str, action: str, value: str | None) -> str | None:
    """Validate one choice and return the value to store. The same checks apply whoever made the choice."""
    if action not in ISSUE_TYPES[code][1]:
        raise ChoiceError("That choice isn't available for this problem.")
    if action == "edit":
        parsed = names.parse_full_name(value or "", "first_first")
        if [c for c, _ in parsed["issues"] if ISSUE_TYPES[c][0] == BLOCKER]:
            raise ChoiceError("We still can't read that name safely. Try writing it like "
                              "'Mr John Smith', 'Mr & Mrs Smith' or 'Smith Lettings Ltd'.")
        return value
    if action == "edit_value":
        ok, norm, msg = contacts.check_field_value(code, value or "", config.settings()["phones"]["allow_test_ranges"])
        if not ok:
            raise ChoiceError(msg)
        return norm
    return None


def _shared_edit(code: str, records: int, advice: dict) -> bool:
    """A typed value for a per-contact problem whose value stands for several contacts (older runs)."""
    return code in PER_CONTACT and records > 1 and advice.get("action") in ("edit", "edit_value")


RuleChoices = list[tuple[str, list[tuple[str, str, str | None, str]], dict]]


def rule_choices(db: DBSession, run_id: int, decisions: dict, code: str | None = None,
                 fingerprints: set[str] | None = None) -> RuleChoices:
    """Our rules' ready-to-apply recommendations for undecided values.
    Returns [(code, [(fingerprint, action, value, reason)], counts per fingerprint)]."""
    codes = [code] if code else list(db.scalars(select(Issue.code).where(Issue.run_id == run_id).distinct()))
    out = []
    for c in codes:
        rows = db.execute(select(Issue.fp, func.count(), func.min(Issue.id))
                          .where(Issue.run_id == run_id, Issue.code == c).group_by(Issue.fp)).all()
        counts = {fp: n for fp, n, _ in rows}
        ids = [i for fp, _, i in rows if (c, fp) not in decisions and (not fingerprints or fp in fingerprints)]
        choices = []
        for iss in db.scalars(select(Issue).where(Issue.id.in_(ids))) if ids else []:
            advice, _ = item_advice(c, iss.raw, iss.data, iss.context)
            if not (advice and advice["apply_ready"]) or _shared_edit(c, counts[iss.fp], advice):
                continue
            try:  # also re-checks typed values; confirming a default still counts as "checked"
                value = check_choice(c, advice["action"], advice.get("value"))
            except ChoiceError:
                continue
            choices.append((iss.fp, advice["action"], value, advice["reason"]))
        if choices:
            out.append((c, choices, counts))
    return out


def item_advice(code: str, raw: str, data: dict | None, ctx: dict | None) -> tuple[dict | None, dict]:
    from engine.recommend import previews, recommend
    r = recommend(code, raw, data, ctx)
    if r:
        r = {**r, "label": messages.option_label(r["action"], code)}
    return r, previews(code, raw, data)


def group_recommendation(db: DBSession, run_id: int, code: str, decisions: dict, limit: int = 1000) -> dict | None:
    """Summarise the recommendations for the undecided values in one problem group."""
    rows = db.execute(select(Issue.fp, func.count(), func.min(Issue.id))
                      .where(Issue.run_id == run_id, Issue.code == code).group_by(Issue.fp).limit(limit)).all()
    ids = [i for fp, n, i in rows if (code, fp) not in decisions]
    if not ids:
        return None
    counts = {fp: n for fp, n, _ in rows}
    actions: dict[str, dict] = {}
    applicable = 0
    for iss in db.scalars(select(Issue).where(Issue.id.in_(ids))):
        r, _ = item_advice(code, iss.raw, iss.data, iss.context)
        if not r or _shared_edit(code, counts[iss.fp], r):
            continue
        a = actions.setdefault(r["action"], {"label": r["label"], "records": 0, "reason": r["reason"],
                                            "apply_ready": 0, "reasons": set()})
        a["reasons"].add(r["reason"])
        a["records"] += counts[iss.fp]
        if r["apply_ready"]:
            a["apply_ready"] += counts[iss.fp]
            applicable += counts[iss.fp]
    if not actions:
        return None
    top = max(actions.items(), key=lambda kv: kv[1]["records"])
    reason = top[1]["reason"] if len(top[1]["reasons"]) == 1 else "Each contact below shows why."
    return {"applicable_records": applicable, "single": len(actions) == 1, "action": top[0],
            "label": top[1]["label"], "reason": reason,
            "breakdown": [{"label": v["label"], "records": v["records"]} for v in actions.values()]}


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
    blockers: list[dict] = []
    warnings: list[dict] = []
    for code, g in groups.items():
        if not g["examples"]:
            ex = db.execute(select(Issue.raw, Issue.legacy_id).where(Issue.run_id == run.id, Issue.code == code)
                            .limit(5)).all()
            g["examples"] = [{"value": r, "reference": ref, "count": 1} for r, ref in ex]
        out = {
            "code": code, "title": messages.issue_title(code, g["records"]),
            "description": messages.issue_description(code),
            "consequence": messages.consequence(code, g["severity"]),
            "severity": g["severity"],
            "recommendation": group_recommendation(db, run.id, code, decisions) if g["undecided_records"] else None,
            "records": g["records"], "undecided_records": g["undecided_records"],
            "distinct_values": g["values"], "examples": g["examples"], "options": _option_list(code),
            "decided": {messages.option_label(a, code): n for a, n in g["actions"].items()},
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
                          "decided": sum(g["records"] - g["undecided_records"] for g in blockers)},
            # Checked with older rules (for example before each contact got its own decision): offer to process again.
            "older_rules": bool(run.rules_version) and run.rules_version != config.rules_version()}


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
                 only_undecided: bool = False, status: str = "all", q: str = "") -> dict:
    """Distinct values for one problem, each with the contact's details, our advice and the current decision."""
    decisions = active_decisions(db, project_id)
    rows = db.execute(select(Issue.fp, func.count(), func.min(Issue.id))
                      .where(Issue.run_id == run_id, Issue.code == code)
                      .group_by(Issue.fp).order_by(func.min(Issue.row))).all()
    if only_undecided:
        status = "undecided"
    if status == "undecided":
        rows = [r for r in rows if (code, r[0]) not in decisions]
    elif status == "decided":
        rows = [r for r in rows if (code, r[0]) in decisions]
    elif status == "ai":
        rows = [r for r in rows if decisions.get((code, r[0]), {}).get("source") == "ai"]
    if q.strip():
        needle = q.strip().casefold()
        hits = set(db.scalars(select(Issue.fp).where(Issue.run_id == run_id, Issue.code == code,
                                                     (func.lower(Issue.raw).contains(needle)) |
                                                     (func.lower(Issue.display_name).contains(needle)) |
                                                     (func.lower(Issue.legacy_id).contains(needle)))))
        rows = [r for r in rows if r[0] in hits]
    total = len(rows)
    page_rows = rows[(page - 1) * page_size:(page - 1) * page_size + page_size]
    ids = [r[2] for r in page_rows]
    by_id = {i.id: i for i in db.scalars(select(Issue).where(Issue.id.in_(ids)))} if ids else {}
    from .ai_review import latest_note
    notes = latest_note(db, run_id, code, [r[0] for r in page_rows])
    items = []
    for fp, n, iid in page_rows:
        iss = by_id[iid]
        d = decisions.get((code, fp))
        advice, prev = item_advice(code, iss.raw, iss.data, iss.context)
        # One value standing for several contacts (a run from older rules): a name typed for one contact would be
        # given to all of them, so typing is blocked and no typed suggestion is offered.
        shared = code in PER_CONTACT and n > 1
        if advice and _shared_edit(code, n, advice):
            advice = None
        items.append({"fingerprint": fp, "value": iss.raw, "records": n, "reference": iss.legacy_id, "row": iss.row,
                      "shared": shared,
                      "context": iss.context, "recommendation": advice, "previews": prev,
                      "decision": ({"action": d["action"], "label": messages.option_label(d["action"], code),
                                    "value": d["value"], "source": d["source"], "reason": d["reason"]}
                                   if d else None),
                      "ai_note": notes.get(fp) if not d else None})
    all_records = sum(r[1] for r in rows)
    return {"items": items, "total": total, "page": page, "page_size": page_size,
            "title": messages.issue_title(code, all_records), "options": _option_list(code),
            "description": messages.issue_description(code), "consequence": messages.consequence(code, severity(code)),
            "field_kind": field_kind(code)}


def field_kind(code: str) -> str | None:
    """What sort of input the 'type the correct value' box needs."""
    if code.startswith("NAME_"):
        return "name"
    if code.startswith("DATE_"):
        return "date"
    return {"EMAIL_INVALID": "email", "EMAIL_POSSIBLE_TYPO": "email", "PHONE_DAMAGED": "phone",
            "PHONE_UNRECOGNISED": "phone", "POSTCODE_INVALID": "postcode", "ROLE_UNKNOWN": "role"}.get(code)


def left_out(db: DBSession, run: Run, project_id: int, limit: int = 500) -> dict:
    """Contacts that won't be imported as things stand: left out by choice, or still waiting."""
    decisions = active_decisions(db, project_id)
    per_row: dict[int, dict] = {}
    for iss in db.scalars(select(Issue).where(Issue.run_id == run.id).order_by(Issue.row)):
        d = decisions.get((iss.code, iss.fp))
        action = d["action"] if d else (default_option(iss.code) if iss.severity == BLOCKER else None)
        entry = per_row.setdefault(iss.row, {"row": iss.row, "reference": iss.legacy_id, "name": iss.display_name,
                                             "state": None, "reason": None, "code": None, "fingerprint": None})
        if action == "exclude":
            entry.update(state="left_out", reason=messages.short_title(iss.code), code=iss.code, fingerprint=iss.fp)
        elif iss.severity == BLOCKER and not action and entry["state"] != "left_out":
            entry.update(state="waiting", reason=messages.short_title(iss.code), code=iss.code, fingerprint=iss.fp)
    rows = [e for e in per_row.values() if e["state"]]
    return {"left_out": [e for e in rows if e["state"] == "left_out"][:limit],
            "waiting": [e for e in rows if e["state"] == "waiting"][:limit],
            "counts": {"left_out": sum(e["state"] == "left_out" for e in rows),
                       "waiting": sum(e["state"] == "waiting" for e in rows)}}


def find_records(run_id: int, query: str, limit: int = 20) -> list[dict]:
    """Search a run's records by reference, name, email or postcode using DuckDB over the checkpoint files."""
    import duckdb
    rd = run_dir(run_id)
    pattern = str(rd / "chunks" / "*.jsonl")
    if not list((rd / "chunks").glob("*.jsonl")):
        return []
    con = duckdb.connect()
    try:
        # only the integer limit is formatted into the SQL; every searched value is a bound parameter
        sql = f"""
          SELECT "row", legacy_id, name_raw, addressee, status
          FROM read_json(?, format='newline_delimited',
               columns={{'row':'BIGINT','legacy_id':'VARCHAR','name_raw':'VARCHAR','addressee':'VARCHAR',
                        'status':'VARCHAR','emails':'VARCHAR[]','address':'STRUCT(postcode VARCHAR)'}})
          WHERE legacy_id ILIKE ? ESCAPE '\\' OR name_raw ILIKE ? ESCAPE '\\' OR addressee ILIKE ? ESCAPE '\\'
             OR list_contains(list_transform(emails, lambda x: lower(x)), lower(?))
             OR address.postcode ILIKE ? ESCAPE '\\'
          ORDER BY "row" LIMIT {int(limit)}"""  # noqa: S608
        literal = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")  # % and _ mean themselves
        like = f"%{literal}%"
        rows = con.execute(sql, [pattern, like, like, like, query.strip(), literal.strip()]).fetchall()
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
    final, _problems, render_changes = contacts.render(rec2, tpl, "—")
    if excl:
        kind, code = excl.split(":", 1)
        outcome = messages.NOT_IMPORTED_TEXT[kind].format(title=messages.short_title(code))
        status = "excluded" if kind == "excluded" else "waiting"
    else:
        outcome, status = "Will be imported", "imported"
    changes: list[dict] = []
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
