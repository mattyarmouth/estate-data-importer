"""A small Postgres-backed job queue: SKIP LOCKED claiming, heartbeats, and re-queueing of stale jobs
(a worker that died mid-job). Jobs resume from their own checkpoints when re-run."""
import datetime as dt

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session as DBSession

from . import settings
from .db import utcnow
from .models import Job


def enqueue(db: DBSession, type_: str, **payload) -> Job:
    job = Job(type=type_, payload=payload)
    db.add(job)
    db.flush()
    return job


def claim(db: DBSession, worker_id: str) -> Job | None:
    if db.get_bind().dialect.name == "postgresql":
        row = db.execute(text("""
            UPDATE jobs SET status='running', locked_by=:w, heartbeat_at=now(), started_at=now(),
                   attempts=attempts+1
            WHERE id = (SELECT id FROM jobs WHERE status='queued' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
            RETURNING id"""), {"w": worker_id}).first()
        db.commit()
        return db.get(Job, row[0]) if row else None
    job = db.scalar(select(Job).where(Job.status == "queued").order_by(Job.id).limit(1))
    if not job:
        return None
    job.status, job.locked_by, job.heartbeat_at, job.started_at = "running", worker_id, utcnow(), utcnow()
    job.attempts += 1
    db.commit()
    return job


def heartbeat(db: DBSession, job_id: int):
    db.execute(update(Job).where(Job.id == job_id, Job.status == "running").values(heartbeat_at=utcnow()))
    db.commit()


def reap_stale(db: DBSession) -> list[Job]:
    """Jobs whose worker stopped sending heartbeats are put back in the queue (or failed after too many tries)."""
    cutoff = utcnow() - dt.timedelta(seconds=settings.JOB_STALE_SECONDS)
    stale = db.scalars(select(Job).where(Job.status == "running", Job.heartbeat_at < cutoff)).all()
    failed = []
    for job in stale:
        if job.attempts >= settings.JOB_MAX_ATTEMPTS:
            job.status, job.error, job.finished_at = "failed", "The job stopped unexpectedly too many times.", utcnow()
            failed.append(job)
        else:
            job.status, job.locked_by = "queued", None
    db.commit()
    return failed
