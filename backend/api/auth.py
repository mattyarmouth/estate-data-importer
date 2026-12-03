"""Single user type: email + password (Argon2), httpOnly session cookie, login rate limiting."""
import datetime as dt
import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session as DBSession

from . import settings
from .db import get_db, utcnow
from .models import AuditLog, LoginAttempt, Session, User

COOKIE = "importer_session"
_ph = PasswordHasher()
_DUMMY_HASH = _ph.hash("timing-equaliser-not-a-password")


def hash_password(pw: str) -> str:
    if len(pw) < 12:
        raise ValueError("Passwords must be at least 12 characters.")
    return _ph.hash(pw)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def audit(db: DBSession, user_id, action: str, target: str | None = None, **detail):
    db.add(AuditLog(user_id=user_id, action=action, target=target, detail=detail or None))


def too_many_attempts(db: DBSession, email: str, ip: str) -> bool:
    """Pause sign-in after too many wrong passwords for one account (from anywhere), or from one address
    (across any accounts). Counted separately so one person's typos never block their colleagues."""
    since = utcnow() - dt.timedelta(minutes=settings.LOGIN_WINDOW_MINUTES)
    failed = (select(func.count()).select_from(LoginAttempt)
              .where(LoginAttempt.success.is_(False), LoginAttempt.at >= since))
    by_account = db.scalar(failed.where(LoginAttempt.email == email)) or 0
    if by_account >= settings.LOGIN_MAX_ATTEMPTS:
        return True
    by_address = db.scalar(failed.where(LoginAttempt.ip == ip)) or 0
    return by_address >= settings.LOGIN_MAX_ATTEMPTS_PER_IP


def login(db: DBSession, email: str, password: str, ip: str) -> str | None:
    email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    ok = False
    try:
        ok = _ph.verify(user.password_hash if user else _DUMMY_HASH, password) and bool(user and user.is_active)
    except (VerifyMismatchError, InvalidHashError):
        ok = False
    db.add(LoginAttempt(email=email, ip=ip, success=ok))
    if not ok:
        db.commit()
        return None
    token = secrets.token_urlsafe(32)
    db.add(Session(token_hash=_token_hash(token), user_id=user.id,
                   expires_at=utcnow() + dt.timedelta(hours=settings.SESSION_HOURS)))
    audit(db, user.id, "login")
    db.commit()
    return token


def logout(db: DBSession, token: str | None):
    if token:
        db.execute(delete(Session).where(Session.token_hash == _token_hash(token)))
        db.commit()


def request_token(request: Request) -> str | None:
    """The website signs in with an httpOnly cookie; the phone app sends the same kind of session token
    as a bearer header (native apps have no cross-site requests, so there's nothing for CSRF to exploit)."""
    header = request.headers.get("authorization", "")
    if header[:7].lower() == "bearer " and header[7:].strip():
        return header[7:].strip()
    return request.cookies.get(COOKIE)


def current_user(request: Request, db: DBSession = Depends(get_db)) -> User:
    token = request_token(request)
    if not token:
        raise HTTPException(401, "Please sign in.")
    s = db.scalar(select(Session).where(Session.token_hash == _token_hash(token)))
    if not s or s.expires_at.replace(tzinfo=s.expires_at.tzinfo or dt.UTC) < utcnow():
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    user = db.get(User, s.user_id)
    if not user or not user.is_active:
        raise HTTPException(401, "Please sign in.")
    return user
