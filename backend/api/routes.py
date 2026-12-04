from __future__ import annotations

import datetime as dt
import hashlib
import os
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from fastapi import File as UploadField
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session as DBSession

from engine import config, messages
from engine.issues import ISSUE_TYPES, PER_CONTACT
from engine.profile import TARGETS, file_questions, validate_mapping

from . import ai_review, auth, jobs, services, settings
from .db import get_db, utcnow
from .models import AiRun, Decision, Export, Feedback, File, Issue, Project, Recipe, Run, User

router = APIRouter(prefix="/api")


# ------------------------------------------------------------------ auth
class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=500)
    app: bool = False          # the phone app keeps the token itself instead of a cookie
    device_name: str | None = Field(default=None, max_length=100)   # shown in "Signed-in devices"


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: DBSession = Depends(get_db)):
    ip = request.client.host if request.client else "unknown"
    if auth.too_many_attempts(db, body.email.strip().lower(), ip):
        raise HTTPException(429, "Too many sign-in attempts. Please wait 15 minutes and try again.")
    device = body.device_name if body.app else auth.browser_name(request.headers.get("user-agent", ""))
    token = auth.login(db, body.email, body.password, ip, phone=body.app, device_name=device)
    if not token:
        raise HTTPException(401, "That email and password don't match. Please try again.")
    if body.app:
        return {"ok": True, "token": token}
    response.set_cookie(auth.COOKIE, token, httponly=True, secure=settings.COOKIE_SECURE, samesite="lax",
                        max_age=settings.SESSION_HOURS * 3600, path="/")
    return {"ok": True}


@router.post("/auth/logout")
def logout(request: Request, response: Response, db: DBSession = Depends(get_db)):
    auth.logout(db, auth.request_token(request))
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


@router.get("/auth/me")
def me(user: User = Depends(auth.current_user)):
    return {"id": user.id, "email": user.email, "role": user.role}


@router.get("/auth/devices")
def list_devices(s=Depends(auth.current_session), db: DBSession = Depends(get_db)):
    """Where this account is signed in: phones (30 days from last use) and browsers (8 hours)."""
    return auth.devices(db, s.user_id, s.id)


@router.delete("/auth/devices/{sid}")
def sign_out_device(sid: int, s=Depends(auth.current_session), db: DBSession = Depends(get_db)):
    if sid == s.id:
        raise HTTPException(422, "To sign out here, use Sign out.")
    if not auth.sign_out_device(db, s.user_id, sid):
        raise HTTPException(404, "That sign-in has already ended.")
    return {"ok": True, "message": "Signed out. That device will need the password to sign in again."}


# ------------------------------------------------------------------ helpers
def _project(db, pid) -> Project:
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "We couldn't find that project.")
    return p


def _file(db, fid) -> File:
    f = db.get(File, fid)
    if not f:
        raise HTTPException(404, "We couldn't find that file.")
    return f


def _run(db, rid) -> Run:
    r = db.get(Run, rid)
    if not r:
        raise HTTPException(404, "We couldn't find that run.")
    return r


def _latest_run(db, fid) -> Run | None:
    return db.scalar(select(Run).where(Run.file_id == fid).order_by(Run.id.desc()).limit(1))


def _latest_export(db, rid) -> Export | None:
    return db.scalar(select(Export).where(Export.run_id == rid).order_by(Export.id.desc()).limit(1))


