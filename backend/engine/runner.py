"""
Crash-safe processing and export.

process_file: streams the source in chunks. Each chunk is written to a temp file and renamed only
when complete, so a crash at any point leaves only whole chunks behind. Re-running with the same
run directory resumes after the last complete chunk and gives byte-identical output.

export_run: applies decisions, renders the import template, runs pre-flight checks and writes the
import CSV, a 'not imported' CSV, a customer summary and a manifest with checksums - all into a temp
folder that is renamed into place only when everything is complete.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import html
import json
import os
import shutil
import time
from array import array
from collections import Counter
from pathlib import Path
from typing import Literal

from . import config, messages
from .entities import contacts
from .issues import BLOCKER, make_issue, personalise
from .readers import FileFormat, iter_rows, sha256_file
from .rules import text

DUP_GROUP_MAX = 5  # a phone/email shared by more contacts than this is probably an office number


class ErrorBudgetExceeded(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class Cancelled(Exception):
    pass


def _atomic_write_lines(path: Path, lines: list[str]):
    """Like _atomic_write_text, without first joining everything into one big string (chunks can be ~50 MB)."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.writelines(lines)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _atomic_write_text(path: Path, content: str):
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write(content)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _chunk_path(run_dir: Path, n: int) -> Path:
    return run_dir / "chunks" / f"{n:06d}.jsonl"


def completed_chunks(run_dir: Path) -> int:
    n = 0
    while _chunk_path(run_dir, n + 1).exists():
        n += 1
    return n


def _engine_error_record(row, exc: Exception) -> dict:
    return {"row": row.index, "line": row.line, "legacy_id": None, "contact_type": None, "people": [],
            "organisation_name": None, "addressee": None, "salutation": None, "phones": [], "emails": [],
            "address": {}, "role": None, "created_date": None, "notes": None, "raw": {}, "changes": [],
            "issues": [make_issue("ENGINE_ERROR", "row", f"row {row.index}", error=type(exc).__name__)],
            "status": "review"}


