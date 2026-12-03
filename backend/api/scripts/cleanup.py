"""Delete uploaded files and outputs for projects marked finished more than RETENTION_DAYS ago.
The worker runs this on its own once an hour; it can also be run by hand: python -m api.scripts.cleanup"""
import datetime as dt
import logging
import shutil

from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from api import services, settings
from api.db import SessionLocal, init_db, utcnow
from api.models import File, Project, Run

log = logging.getLogger("cleanup")


def delete_expired(db: DBSession, now: dt.datetime | None = None) -> list[int]:
    """Delete the files of finished projects past their retention date. Returns the project ids cleaned."""
    cutoff = (now or utcnow()) - dt.timedelta(days=settings.RETENTION_DAYS)
    projects = db.scalars(select(Project).where(Project.completed_at.is_not(None), Project.completed_at < cutoff,
                                                Project.files_deleted_at.is_(None))).all()
    done = []
    for p in projects:
        for f in db.scalars(select(File).where(File.project_id == p.id)):
            shutil.rmtree(services.upload_dir(f.id), ignore_errors=True)
            for r in db.scalars(select(Run).where(Run.file_id == f.id)):
                shutil.rmtree(services.run_dir(r.id), ignore_errors=True)
        p.files_deleted_at = utcnow()
        db.commit()  # one project at a time, so a crash part-way never loses track of what was deleted
        log.info("deleted files for project %s", p.id)
        done.append(p.id)
    return done


def main():
    logging.basicConfig(level=logging.INFO)
    init_db()
    with SessionLocal() as db:
        print(f"Deleted files for {len(delete_expired(db))} finished project(s).")


if __name__ == "__main__":
    main()
