"""
Background worker: python -m api.worker

Runs profile / process / export jobs. Sends a heartbeat while working; if the worker dies, another
worker (or this one after restart) re-queues the job and the engine resumes from its checkpoints.
Logs contain IDs and codes only - never personal data.
"""
from __future__ import annotations

import logging
import os
import signal
import socket
import threading
import time
import traceback

from engine import config
from engine.profile import file_questions, profile_file
from engine.readers import FileProblem
from engine.runner import ErrorBudgetExceeded, clear_rule_caches, export_run, process_file

from . import jobs, services
from .db import SessionLocal, get_or_fail, init_db, utcnow
from .models import AiRun, Export, File, Job, Project, Run

log = logging.getLogger("worker")
GENERIC_ERROR = ("Something went wrong while working on this file. We've recorded it. "
                 "Please try again, and use 'Something looks wrong' if it keeps happening.")


class Heartbeat(threading.Thread):
    def __init__(self, job_id: int):
        super().__init__(daemon=True)
        self.job_id, self.stop = job_id, threading.Event()

    def run(self):
        while not self.stop.wait(5):
            try:
                with SessionLocal() as db:
                    jobs.heartbeat(db, self.job_id)
            except Exception:  # noqa: BLE001 - a missed heartbeat must never stop the job itself
                log.warning("heartbeat failed for job %s", self.job_id)


def _progress_updater(model, obj_id: int, total_attr: str | None = None):
    last = [0.0]

    def cb(done, total=None):
        if time.time() - last[0] < 1.0 and done != total:
            return
        last[0] = time.time()
        with SessionLocal() as db:
            o = db.get(model, obj_id)
            o.progress_done = int(done or 0)
            if total_attr and total:
                setattr(o, total_attr, int(total))
            db.commit()
    return cb


def handle_profile(db, payload):
    f = db.get(File, payload["file_id"])
    try:
        prof = profile_file(f.stored_path, progress=_progress_updater(File, f.id),
                            recipes=services.db_recipes(db))
    except FileProblem as e:
        f.status, f.error = "failed", e.message
        db.commit()
        return
    f.profile = prof
    f.progress_done = prof["row_count"]
    if prof["recipe"]:
        f.mapping, f.recipe_name = prof["suggested_mapping"], prof["recipe"]["name"]
        f.mapping_version += 1
        f.questions = file_questions(prof, f.mapping)
        f.answers = {}
        f.status = "questions"
    else:
        f.mapping = prof["suggested_mapping"]
        f.status = "mapping"
    db.commit()


def handle_process(db, payload):
    run = db.get(Run, payload["run_id"])
    f = db.get(File, run.file_id)
    from engine.profile import apply_answers
    fd = apply_answers(f.questions["defaults"], f.answers or {})
    run.status, run.progress_total = "processing", f.profile["row_count"]
    run.rules_version = config.rules_version()
    db.commit()
    try:
        summary = process_file(f.stored_path, f.profile["format"], f.mapping, fd, services.run_dir(run.id),
                               progress=_progress_updater(Run, run.id, "progress_total"),
                               total_rows=f.profile["row_count"])
    except (FileProblem, ErrorBudgetExceeded) as e:
        run.status, run.error, run.finished_at = "failed", e.message, utcnow()
        f.status, f.error = "failed", e.message
        db.commit()
        return
    services.load_issues(db, run.id)
    run = db.get(Run, run.id)
    run.summary, run.status, run.finished_at = summary, "review", utcnow()
    run.progress_done = summary["total_rows"]
    f = db.get(File, run.file_id)
    f.status = "review"
    db.commit()


def handle_export(db, payload):
    exp = db.get(Export, payload["export_id"])
    run = db.get(Run, exp.run_id)
    f = db.get(File, run.file_id)
    project = db.get(Project, f.project_id)
    exp.status = "running"
    db.commit()
    decisions = services.active_decisions(db, f.project_id)
    manifest = export_run(services.run_dir(run.id), decisions, services.export_root(run.id), exp.batch_id,
                          customer_name=project.name, file_name=f.original_name)
    exp.manifest, exp.status = manifest, "done"
    f.status = "done"
    db.commit()


def handle_ai_review(db, payload):
    from .ai_review import run_pass
    run_pass(db, payload["ai_run_id"])


HANDLERS = {"profile": handle_profile, "process": handle_process, "export": handle_export,
            "ai_review": handle_ai_review}


def _fail_job_target(db, job: Job, message: str):
    p = job.payload
    if job.type == "profile":
        f = db.get(File, p["file_id"])
        f.status, f.error = "failed", message
    elif job.type == "process":
        run = db.get(Run, p["run_id"])
        run.status, run.error = "failed", message
        f = db.get(File, run.file_id)
        f.status, f.error = "failed", message
    elif job.type == "ai_review":
        ai = db.get(AiRun, p["ai_run_id"])
        ai.status, ai.error, ai.finished_at = "failed", message, utcnow()
    elif job.type == "export":
        exp = db.get(Export, p["export_id"])
        exp.status, exp.error = "failed", message
        run = db.get(Run, exp.run_id)
        db.get(File, run.file_id).status = "review"
    db.commit()


def run_one(worker_id: str) -> bool:
    with SessionLocal() as db:
        for failed in jobs.reap_stale(db):
            _fail_job_target(db, failed, GENERIC_ERROR)
        job = jobs.claim(db, worker_id)
        if not job:
            return False
        log.info("job %s (%s) attempt %s", job.id, job.type, job.attempts)
        hb = Heartbeat(job.id)
        hb.start()
        try:
            HANDLERS[job.type](db, job.payload)
            job = get_or_fail(db, Job, job.id)
            job.status, job.finished_at = "done", utcnow()
            db.commit()
        except Exception as exc:  # noqa: BLE001 - any failure is recorded on the job and retried, never crashes the worker
            db.rollback()
            log.error("job %s failed: %s", job.id, type(exc).__name__)
            log.debug(traceback.format_exc())
            job = get_or_fail(db, Job, job.id)
            if job.attempts >= jobs.settings.JOB_MAX_ATTEMPTS:
                job.status, job.error, job.finished_at = "failed", type(exc).__name__, utcnow()
                db.commit()
                _fail_job_target(db, job, GENERIC_ERROR)
            else:
                job.status, job.locked_by = "queued", None
                db.commit()
        finally:
            hb.stop.set()
            clear_rule_caches()  # the worker lives on between jobs; don't hold one file's values in memory
        return True


def main():
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(name)s %(message)s")
    init_db()
    worker_id = f"{socket.gethostname()}-{os.getpid()}"
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    log.info("worker %s started", worker_id)
    next_cleanup = 0.0
    while not stop.is_set():
        if time.monotonic() >= next_cleanup:
            next_cleanup = time.monotonic() + CLEANUP_EVERY_SECONDS
            run_cleanup()
        if not run_one(worker_id):
            stop.wait(float(os.environ.get("WORKER_POLL_SECONDS", "1")))


CLEANUP_EVERY_SECONDS = 3600


def run_cleanup():
    """Delete finished projects' files once they pass the retention period. Never stops the worker."""
    from api.scripts.cleanup import delete_expired
    try:
        with SessionLocal() as db:
            delete_expired(db)
    except Exception:
        log.exception("clean-up failed; will try again in an hour")


if __name__ == "__main__":
    main()
