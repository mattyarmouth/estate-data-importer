"""Delete uploaded files and outputs for projects marked complete more than RETENTION_DAYS ago.
Run daily, e.g. from cron: python -m api.scripts.cleanup"""
import datetime as dt
import shutil

from sqlalchemy import select

from api import services, settings
from api.db import SessionLocal, init_db, utcnow
from api.models import File, Project, Run


def main():
    init_db()
    cutoff = utcnow() - dt.timedelta(days=settings.RETENTION_DAYS)
    with SessionLocal() as db:
        projects = db.scalars(select(Project).where(Project.completed_at.is_not(None), Project.completed_at < cutoff,
                                                    Project.files_deleted_at.is_(None))).all()
        for p in projects:
            for f in db.scalars(select(File).where(File.project_id == p.id)):
                shutil.rmtree(services.upload_dir(f.id), ignore_errors=True)
                for r in db.scalars(select(Run).where(Run.file_id == f.id)):
                    shutil.rmtree(services.run_dir(r.id), ignore_errors=True)
            p.files_deleted_at = utcnow()
            print(f"Deleted files for project {p.id}")
        db.commit()


if __name__ == "__main__":
    main()