def _file_out(db, f: File) -> dict:
    run = _latest_run(db, f.id)
    exp = _latest_export(db, run.id) if run else None
    prof = f.profile or {}
    waiting = None
    if run and run.status == "review":
        waiting = services.review_groups(db, run, f.project_id)["waiting_records"]
    return {"id": f.id, "name": f.original_name, "status": f.status, "error": f.error,
            "rows": prof.get("row_count"), "progress_done": f.progress_done, "size_bytes": f.size_bytes,
            "created_at": f.created_at.isoformat(), "warnings": prof.get("warnings", []),
            "recipe_name": f.recipe_name, "project_id": f.project_id,
            "run": {"id": run.id, "status": run.status, "progress_done": run.progress_done,
                    "progress_total": run.progress_total, "error": run.error, "waiting": waiting,
                    "summary": ({"total": run.summary.get("total_rows", 0),
                                 "clean": run.summary.get("clean_rows", 0),
                                 "review": run.summary.get("review_rows", 0)} if run.summary else None)}
            if run else None,
            "export": {"id": exp.id, "status": exp.status, "error": exp.error} if exp else None}


def _traffic_light(statuses: list[str]) -> str:
    if not statuses:
        return "grey"
    if "failed" in statuses:
        return "red"
    if all(s == "done" for s in statuses):
        return "green"
    if any(s in ("review", "mapping", "questions") for s in statuses):
        return "amber"
    return "grey"


# ------------------------------------------------------------------ projects
class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    source_system: str | None = Field(default=None, max_length=200)


