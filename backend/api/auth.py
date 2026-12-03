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


_TOUCH_EVERY = dt.timedelta(minutes=15)   # how often "last used" (and a phone's expiry) is written


def browser_name(user_agent: str) -> str:
    """'Chrome on Windows' – enough for someone to recognise their own sign-ins."""
    ua = user_agent or ""
    browser = next((n for k, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"),
                                   ("Chrome/", "Chrome"), ("Safari/", "Safari")) if k in ua), "A browser")
    system = next((n for k, n in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"),
                                  ("Windows", "Windows"), ("Mac OS X", "Mac"), ("CrOS", "Chromebook"),
                                  ("Linux", "Linux")) if k in ua), None)
    return f"{browser} on {system}" if system else browser


def login(db: DBSession, email: str, password: str, ip: str, *, phone: bool = False,
          device_name: str | None = None) -> str | None:
    email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    ok = False
    try:
        ok = _ph.verify(user.password_hash if user else _DUMMY_HASH, password) and bool(user and user.is_active)
    except (VerifyMismatchError, InvalidHashError):
        ok = False
    db.add(LoginAttempt(email=email, ip=ip, success=ok))
    if not ok or user is None:
        db.commit()
        return None
    token = secrets.token_urlsafe(32)
    life = dt.timedelta(days=settings.DEVICE_SESSION_DAYS) if phone else dt.timedelta(hours=settings.SESSION_HOURS)
    name = (device_name or "").strip()[:100] or ("A phone" if phone else "A browser")
    db.add(Session(token_hash=_token_hash(token), user_id=user.id, expires_at=utcnow() + life,
                   kind="phone" if phone else "browser", device_name=name, last_used_at=utcnow()))
    audit(db, user.id, "login", kind="phone" if phone else "browser", device=name)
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


def _aware(t: dt.datetime) -> dt.datetime:
    return t.replace(tzinfo=t.tzinfo or dt.UTC)


def current_session(request: Request, db: DBSession = Depends(get_db)) -> Session:
    token = request_token(request)
    if not token:
        raise HTTPException(401, "Please sign in.")
    s = db.scalar(select(Session).where(Session.token_hash == _token_hash(token)))
    now = utcnow()
    if not s or _aware(s.expires_at) < now:
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    user = db.get(User, s.user_id)
    if not user or not user.is_active:
        raise HTTPException(401, "Please sign in.")
    if not s.last_used_at or now - _aware(s.last_used_at) > _TOUCH_EVERY:
        s.last_used_at = now
        if s.kind == "phone":   # a phone in use stays signed in; one left unused signs itself out
            s.expires_at = now + dt.timedelta(days=settings.DEVICE_SESSION_DAYS)
        db.commit()
    return s


def current_user(s: Session = Depends(current_session), db: DBSession = Depends(get_db)) -> User:
    user = db.get(User, s.user_id)
    if user is None:   # checked by current_session; kept so the type is never optional
        raise HTTPException(401, "Please sign in.")
    return user


def devices(db: DBSession, user_id: int, current_id: int) -> list[dict]:
    rows = db.scalars(select(Session).where(Session.user_id == user_id, Session.expires_at > utcnow())
                      .order_by(Session.last_used_at.desc().nullslast(), Session.created_at.desc())).all()
    return [{"id": s.id, "kind": s.kind or "browser", "name": s.device_name or "A browser",
             "signed_in_at": s.created_at.isoformat(), "last_used_at": (s.last_used_at or s.created_at).isoformat(),
             "expires_at": s.expires_at.isoformat(), "current": s.id == current_id} for s in rows]


def sign_out_device(db: DBSession, user_id: int, session_id: int) -> bool:
    s = db.get(Session, session_id)
    if not s or s.user_id != user_id:
        return False
    audit(db, user_id, "device_signed_out", target=str(session_id), kind=s.kind, device=s.device_name)
    db.delete(s)
    db.commit()
    return True