def process_file(input_path: str | Path, fmt: dict, mapping: dict, file_decisions: dict, run_dir: str | Path,
                 *, template_name: str = "contacts_import_v1", progress=None, should_cancel=None,
                 total_rows: int | None = None, _fail_after_rows: int | None = None) -> dict:
    run_dir = Path(run_dir)
    (run_dir / "chunks").mkdir(parents=True, exist_ok=True)
    summary_path = run_dir / "summary.json"
    if summary_path.exists():
        return json.loads(summary_path.read_text(encoding="utf-8"))

    s = config.settings()
    chunk_size = int(s["processing"]["chunk_size"])
    meta = {"input_sha256": sha256_file(input_path), "mapping": mapping, "file_decisions": file_decisions,
            "rules_version": config.rules_version(), "chunk_size": chunk_size, "template": template_name,
            "format": fmt}
    meta_path = run_dir / "meta.json"
    if meta_path.exists():
        old = json.loads(meta_path.read_text(encoding="utf-8"))
        if {k: old.get(k) for k in meta} != meta:
            # settings changed since the crash: start again cleanly
            shutil.rmtree(run_dir / "chunks")
            (run_dir / "chunks").mkdir()
    _atomic_write_text(meta_path, json.dumps(meta, indent=2))

    tpl = config.template(template_name)
    builder = contacts.ContactBuilder(mapping, file_decisions, s)
    done_chunks = completed_chunks(run_dir)
    skip_rows = done_chunks * chunk_size
    stats: dict = {}
    _headers, rows = iter_rows(input_path, FileFormat.from_dict(fmt),
                               max_field_chars=s["processing"]["max_field_chars"],
                               max_record_lines=s["processing"]["max_record_lines"], stats=stats)
    budget_ratio = s["processing"]["error_budget_ratio"]
    budget_min = s["processing"]["min_rows_before_budget"]

    started = time.time()
    processed = 0
    errors = 0
    buf: list[str] = []
    chunk_no = done_chunks
    last_progress = 0.0

    def flush():
        nonlocal buf, chunk_no
        if not buf:
            return
        chunk_no += 1
        p = _chunk_path(run_dir, chunk_no)
        _atomic_write_lines(p, buf)
        buf = []

    for row in rows:
        if row.index <= skip_rows:
            continue
        if _fail_after_rows is not None and processed >= _fail_after_rows:
            raise RuntimeError("simulated crash")
        try:
            rec = builder.build(row)
            _, problems, _ = contacts.render(rec, tpl, "PREVIEW")
            for p in problems:
                if p["kind"] == "too_long":
                    rec["issues"].append(make_issue("VALUE_TOO_LONG", p["column"], p["value"][:300],
                                                    column=p["column"]))
            if problems:
                contacts.finalise(rec)
        except Exception as exc:  # noqa: BLE001 - isolate the row; never kill the job for one bad row
            rec = _engine_error_record(row, exc)
            errors += 1
        processed += 1
        buf.append(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
        if len(buf) >= chunk_size:
            flush()
        if processed >= budget_min and errors / processed > budget_ratio:
            raise ErrorBudgetExceeded(
                f"We stopped because {errors:,} of the first {processed:,} rows couldn't be processed. "
                "This usually means the columns were matched wrongly. Check the column matching and try again.")
        if progress and time.time() - last_progress > 0.5:
            last_progress = time.time()
            progress(skip_rows + processed, total_rows)
        if should_cancel and processed % 5000 == 0 and should_cancel():
            raise Cancelled()
    flush()

    clear_rule_caches()
    dup_count = _duplicates_pass(run_dir)
    summary = _summarise(run_dir, meta, stats, time.time() - started, dup_count)
    _atomic_write_text(summary_path, json.dumps(summary, indent=2))
    if progress:
        progress(summary["total_rows"], summary["total_rows"])
    return summary


def iter_records(run_dir: str | Path):
    run_dir = Path(run_dir)
    dups = load_duplicate_issues(run_dir)
    n = 1
    while True:
        p = _chunk_path(run_dir, n)
        if not p.exists():
            break
        with open(p, encoding="utf-8") as f:
            for line in f:
                rec = json.loads(line)
                extra = dups.get(rec["row"])
                if extra:
                    rec["issues"].extend(extra)
                yield rec
        n += 1


def load_duplicate_issues(run_dir: Path) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {}
    p = Path(run_dir) / "duplicates.jsonl"
    if p.exists():
        with open(p, encoding="utf-8") as f:
            for line in f:
                d = json.loads(line)
                out.setdefault(d["row"], []).append(d["issue"])
    return out


def _dup_name_key(r: dict) -> str:
    people = r.get("people") or []
    last = next((p.get("last_name") for p in people if p.get("last_name")), None)
    return (last or r.get("organisation_name") or "").casefold()


def clear_rule_caches():
    """Drop the per-value caches the rules keep for speed. They only help within one file."""
    from .rules import dates, emails, names, phones
    for mod in (dates, emails, names, phones):
        for obj in list(vars(mod).values()):
            if callable(getattr(obj, "cache_clear", None)):
                obj.cache_clear()


def _chunk_records(run_dir: Path):
    n = 1
    while _chunk_path(run_dir, n).exists():
        with open(_chunk_path(run_dir, n), encoding="utf-8") as f:
            for line in f:
                yield json.loads(line)
        n += 1


def _dup_keys(r: dict):
    """Every value two contacts could share: ("e", email), ("p", phone + surname), ("l", old-system reference)."""
    nk = _dup_name_key(r)
    for e in r.get("emails") or ():
        yield "e", e.casefold()
    if nk:
        for p in r.get("phones") or ():
            yield "p", f"{p['e164']}\x1f{nk}"
    lid = r.get("legacy_id")
    if lid and not lid.startswith("ROW-"):
        yield "l", lid


def _key_hash(k: str, v: str) -> int:
    """A compact 64-bit fingerprint of a key, so huge files can be counted in little memory. Only used to find
    candidates: the real values are compared afterwards, so a (vanishingly rare) clash can't create a warning."""
    return int.from_bytes(hashlib.blake2b(f"{k}\x1e{v}".encode(), digest_size=8).digest(), "big", signed=True)


def _repeated(hashes: array, max_count: int | None) -> set[int]:
    """Fingerprints that occur at least twice (and at most max_count times, if given). Sorting a compact array
    keeps memory to a few dozen bytes per value, even for millions of rows."""
    out: set[int] = set()
    values = sorted(hashes)
    i, n = 0, len(values)
    while i < n:
        j = i + 1
        while j < n and values[j] == values[i]:
            j += 1
        if j - i > 1 and (max_count is None or j - i <= max_count):
            out.add(values[i])
        i = j
    return out


def _duplicates_pass(run_dir: Path) -> int:
    """Flag (never merge) likely duplicates: same email, or same phone AND same surname,
    or the same old-system reference. Values shared by many contacts (office numbers) are ignored.
    Memory stays small on huge files: only 8-byte fingerprints are counted, and only repeated keys are kept."""
    counts = {"e": array("q"), "p": array("q"), "l": array("q")}
    for r in _chunk_records(run_dir):
        for k, v in _dup_keys(r):
            counts[k].append(_key_hash(k, v))
    repeated = (_repeated(counts["e"], DUP_GROUP_MAX) | _repeated(counts["p"], DUP_GROUP_MAX)
                | _repeated(counts["l"], None))
    del counts

    seen: dict[tuple[str, str], tuple] = {}
    found = 0
    tmp = run_dir / "duplicates.jsonl.tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as out:
        for r in (_chunk_records(run_dir) if repeated else ()):
            row, lid = r["row"], r.get("legacy_id")
            keys = [(k, v) for k, v in _dup_keys(r) if _key_hash(k, v) in repeated]
            if not keys:
                continue
            hit = None
            for kind in ("e", "p"):  # an email match is reported in preference to a phone match
                for k, v in keys:
                    if k != kind:
                        continue
                    if (k, v) in seen:
                        hit = ("email" if k == "e" else "phone", v.split("\x1f")[0], seen[(k, v)])
                        break
                    seen[(k, v)] = (row, lid)
                if hit:
                    break
            if hit:
                field, value, other = hit
                issue = personalise(make_issue("DUPLICATE_POSSIBLE", field, value, other_row=other[0],
                                               other_ref=other[1]), lid, row)
                out.write(json.dumps({"row": row, "issue": issue}, ensure_ascii=False) + "\n")
                found += 1
            if lid and ("l", lid) in keys:
                if ("l", lid) in seen:
                    out.write(json.dumps({"row": row, "issue": make_issue("LEGACY_ID_DUPLICATE", "legacy_id", lid,
                                                                          other_row=seen[("l", lid)])},
                                         ensure_ascii=False) + "\n")
                    found += 1
                else:
                    seen[("l", lid)] = row
        out.flush()
        os.fsync(out.fileno())
    os.replace(tmp, run_dir / "duplicates.jsonl")
    return found


def _summarise(run_dir: Path, meta: dict, stats: dict, seconds: float, dup_count: int) -> dict:
    total = clean = review = 0
    issue_records: Counter[str] = Counter()
    change_counts: Counter[str] = Counter()
    for rec in iter_records(run_dir):
        total += 1
        blockers = any(i["severity"] == BLOCKER for i in rec["issues"])
        if blockers:
            review += 1
        else:
            clean += 1
        for code in {i["code"] for i in rec["issues"]}:
            issue_records[code] += 1
        for rule in {c["rule"].split("@")[0] for c in rec["changes"]}:
            change_counts[rule] += 1
    return {"total_rows": total, "clean_rows": clean, "review_rows": review,
            "issues_by_code": dict(issue_records), "changes_by_rule": dict(change_counts),
            "blank_rows_skipped": stats.get("blank_rows", 0),
            "repeated_headers_skipped": stats.get("repeated_headers", 0),
            "duplicates_flagged": dup_count, "input_sha256": meta["input_sha256"],
            "rules_version": meta["rules_version"], "seconds": round(seconds, 2)}


# ------------------------------------------------------------------ export

def _hash_obj(o) -> str:
    return hashlib.sha256(json.dumps(o, sort_keys=True, default=str).encode()).hexdigest()


def export_run(run_dir: str | Path, decisions: dict, out_dir: str | Path, batch_id: str, *,
               customer_name: str = "", file_name: str = "", progress=None) -> dict:
    """decisions: {(code, fingerprint): {'action':..., 'value':...}}"""
    run_dir, out_dir = Path(run_dir), Path(out_dir)
    final_dir = out_dir / batch_id
    if (final_dir / "manifest.json").exists():
        return json.loads((final_dir / "manifest.json").read_text(encoding="utf-8"))
    meta = json.loads((run_dir / "meta.json").read_text(encoding="utf-8"))
    summary = json.loads((run_dir / "summary.json").read_text(encoding="utf-8"))
    tpl = config.template(meta["template"])
    s = config.settings()
    tmp_dir = out_dir / f".{batch_id}.tmp"
    if tmp_dir.exists():
        shutil.rmtree(tmp_dir)
    tmp_dir.mkdir(parents=True)

    import_name = tpl["file_name"].replace("{batch}", batch_id)
    not_imported_name = f"not_imported_{batch_id}.csv"
    summary_name = f"summary_{batch_id}.html"
    cols = [c["name"] for c in tpl["columns"]]
    quoting: Literal[0, 1] = csv.QUOTE_ALL if tpl.get("quote_all") else csv.QUOTE_MINIMAL

    imported = 0
    not_imported: Counter[str] = Counter()
    reasons_by_code: Counter[str] = Counter()
    change_counts: Counter[str] = Counter()
    formula_guarded = 0
    with open(tmp_dir / import_name, "w", encoding=tpl.get("encoding", "utf-8"), newline="") as fi, \
            open(tmp_dir / not_imported_name, "w", encoding="utf-8", newline="") as fn:
        wi = csv.DictWriter(fi, fieldnames=cols, quoting=quoting, lineterminator="\r\n")
        wn = csv.writer(fn, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
        wi.writeheader()
        wn.writerow(["Row in original file", "Reference", "Name as in old system", "Reason"])
        for i, rec in enumerate(iter_records(run_dir), 1):
            rec2, excl = contacts.apply_decisions(rec, decisions, s["phones"]["allow_test_ranges"])
            reason = None
            if excl:
                kind, code = excl.split(":", 1)
                reason = messages.NOT_IMPORTED_TEXT[kind].format(title=messages.short_title(code))
                not_imported[kind] += 1
                reasons_by_code[code] += 1
            else:
                row, problems, render_changes = contacts.render(rec2, tpl, batch_id)
                shorten = any(x["code"] == "VALUE_TOO_LONG" and x.get("resolved") == "shorten_move_rest_to_notes"
                              for x in rec2["issues"])
                if shorten:
                    row = contacts.shorten_to_fit(row, rec2, tpl, problems)
                    problems = [p for p in problems if p["kind"] != "too_long"]
                if problems:
                    p = problems[0]
                    if p["kind"] == "too_long":
                        reason = messages.NOT_IMPORTED_TEXT["waiting"].format(
                            title=messages.short_title("VALUE_TOO_LONG"))
                        not_imported["waiting"] += 1
                        reasons_by_code["VALUE_TOO_LONG"] += 1
                    else:
                        reason = messages.NOT_IMPORTED_TEXT[p["kind"]].format(column=p["column"], value=p["value"])
                        not_imported["preflight"] += 1
                        reasons_by_code["PREFLIGHT_" + p["kind"].upper()] += 1
                else:
                    for k, v in row.items():
                        new, changed = text.neutralise_formula(v)
                        if changed:
                            row[k] = new
                            formula_guarded += 1
                    wi.writerow(row)
                    imported += 1
                    for rule in {c["rule"].split("@")[0] for c in rec2["changes"]} | {
                            r.split("@")[0] for r in render_changes}:
                        change_counts[rule] += 1
            if reason:
                name_raw = rec.get("name_raw") or ""
                wn.writerow([rec["row"], rec.get("legacy_id") or "", text.neutralise_formula(name_raw)[0], reason])
            if progress and i % 20000 == 0:
                progress(i, summary["total_rows"])
    if formula_guarded:
        change_counts["TEXT.FORMULA_GUARD"] += formula_guarded

    total_not = sum(not_imported.values())
    counts = {"rows_in": summary["total_rows"], "imported": imported, "not_imported": total_not,
              "waiting_for_review": not_imported["waiting"], "left_out_by_choice": not_imported["excluded"],
              "failed_preflight": not_imported["preflight"]}
    if counts["rows_in"] != imported + total_not:
        shutil.rmtree(tmp_dir)
        raise RuntimeError("Reconciliation failed: rows in does not equal rows out. Nothing was exported.")

    _write_summary_html(tmp_dir / summary_name, counts, change_counts, reasons_by_code, summary, customer_name,
                        file_name, batch_id)
    files = {}
    for name, rows in [(import_name, imported), (not_imported_name, total_not), (summary_name, None)]:
        files[name] = {"sha256": sha256_file(tmp_dir / name), "rows": rows,
                       "bytes": (tmp_dir / name).stat().st_size}
    manifest = {
        "batch_id": batch_id, "created_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "template": meta["template"], "rules_version": meta["rules_version"],
        "input_sha256": meta["input_sha256"], "mapping_hash": _hash_obj(meta["mapping"]),
        "decisions_count": len(decisions),
        "decisions_hash": _hash_obj(sorted([[*k, v.get("action"), v.get("value")] for k, v in decisions.items()])),
        "counts": counts, "files": files, "changes_by_rule": dict(change_counts),
        "not_imported_by_reason": dict(reasons_by_code),
    }
    _atomic_write_text(tmp_dir / "manifest.json", json.dumps(manifest, indent=2))
    if final_dir.exists():
        shutil.rmtree(final_dir)
    os.replace(tmp_dir, final_dir)
    return manifest


def verify_manifest(export_dir: str | Path) -> bool:
    export_dir = Path(export_dir)
    m = json.loads((export_dir / "manifest.json").read_text(encoding="utf-8"))
    return all(sha256_file(export_dir / name) == f["sha256"] for name, f in m["files"].items())


def _write_summary_html(path, counts, changes, reasons, summary, customer, file_name, batch_id):
    e = html.escape
    change_rows = "".join(f"<tr><td>{e(messages.change_label(k))}</td><td>{v:,}</td></tr>"
                          for k, v in sorted(changes.items(), key=lambda x: -x[1]))
    reason_rows = "".join(
        f"<tr><td>{e(messages.short_title(k) if not k.startswith('PREFLIGHT_') else 'Failed import checks')}</td>"
        f"<td>{v:,}</td></tr>" for k, v in sorted(reasons.items(), key=lambda x: -x[1]))
    doc = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Data import summary</title>
<style>body{{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;color:#1f2937;line-height:1.5}}
table{{border-collapse:collapse;width:100%;margin:1rem 0}}
td,th{{border-bottom:1px solid #e5e7eb;padding:.4rem;text-align:left}}
.big{{font-size:1.4rem;font-weight:600}}</style></head><body>
<h1>Data import summary</h1>
<p>Customer: <strong>{e(customer)}</strong><br>File: {e(file_name)}<br>Import batch: {e(batch_id)}</p>
<table><tr><th>Contacts in your file</th><td class="big">{counts['rows_in']:,}</td></tr>
<tr><th>Contacts imported</th><td class="big">{counts['imported']:,}</td></tr>
<tr><th>Contacts not imported</th><td class="big">{counts['not_imported']:,}</td></tr></table>
<h2>Why some contacts were not imported</h2>
{('<table>' + reason_rows + '</table>') if reason_rows else '<p>Every contact was imported.</p>'}
<p>The full list is in the file <em>not_imported_{e(batch_id)}.csv</em>.</p>
<h2>What we tidied up</h2>
{('<table>' + change_rows + '</table>') if change_rows else '<p>No changes were needed.</p>'}
<p>Blank rows skipped: {summary.get('blank_rows_skipped', 0):,}.
Repeated heading rows skipped: {summary.get('repeated_headers_skipped', 0):,}.</p>
<p>Nothing was guessed: where we couldn't be sure, a person on our team checked it,
or the value was kept in the notes.</p>
</body></html>"""
    _atomic_write_text(path, doc)
