"""Create (or reset) a user. Usage: python -m api.scripts.create_user EMAIL [PASSWORD]
If PASSWORD is omitted it's taken from IMPORTER_NEW_PASSWORD, or you're prompted (recommended - keeps it out of
shell history)."""
import getpass
import os
import sys

from sqlalchemy import select

from api.auth import hash_password
from api.db import SessionLocal, init_db
from api.models import User


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    email = sys.argv[1].strip().lower()
    pw = sys.argv[2] if len(sys.argv) > 2 else (os.environ.get("IMPORTER_NEW_PASSWORD")
                                                 or getpass.getpass("Password (min 12 characters): "))
    init_db()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if user:
            user.password_hash = hash_password(pw)
            print(f"Password reset for {email}")
        else:
            db.add(User(email=email, password_hash=hash_password(pw)))
            print(f"Created user {email}")
        db.commit()
    return 0


if __name__ == "__main__":
    sys.exit(main())