@router.get("/projects")
def list_projects(db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    out = []
    for p in db.scalars(select(Project).order_by(Project.id.desc())):
        files = db.execute(select(File.status, File.profile).where(File.project_id == p.id)).all()
        statuses = [s for s, _ in files]
        contacts = sum((prof or {}).get("row_count", 0) for _, prof in files)
        out.append({"id": p.id, "name": p.name, "source_system": p.source_system, "files": len(statuses),
                    "files_done": statuses.count("done"), "contacts": contacts,
                    "light": _traffic_light(statuses), "created_at": p.created_at.isoformat(),
                    "completed": p.completed_at is not None})
    return out


@router.post("/projects")
def create_project(body: ProjectIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    p = Project(name=body.name.strip(), source_system=(body.source_system or "").strip() or None, created_by=user.id)
    db.add(p)
    db.flush()
    auth.audit(db, user.id, "project.create", f"project:{p.id}")
    db.commit()
    return {"id": p.id}


@router.get("/projects/{pid}")
def get_project(pid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    p = _project(db, pid)
    files = [_file_out(db, f) for f in db.scalars(select(File).where(File.project_id == pid).order_by(File.id.desc()))]
    return {"id": p.id, "name": p.name, "source_system": p.source_system, "files": files,
            "completed": p.completed_at is not None, **_retention(p)}


def _retention(p: Project) -> dict:
    """When a finished project's files will be (or were) deleted."""
    deletes_on = p.completed_at + dt.timedelta(days=settings.RETENTION_DAYS) if p.completed_at else None
    return {"completed_at": p.completed_at.isoformat() if p.completed_at else None,
            "deletes_on": deletes_on.date().isoformat() if deletes_on else None,
            "files_deleted_at": p.files_deleted_at.isoformat() if p.files_deleted_at else None,
            "retention_days": settings.RETENTION_DAYS}


class ProjectPatch(BaseModel):
    completed: bool


@router.patch("/projects/{pid}")
def patch_project(pid: int, body: ProjectPatch, db: DBSession = Depends(get_db),
                  user: User = Depends(auth.current_user)):
    p = _project(db, pid)
    if not body.completed and p.files_deleted_at:
        raise HTTPException(409, "This project's files have already been deleted, so it can't be reopened. "
                                 "Start a new project for this customer instead.")
    if body.completed and p.completed_at:
        return {"ok": True, **_retention(p)}
    p.completed_at = utcnow() if body.completed else None
    auth.audit(db, user.id, "project.complete" if body.completed else "project.reopen", f"project:{pid}")
    db.commit()
    return {"ok": True, **_retention(p)}


# ------------------------------------------------------------------ files
@router.post("/projects/{pid}/files")
def upload_file(pid: int, file: UploadFile = UploadField(...),
                db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    # A plain (not async) route runs in a worker thread, so saving a large file and the database calls
    # never pause other people's requests.
    if _project(db, pid).completed_at:
        raise HTTPException(409, "This project is marked as finished. Reopen it to add files.")
    name = Path(file.filename or "upload").name[:250]
    ext = Path(name).suffix.lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(400, "Please upload a CSV or Excel (.xlsx) file.")
    f = File(project_id=pid, original_name=name, stored_path="", sha256="", size_bytes=0, created_by=user.id)
    db.add(f)
    db.flush()
    d = services.upload_dir(f.id)
    d.mkdir(parents=True, exist_ok=True)
    dest = d / f"original{ext}"
    h, size = hashlib.sha256(), 0
    with open(dest, "wb") as out:
        while chunk := file.file.read(1 << 20):
            size += len(chunk)
            if size > settings.MAX_UPLOAD_BYTES:
                out.close()
                dest.unlink(missing_ok=True)
                db.rollback()
                limit_mb = settings.MAX_UPLOAD_BYTES // 1024 ** 2
                raise HTTPException(413, f"This file is over {limit_mb} MB, which is more than the importer accepts. "
                                         "Ask the customer to export it in parts (for example, by year).")
            h.update(chunk)
            out.write(chunk)
    os.chmod(dest, 0o440)  # originals are read-only
    f.stored_path, f.sha256, f.size_bytes = str(dest), h.hexdigest(), size
    if size == 0:
        f.status, f.error = "failed", "This file is empty."
    else:
        jobs.enqueue(db, "profile", file_id=f.id)
    auth.audit(db, user.id, "file.upload", f"file:{f.id}", sha256=f.sha256, bytes=size)
    db.commit()
    return {"id": f.id}


@router.get("/files/{fid}")
def get_file(fid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    out = _file_out(db, f)
    out["project_name"] = _project(db, f.project_id).name
    return out


@router.get("/files/{fid}/mapping")
def get_mapping(fid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    if not f.profile:
        raise HTTPException(409, "We're still checking this file.")
    prof = f.profile
    return {"columns": [{"name": c["name"], "samples": c["samples"], "filled": c["filled"]} for c in prof["columns"]],
            "targets": [{"id": t, "label": label, "multi": m} for t, label, m in TARGETS],
            "mapping": f.mapping or prof["suggested_mapping"], "recipe": prof.get("recipe"),
            "preview": {"headers": prof["headers"], "rows": prof["preview"]}, "warnings": prof["warnings"],
            "rows": prof["row_count"]}


class MappingIn(BaseModel):
    mapping: dict[str, str]
    save_recipe_as: str | None = Field(default=None, max_length=200)


@router.put("/files/{fid}/mapping")
def put_mapping(fid: int, body: MappingIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    if f.status not in ("mapping", "questions", "failed") or not f.profile:
        raise HTTPException(409, "The columns can't be changed at this stage.")
    problems = validate_mapping(body.mapping, f.profile["headers"])
    missing = [h for h in f.profile["headers"] if h not in body.mapping]
    if missing:
        problems.append(f"Choose what to do with: {', '.join(missing)}.")
    if problems:
        raise HTTPException(422, " ".join(problems))
    f.mapping = body.mapping
    f.mapping_version += 1
    f.questions = file_questions(f.profile, f.mapping)
    f.answers = {}
    f.status, f.error = "questions", None
    if body.save_recipe_as:
        existing = db.scalar(select(Recipe).where(Recipe.name == body.save_recipe_as.strip()))
        if existing:
            existing.mapping, existing.match_headers = body.mapping, f.profile["headers"]
            existing.version += 1
        else:
            db.add(Recipe(name=body.save_recipe_as.strip(), match_headers=f.profile["headers"], mapping=body.mapping,
                          created_by=user.id))
        f.recipe_name = body.save_recipe_as.strip()
    auth.audit(db, user.id, "file.mapping", f"file:{fid}", version=f.mapping_version)
    db.commit()
    return {"ok": True}


@router.get("/files/{fid}/questions")
def get_questions(fid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    if not f.questions:
        raise HTTPException(409, "Match the columns first.")
    return {"auto": f.questions["auto"], "questions": f.questions["questions"], "answers": f.answers or {},
            "recipe_name": f.recipe_name}


class AnswersIn(BaseModel):
    answers: dict[str, str]


@router.put("/files/{fid}/questions")
def put_questions(fid: int, body: AnswersIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    valid = {q["id"]: {o["id"] for o in q["options"]} for q in (f.questions or {}).get("questions", [])}
    for k, v in body.answers.items():
        if k not in valid or v not in valid[k]:
            raise HTTPException(422, "That answer isn't one of the options.")
    f.answers = body.answers
    db.commit()
    return {"ok": True}


@router.post("/files/{fid}/runs")
def start_run(fid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    f = _file(db, fid)
    # review/done: process again (e.g. with newer rules); decisions are kept by the project and carried over.
    if f.status not in ("questions", "failed", "review", "done") or not f.questions:
        raise HTTPException(409, "This file isn't ready to process.")
    unanswered = [q for q in f.questions["questions"] if q["id"] not in (f.answers or {})]
    if unanswered:
        raise HTTPException(422, "Please answer every question first.")
    run = Run(file_id=f.id, created_by=user.id, mapping_version=f.mapping_version,
              progress_total=(f.profile or {}).get("row_count", 0))
    db.add(run)
    db.flush()
    jobs.enqueue(db, "process", run_id=run.id)
    f.status, f.error = "processing", None
    auth.audit(db, user.id, "run.start", f"run:{run.id}")
    db.commit()
    return {"id": run.id}


# ------------------------------------------------------------------ runs & review
@router.get("/runs/{rid}")
def get_run(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    return {"id": r.id, "file_id": r.file_id, "status": r.status, "progress_done": r.progress_done,
            "progress_total": r.progress_total, "error": r.error}


@router.get("/runs/{rid}/issues")
def get_issues(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    if r.status != "review":
        raise HTTPException(409, "This file is still being processed.")
    return services.review_groups(db, r, f.project_id)


@router.get("/runs/{rid}/issues/{code}")
def get_issue_values(rid: int, code: str, page: int = 1, page_size: int = 25, only_undecided: bool = False,
                     status: str = "all", q: str = "",
                     db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    if code not in ISSUE_TYPES:
        raise HTTPException(404, "Unknown problem type.")
    f = _file(db, r.file_id)
    return services.issue_values(db, rid, f.project_id, code, max(1, page), min(max(1, page_size), 200),
                                 only_undecided, status if status in ("all", "undecided", "decided", "ai") else "all",
                                 q[:100])


class DecisionItem(BaseModel):
    fingerprint: str
    action: str
    value: str | None = Field(default=None, max_length=300)


class DecisionIn(BaseModel):
    code: str
    action: str | None = None
    fingerprints: list[str] | None = None
    all_undecided: bool = False
    value: str | None = Field(default=None, max_length=300)
    items: list[DecisionItem] | None = None   # different choices per value, in one go
    confirm: bool = False


NAME_CODES = {c for c in ISSUE_TYPES if c.startswith("NAME_")}


def _check_choice(code: str, action: str, value: str | None) -> str | None:
    """Validate one choice; returns the value to store. Raises a plain-English 422 when it can't be used."""
    try:
        return services.check_choice(code, action, value)
    except services.ChoiceError as e:
        raise HTTPException(422, str(e)) from None


def _decision_message(code: str, action: str, records: int) -> str:
    n = f"{records:,} contact{'s' if records != 1 else ''}"
    if action == "exclude":
        return f"{n} will be left out."
    if action in ("edit", "edit_value"):
        return f"Saved the corrected value for {n}."
    return f"{messages.option_label(action, code)} – applied to {n}."


def _save_decisions(db, f: File, rid: int, code: str, choices: list[tuple[str, str, str | None]], counts: dict,
                    user: User, confirm: bool, kind: str = "decision") -> dict:
    affected = sum(counts[fp] for fp, _, _ in choices)
    threshold = config.settings()["decisions"]["bulk_confirm_threshold"]
    if affected > threshold and not confirm:
        raise HTTPException(409, {"needs_confirmation": True, "records": affected,
                                  "message": f"This will change {affected:,} contacts. Are you sure?"})
    group = str(uuid.uuid4())
    for fp, action, value in choices:
        db.add(Decision(project_id=f.project_id, code=code, fp=fp, action=action, value=value, group_id=group,
                        records_affected=counts[fp], created_by=user.id))
    actions = {a for _, a, _ in choices}
    auth.audit(db, user.id, kind, f"run:{rid}", code=code, choice=",".join(sorted(actions)), values=len(choices),
               records=affected, group=group)
    db.commit()
    msg = (_decision_message(code, next(iter(actions)), affected) if len(actions) == 1
           else f"Applied the recommended choice to {affected:,} contacts.")
    return {"group_id": group, "records": affected, "message": msg}


@router.post("/runs/{rid}/decisions")
def decide(rid: int, body: DecisionIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    if body.code not in ISSUE_TYPES:
        raise HTTPException(422, "That choice isn't available for this problem.")
    existing = services.active_decisions(db, f.project_id)
    q = select(Issue.fp, func.count()).where(Issue.run_id == rid, Issue.code == body.code).group_by(Issue.fp)
    counts = dict(db.execute(q).all())
    if body.items:
        choices = [(it.fingerprint, it.action, _check_choice(body.code, it.action, it.value))
                   for it in body.items if it.fingerprint in counts]
    else:
        if not body.action:
            raise HTTPException(422, "Choose what to do.")
        if body.action in ("edit", "edit_value") and (not body.fingerprints or len(body.fingerprints) != 1):
            raise HTTPException(422, "Type a value for one item at a time.")
        value = _check_choice(body.code, body.action, body.value)
        if body.all_undecided:
            fps = [fp for fp in counts if (body.code, fp) not in existing]
        else:
            fps = [fp for fp in (body.fingerprints or []) if fp in counts]
        choices = [(fp, body.action, value) for fp in fps]
    if not choices:
        raise HTTPException(422, "There's nothing left to decide here.")
    if body.code in PER_CONTACT and any(a == "edit" and counts.get(fp, 1) > 1 for fp, a, _ in choices):
        raise HTTPException(422, "This value is on more than one contact, so a typed name would be given to all of "
                                 "them. Process the file again to decide each contact separately.")
    # A double-click or a second tab can send the same decision twice: don't record it again, or "Undo"
    # would appear to do nothing (the identical earlier decision would still apply).
    def same(fp: str, a: str, v: str | None) -> bool:
        d = existing.get((body.code, fp))
        return d is not None and d["action"] == a and d["value"] == v
    fresh = [(fp, a, v) for fp, a, v in choices if not same(fp, a, v)]
    if not fresh:
        return {"group_id": None, "records": 0, "message": "That was already decided."}
    return _save_decisions(db, f, rid, body.code, fresh, counts, user, body.confirm)


class ApplyRecommendationsIn(BaseModel):
    code: str | None = None
    fingerprints: list[str] | None = None
    confirm: bool = False


@router.post("/runs/{rid}/recommendations/apply")
def apply_recommendations(rid: int, body: ApplyRecommendationsIn, db: DBSession = Depends(get_db),
                          user: User = Depends(auth.current_user)):
    """Apply our recommended choice to every undecided value that has a concrete recommendation."""
    r = _run(db, rid)
    f = _file(db, r.file_id)
    if body.code and body.code not in ISSUE_TYPES:
        raise HTTPException(404, "Unknown problem type.")
    existing = services.active_decisions(db, f.project_id)
    results = services.rule_choices(db, rid, existing, body.code, set(body.fingerprints or []))
    total = sum(counts[fp] for _, ch, counts in results for fp, _, _, _ in ch)
    if not total:
        raise HTTPException(422, "There are no recommendations left to apply here.")
    threshold = config.settings()["decisions"]["bulk_confirm_threshold"]
    if total > threshold and not body.confirm:
        raise HTTPException(409, {
            "needs_confirmation": True, "records": total,
            "message": f"This will apply our recommendation to {total:,} contacts. Are you sure?"})
    group = str(uuid.uuid4())
    for code, choices, counts in results:
        for fp, action, value, reason in choices:
            db.add(Decision(project_id=f.project_id, code=code, fp=fp, action=action, value=value, group_id=group,
                            records_affected=counts[fp], created_by=user.id, source="rule", reason=reason))
    auth.audit(db, user.id, "recommendations.apply", f"run:{rid}", code=body.code, records=total, group=group)
    db.commit()
    return {"group_id": group, "records": total,
            "message": f"Applied our recommendation to {total:,} contact{'s' if total != 1 else ''}."}


class ClearIn(BaseModel):
    code: str
    fingerprints: list[str]


@router.post("/runs/{rid}/decisions/clear")
def clear_decisions(rid: int, body: ClearIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    """'Bring back': forget the decision for these values so they need deciding again."""
    r = _run(db, rid)
    f = _file(db, r.file_id)
    rows = db.scalars(select(Decision).where(Decision.project_id == f.project_id, Decision.code == body.code,
                                             Decision.fp.in_(body.fingerprints), Decision.undone_at.is_(None))).all()
    if not rows:
        raise HTTPException(404, "There was no decision to remove.")
    for d in rows:
        d.undone_at = utcnow()
    auth.audit(db, user.id, "decision.clear", f"run:{rid}", code=body.code, values=len(body.fingerprints))
    db.commit()
    return {"ok": True, "message": "Brought back – it needs a decision again."}


@router.get("/runs/{rid}/left-out")
def get_left_out(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    return services.left_out(db, r, f.project_id)


@router.get("/runs/{rid}/decision-groups")
def decision_groups(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    rows = db.execute(select(Decision.group_id, Decision.code, Decision.action, func.sum(Decision.records_affected),
                             func.max(Decision.created_at), func.max(Decision.source))
                      .where(Decision.project_id == f.project_id, Decision.undone_at.is_(None))
                      .group_by(Decision.group_id, Decision.code, Decision.action)
                      .order_by(func.max(Decision.created_at).desc()).limit(20)).all()
    return [{"group_id": g, "title": messages.short_title(c), "choice": messages.option_label(a, c), "records": n,
             "at": t.isoformat(), "source": src or "person"} for g, c, a, n, t, src in rows]


@router.post("/decision-groups/{group_id}/undo")
def undo(group_id: str, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    rows = db.scalars(select(Decision).where(Decision.group_id == group_id, Decision.undone_at.is_(None))).all()
    if not rows:
        raise HTTPException(404, "That change was already undone.")
    for d in rows:
        d.undone_at = utcnow()
    auth.audit(db, user.id, "decision.undo", group_id)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ AI pass ("sort it for me")
@router.get("/runs/{rid}/ai")
def ai_status(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    elig = ai_review.eligible(db, rid, services.active_decisions(db, f.project_id))
    latest = db.scalar(select(AiRun).where(AiRun.run_id == rid).order_by(AiRun.id.desc()))
    return {"available": settings.AI_AVAILABLE, "model": settings.AI_MODEL, "eligible": elig,
            "latest": ai_review.overview(db, latest) if latest else None}


@router.post("/runs/{rid}/ai")
def ai_start(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    if r.status != "review":
        raise HTTPException(409, "This file isn't ready for review yet.")
    if not settings.AI_AVAILABLE:
        raise HTTPException(409, "AI isn't set up on this server yet. Ask whoever looks after the server to add "
                                 "an Anthropic API key.")
    running = db.scalar(select(AiRun).where(AiRun.run_id == rid, AiRun.status.in_(["queued", "running"])))
    if running:
        return {"id": running.id}
    ai = AiRun(run_id=rid, model=settings.AI_MODEL, created_by=user.id)
    db.add(ai)
    db.flush()
    jobs.enqueue(db, "ai_review", ai_run_id=ai.id)
    auth.audit(db, user.id, "ai.start", f"run:{rid}", ai_run=ai.id, model=settings.AI_MODEL)
    db.commit()
    return {"id": ai.id}


class AiUndoIn(BaseModel):
    which: str = Field(default="ai", pattern="^(ai|all)$")


@router.post("/ai-runs/{aid}/undo")
def ai_undo(aid: int, body: AiUndoIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    ai = db.get(AiRun, aid)
    if not ai or ai.status in ("queued", "running"):
        raise HTTPException(409, "That can't be undone right now.")
    groups = [ai.ai_group] + ([ai.rule_group] if body.which == "all" else [])
    rows = db.scalars(select(Decision).where(Decision.group_id.in_([g for g in groups if g]),
                                             Decision.undone_at.is_(None))).all()
    for d in rows:
        d.undone_at = utcnow()
    auth.audit(db, user.id, "ai.undo", f"ai_run:{aid}", which=body.which, decisions=len(rows))
    db.commit()
    n = sum(d.records_affected for d in rows)
    return {"ok": True, "message": f"Undone – {n:,} contact{'s' if n != 1 else ''} need deciding again."
            if n else "There was nothing left to undo."}


# ------------------------------------------------------------------ export & results
@router.post("/runs/{rid}/exports")
def start_export(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    if r.status != "review":
        raise HTTPException(409, "This file isn't ready to export.")
    f = _file(db, r.file_id)
    running = db.scalar(select(Export).where(Export.run_id == rid, Export.status.in_(["queued", "running"])))
    if running:
        return {"id": running.id}
    n = db.scalar(select(func.count()).select_from(Export).where(Export.run_id == rid)) or 0
    exp = Export(run_id=rid, batch_id=f"P{f.project_id}-F{f.id}-R{rid}-{n + 1:02d}", created_by=user.id)
    db.add(exp)
    db.flush()
    jobs.enqueue(db, "export", export_id=exp.id)
    f.status = "exporting"
    auth.audit(db, user.id, "export.start", f"export:{exp.id}")
    db.commit()
    return {"id": exp.id}


@router.get("/runs/{rid}/results")
def results(rid: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    _run(db, rid)  # 404 if there's no such run
    exp = _latest_export(db, rid)
    out: dict[str, Any] = {"export": None}
    if exp:
        m = exp.manifest or {}
        out["export"] = {
            "id": exp.id, "status": exp.status, "error": exp.error, "batch_id": exp.batch_id,
            "counts": m.get("counts"),
            "files": [{"name": n, "rows": v["rows"], "bytes": v["bytes"], "sha256": v["sha256"],
                       "kind": "import" if n.startswith("contacts_import") else
                       ("not_imported" if n.startswith("not_imported") else "summary")}
                      for n, v in (m.get("files") or {}).items()],
            "changes": [{"text": messages.change_label(k), "count": v}
                        for k, v in sorted((m.get("changes_by_rule") or {}).items(), key=lambda x: -x[1])],
            "reasons": [{"text": messages.short_title(k) if not k.startswith("PREFLIGHT_") else "Failed import checks",
                         "count": v} for k, v in sorted((m.get("not_imported_by_reason") or {}).items(),
                                                        key=lambda x: -x[1])],
        }
    return out


# ---- phone app: the Android app is downloaded from the website; iPhones use TestFlight or the website ----
def phone_app_dir() -> Path:
    return settings.DATA_DIR / "phone-app"


def _android_meta() -> dict[str, Any] | None:
    import json
    meta, apk = phone_app_dir() / "android.json", phone_app_dir() / "data-importer.apk"
    if not apk.is_file():
        return None
    info: dict[str, Any] = json.loads(meta.read_text()) if meta.is_file() else {}
    info["size"] = apk.stat().st_size
    info.setdefault("built_at", dt.datetime.fromtimestamp(apk.stat().st_mtime, dt.UTC).isoformat())
    return info


@router.get("/phone-app")
def phone_app(user: User = Depends(auth.current_user)):
    return {"android": _android_meta()}


@router.get("/phone-app/android")
def phone_app_android(db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    info = _android_meta()
    if not info:
        raise HTTPException(404, "The Android app hasn't been built yet.")
    auth.audit(db, user.id, "phone_app.download", "android", version=info.get("version"))
    db.commit()
    name = f"data-importer-{info['version']}.apk" if info.get("version") else "data-importer.apk"
    return FileResponse(phone_app_dir() / "data-importer.apk",
                        media_type="application/vnd.android.package-archive", filename=name)


# Open to anyone (no sign-in): the public download page at /download links here, so the app can be shared with
# people who don't have a login yet. The app itself still needs a login to do anything.
@router.get("/public/phone-app")
def public_phone_app():
    info = _android_meta()
    return {"android": info and {k: info.get(k) for k in ("version", "size", "built_at", "sha256")}}


@router.get("/public/phone-app/android")
def public_phone_app_android(db: DBSession = Depends(get_db)):
    info = _android_meta()
    if not info:
        raise HTTPException(404, "The Android app hasn't been built yet.")
    auth.audit(db, None, "phone_app.download", "android", version=info.get("version"), public=True)
    db.commit()
    name = f"data-importer-{info['version']}.apk" if info.get("version") else "data-importer.apk"
    return FileResponse(phone_app_dir() / "data-importer.apk",
                        media_type="application/vnd.android.package-archive", filename=name)


@router.get("/exports/{eid}/download/{name}")
def download(eid: int, name: str, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    exp = db.get(Export, eid)
    if not exp or exp.status != "done" or name not in (exp.manifest or {}).get("files", {}):
        raise HTTPException(404, "That file isn't available.")
    path = services.export_root(exp.run_id) / exp.batch_id / name
    if not path.exists():
        raise HTTPException(410, "These files were deleted because the project was finished. "
                                 "Upload the customer's file again in a new project if you need them.")
    auth.audit(db, user.id, "export.download", f"export:{eid}", file=name)
    db.commit()
    media = "text/html" if name.endswith(".html") else "text/csv"
    return FileResponse(path, media_type=media, filename=name)


# ------------------------------------------------------------------ explain & feedback
@router.get("/projects/{pid}/explain")
def explain_search(pid: int, q: str, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    _project(db, pid)
    q = q.strip()
    if len(q) < 2:
        return []
    out: list[dict] = []
    for f in db.scalars(select(File).where(File.project_id == pid)):
        run = _latest_run(db, f.id)
        if not run or run.status != "review":
            continue
        out.extend({**hit, "run_id": run.id, "file": f.original_name} for hit in services.find_records(run.id, q))
    return out[:50]


@router.get("/runs/{rid}/records/{row}")
def record(rid: int, row: int, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    r = _run(db, rid)
    f = _file(db, r.file_id)
    d = services.record_detail(db, r, f, row)
    if not d:
        raise HTTPException(404, "We couldn't find that record.")
    return d


class FeedbackIn(BaseModel):
    page: str = Field(max_length=300)
    record_ref: str | None = Field(default=None, max_length=200)
    message: str = Field(min_length=1, max_length=5000)


@router.post("/feedback")
def feedback(body: FeedbackIn, db: DBSession = Depends(get_db), user: User = Depends(auth.current_user)):
    db.add(Feedback(user_id=user.id, page=body.page, record_ref=body.record_ref, message=body.message))
    db.commit()
    return {"ok": True}


@router.get("/health")
def health(db: DBSession = Depends(get_db)):
    db.execute(select(1))
    return {"ok": True}
