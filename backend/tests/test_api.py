"""API + worker tests against a real Postgres database (DATABASE_URL_TEST)."""
import csv
import datetime as dt
import io
import os
import tempfile

import pytest

os.environ["DATABASE_URL"] = os.environ.get("DATABASE_URL_TEST",
                                            "postgresql+psycopg://postgres@localhost:5432/importer_test")
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="importer-test-")
os.environ["COOKIE_SECURE"] = "false"
os.environ["STATIC_DIR"] = "/nonexistent"
os.environ["TRUSTED_PROXIES"] = "*"  # as on the server, where only Caddy can reach the app

from conftest import SAMPLE_CONTACTS, TORTURE
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from api import services, worker
from api.auth import hash_password
from api.db import Base, SessionLocal, engine
from api.main import app
from api.models import Job, User
from engine import config
from engine.runner import process_file

H = {"X-Requested-With": "importer"}
EMAIL, PW = "onboarding@example.com", "correct horse battery"


@pytest.fixture(scope="module", autouse=True)
def database():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        db.add(User(email=EMAIL, password_hash=hash_password(PW)))
        db.commit()
    yield


@pytest.fixture
def client():
    c = TestClient(app)
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    r = c.post("/api/auth/login", json={"email": EMAIL, "password": PW}, headers=H)
    assert r.status_code == 200
    return c


def work():
    """Run queued jobs until none are left."""
    while worker.run_one("test-worker"):
        pass


def upload(client, pid, path):
    with open(path, "rb") as f:
        r = client.post(f"/api/projects/{pid}/files", files={"file": (path.name, f, "text/csv")}, headers=H)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def new_project(client, name="Acme Lettings"):
    return client.post("/api/projects", json={"name": name, "source_system": "OldCRM"}, headers=H).json()["id"]


# ------------------------------------------------------------------ auth & security
def test_requires_login():
    c = TestClient(app)
    assert c.get("/api/projects").status_code == 401


def test_wrong_password_and_rate_limit():
    c = TestClient(app)
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    for _ in range(5):
        r = c.post("/api/auth/login", json={"email": EMAIL, "password": "wrong password!!"}, headers=H)
        assert r.status_code == 401 and "don't match" in r.json()["detail"]
    r = c.post("/api/auth/login", json={"email": EMAIL, "password": PW}, headers=H)
    assert r.status_code == 429


def _login_from(ip: str, email: str, password: str):
    return TestClient(app).post("/api/auth/login", json={"email": email, "password": password},
                                headers={**H, "X-Forwarded-For": ip})


def test_one_persons_typos_dont_lock_out_everyone():
    """Behind Caddy every request arrives from the same address. The real visitor IP must be used,
    so five wrong passwords from one person don't block other people."""
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        if not db.scalar(select(User).where(User.email == "colleague@example.com")):
            db.add(User(email="colleague@example.com", password_hash=hash_password(PW)))
        db.commit()
    for _ in range(5):
        assert _login_from("203.0.113.10", EMAIL, "wrong password!!").status_code == 401
    # the person who mistyped is paused...
    assert _login_from("203.0.113.10", EMAIL, PW).status_code == 429
    # ...but a colleague elsewhere can still sign in
    assert _login_from("198.51.100.7", "colleague@example.com", PW).status_code == 200
    with SessionLocal() as db:
        ips = set(db.scalars(text("SELECT DISTINCT ip FROM login_attempts")))
    assert ips == {"203.0.113.10", "198.51.100.7"}


def test_account_is_protected_from_guessing_across_many_ips():
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    for i in range(5):
        assert _login_from(f"203.0.113.{i + 20}", EMAIL, "wrong password!!").status_code == 401
    assert _login_from("203.0.113.99", EMAIL, PW).status_code == 429


def test_one_ip_guessing_many_accounts_is_slowed_down():
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    for i in range(20):
        _login_from("203.0.113.50", f"nobody{i}@example.com", "wrong password!!")
    assert _login_from("203.0.113.50", EMAIL, PW).status_code == 429
    assert _login_from("198.51.100.8", EMAIL, PW).status_code == 200


def test_csrf_header_required(client):
    assert client.post("/api/projects", json={"name": "x"}).status_code == 403


def test_logout_ends_session(client):
    assert client.get("/api/auth/me").status_code == 200
    client.post("/api/auth/logout", headers=H)
    assert client.get("/api/auth/me").status_code == 401


def test_session_cookie_flags():
    c = TestClient(app)
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    r = c.post("/api/auth/login", json={"email": EMAIL, "password": PW}, headers=H)
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie


def test_phone_app_signs_in_with_a_bearer_token():
    c = TestClient(app)
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.commit()
    r = c.post("/api/auth/login", json={"email": EMAIL, "password": PW, "app": True}, headers=H)
    assert r.status_code == 200 and "set-cookie" not in r.headers
    token = r.json()["token"]
    auth_h = {**H, "Authorization": f"Bearer {token}"}
    assert c.get("/api/auth/me").status_code == 401                         # no cookie was set
    assert c.get("/api/auth/me", headers=auth_h).json()["email"] == EMAIL
    assert c.get("/api/auth/me", headers={"Authorization": "Bearer nonsense"}).status_code == 401
    assert c.post("/api/projects", json={"name": "x"}, headers={"Authorization": f"Bearer {token}"}).status_code == 403
    c.post("/api/auth/logout", headers=auth_h)
    assert c.get("/api/auth/me", headers=auth_h).status_code == 401         # signing out ends it
    # the website's sign-in is unchanged: no token in the body
    assert "token" not in c.post("/api/auth/login", json={"email": EMAIL, "password": PW}, headers=H).json()


def test_phones_stay_signed_in_for_30_days_of_use_and_can_be_signed_out_from_the_website(monkeypatch):
    from api import auth as auth_mod
    from api.models import Session as Sess
    c = TestClient(app)
    with SessionLocal() as db:
        db.execute(text("DELETE FROM login_attempts"))
        db.execute(text("DELETE FROM sessions"))
        db.commit()
    phone = c.post("/api/auth/login", json={"email": EMAIL, "password": PW, "app": True, "device_name": "Jo's Pixel 8"},
                   headers=H).json()["token"]
    ph = {**H, "Authorization": f"Bearer {phone}"}
    web = TestClient(app)
    web.post("/api/auth/login", json={"email": EMAIL, "password": PW}, headers={**H, "User-Agent":
             "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"})

    listed = web.get("/api/auth/devices").json()
    assert [(d["kind"], d["name"], d["current"]) for d in listed] in (
        [("browser", "Chrome on Windows", True), ("phone", "Jo's Pixel 8", False)],
        [("phone", "Jo's Pixel 8", False), ("browser", "Chrome on Windows", True)])
    p = next(d for d in listed if d["kind"] == "phone")
    days = (dt.datetime.fromisoformat(p["expires_at"]) - dt.datetime.fromisoformat(p["signed_in_at"])).days
    assert days == 29 or days == 30                                         # phones: 30 days, browsers: 8 hours
    b = next(d for d in listed if d["kind"] == "browser")
    assert (dt.datetime.fromisoformat(b["expires_at"]) - dt.datetime.fromisoformat(b["signed_in_at"])).days == 0

    # using the phone keeps it signed in: its 30 days restart from when it was last used
    with SessionLocal() as db:
        s = db.get(Sess, p["id"])
        s.last_used_at = s.last_used_at - dt.timedelta(days=20)
        s.expires_at = s.expires_at - dt.timedelta(days=20)
        db.commit()
    assert c.get("/api/auth/me", headers=ph).status_code == 200
    with SessionLocal() as db:
        s = db.get(Sess, p["id"])
        assert auth_mod._aware(s.expires_at) > auth_mod.utcnow() + dt.timedelta(days=29)

    # a phone not used for 30 days is signed out
    with SessionLocal() as db:
        s = db.get(Sess, p["id"])
        s.expires_at = auth_mod.utcnow() - dt.timedelta(minutes=1)
        db.commit()
    assert c.get("/api/auth/me", headers=ph).status_code == 401
    assert all(d["kind"] != "phone" for d in web.get("/api/auth/devices").json())

    # a lost phone is signed out from the website
    phone = c.post("/api/auth/login", json={"email": EMAIL, "password": PW, "app": True}, headers=H).json()["token"]
    ph = {**H, "Authorization": f"Bearer {phone}"}
    lost = next(d for d in web.get("/api/auth/devices").json() if d["kind"] == "phone")
    assert lost["name"] == "A phone"
    cur = next(d for d in web.get("/api/auth/devices").json() if d["current"])
    assert web.delete(f"/api/auth/devices/{cur['id']}", headers=H).status_code == 422   # not this one, from here
    assert web.delete(f"/api/auth/devices/{lost['id']}").status_code == 403              # needs the CSRF header
    assert "Signed out" in web.delete(f"/api/auth/devices/{lost['id']}", headers=H).json()["message"]
    assert c.get("/api/auth/me", headers=ph).status_code == 401
    assert web.delete(f"/api/auth/devices/{lost['id']}", headers=H).status_code == 404

    # nobody can see or end someone else's sign-ins
    with SessionLocal() as db:
        other = User(email="someone.else@example.com", password_hash=hash_password("another long password"))
        db.add(other)
        db.commit()
    them = TestClient(app)
    them.post("/api/auth/login", json={"email": "someone.else@example.com", "password": "another long password"}, headers=H)
    mine = {d["id"] for d in web.get("/api/auth/devices").json()}
    theirs = {d["id"] for d in them.get("/api/auth/devices").json()}
    assert mine and theirs and not (mine & theirs)
    assert them.delete(f"/api/auth/devices/{next(iter(mine))}", headers=H).status_code == 404


def test_browser_names():
    from api.auth import browser_name
    assert browser_name("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18.0 Mobile Safari/604.1") == "Safari on iPhone"
    assert browser_name("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Gecko/20100101 Firefox/133.0") == "Firefox on Mac"
    assert browser_name("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0") == "Edge on Windows"
    assert browser_name("") == "A browser"


def test_phone_app_download(client, tmp_path, monkeypatch):
    from api import settings as st
    monkeypatch.setattr(st, "DATA_DIR", tmp_path)
    assert client.get("/api/phone-app").json() == {"android": None}
    assert client.get("/api/phone-app/android").status_code == 404
    (tmp_path / "phone-app").mkdir()
    (tmp_path / "phone-app" / "data-importer.apk").write_bytes(b"PK fake apk")
    (tmp_path / "phone-app" / "android.json").write_text('{"version": "1.0.0", "built_at": "2026-12-03T18:00:00+00:00"}')
    info = client.get("/api/phone-app").json()["android"]
    assert info["version"] == "1.0.0" and info["size"] == 11
    r = client.get("/api/phone-app/android")
    assert r.status_code == 200 and r.content == b"PK fake apk"
    assert r.headers["content-type"] == "application/vnd.android.package-archive"
    assert "data-importer-1.0.0.apk" in r.headers["content-disposition"]
    assert TestClient(app).get("/api/phone-app/android").status_code == 401     # signed-in people only
    # ...but the public download page works without a login, and only shows what's needed to install it
    anon = TestClient(app)
    pub = anon.get("/api/public/phone-app").json()["android"]
    assert pub["version"] == "1.0.0" and pub["size"] == len(b"PK fake apk") and set(pub) == {"version", "size", "built_at", "sha256"}
    r = anon.get("/api/public/phone-app/android")
    assert r.status_code == 200 and r.content == b"PK fake apk"
    assert r.headers["content-type"] == "application/vnd.android.package-archive"


def test_security_headers(client):
    r = client.get("/api/projects")
    assert r.headers["x-frame-options"] == "DENY" and "default-src 'self'" in r.headers["content-security-policy"]


# ------------------------------------------------------------------ full workflow
def test_full_contacts_workflow(client):
    pid = new_project(client)
    fid = upload(client, pid, SAMPLE_CONTACTS)
    assert client.get(f"/api/files/{fid}").json()["status"] == "checking"
    work()
    f = client.get(f"/api/files/{fid}").json()
    assert f["status"] == "questions" and f["recipe_name"] == "Sample old CRM - contacts" and f["rows"] == 1000
    q = client.get(f"/api/files/{fid}/questions").json()
    assert q["questions"] == [] and len(q["auto"]) == 2

    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    run = client.get(f"/api/runs/{rid}").json()
    assert run["status"] == "review" and run["progress_done"] == 1000

    rev = client.get(f"/api/runs/{rid}/issues").json()
    assert rev["waiting_records"] == 10
    codes = {g["code"]: g for g in rev["needs_decision"]}
    assert set(codes) == {"NAME_ORDER_UNCLEAR", "NAME_JUNK", "NAME_TITLES_ONLY", "NAME_EXECUTORS", "NAME_MISSING",
                          "NOTES_CARD_NUMBER"}
    assert codes["NAME_JUNK"]["title"] == "4 names don't look like real names"
    # card numbers are never shown in the UI
    assert all("4111 1111" not in e["value"] for e in codes["NOTES_CARD_NUMBER"]["examples"])
    assert codes["NOTES_CARD_NUMBER"]["recommendation"]["action"] == "redact"

    def decide(**body):
        return client.post(f"/api/runs/{rid}/decisions", json=body, headers=H)

    assert decide(code="NAME_JUNK", action="exclude", all_undecided=True).json()["records"] == 4
    vals = client.get(f"/api/runs/{rid}/issues/NAME_ORDER_UNCLEAR").json()["items"]
    taylor = next(v for v in vals if v["value"] == "Taylor Grace")
    smith = next(v for v in vals if v["value"] == "SMITH John")
    decide(code="NAME_ORDER_UNCLEAR", action="surname_first", fingerprints=[taylor["fingerprint"], smith["fingerprint"]])
    missing = client.get(f"/api/runs/{rid}/issues/NAME_MISSING").json()["items"][0]
    bad = decide(code="NAME_MISSING", action="edit", fingerprints=[missing["fingerprint"]], value="TBC")
    assert bad.status_code == 422 and "still can't read" in bad.json()["detail"]
    assert decide(code="NAME_MISSING", action="edit", fingerprints=[missing["fingerprint"]],
                  value="Mrs Jane Doe").status_code == 200
    decide(code="NOTES_CARD_NUMBER", action="redact", all_undecided=True)
    g = decide(code="NAME_EXECUTORS", action="exclude", all_undecided=True).json()["group_id"]
    # undo the last decision
    assert client.post(f"/api/decision-groups/{g}/undo", headers=H).status_code == 200
    rev = client.get(f"/api/runs/{rid}/issues").json()
    assert rev["waiting_records"] == 2  # executors (undone) + titles-only
    h = rev["health"]
    assert h["waiting"] == 2 and h["left_out"] == 4 and h["total"] == 1000
    assert h["ready"] + h["with_note"] + h["waiting"] + h["left_out"] == 1000 and h["with_note"] > 0
    assert rev["decisions"] == {"total": 10, "decided": 8}
    assert any(dg["title"] for dg in client.get(f"/api/runs/{rid}/decision-groups").json())
    assert decide(code="NAME_JUNK", action="surname_first", all_undecided=True).status_code == 422

    eid = client.post(f"/api/runs/{rid}/exports", headers=H).json()["id"]
    work()
    res = client.get(f"/api/runs/{rid}/results").json()["export"]
    assert res["status"] == "done"
    c = res["counts"]
    assert c["rows_in"] == 1000 and c["imported"] == 994 and c["left_out_by_choice"] == 4 and c["waiting_for_review"] == 2
    assert any(ch["text"].startswith("Couples were split") for ch in res["changes"])
    imp = next(x for x in res["files"] if x["kind"] == "import")
    r = client.get(f"/api/exports/{eid}/download/{imp['name']}")
    assert r.status_code == 200
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 994
    t = next(x for x in rows if x["LegacyRef"] == taylor["reference"])
    assert (t["FirstName1"], t["LastName1"]) == ("Grace", "Taylor")
    assert client.get(f"/api/exports/{eid}/download/..%2F..%2Fetc%2Fpasswd").status_code == 404
    assert client.get(f"/api/files/{fid}").json()["status"] == "done"

    # explain a record
    hits = client.get(f"/api/projects/{pid}/explain", params={"q": "Taylor Grace"}).json()
    assert hits and hits[0]["reference"] == taylor["reference"]
    d = client.get(f"/api/runs/{hits[0]['run_id']}/records/{hits[0]['row']}").json()
    assert d["status"] == "imported" and d["final"]["FirstName1"] == "Grace"
    assert d["issues"][0]["decision"] == "They're surname first – swap them"
    card = client.get(f"/api/projects/{pid}/explain", params={"q": "Helen"}).json()
    assert card
    detail = client.get(f"/api/runs/{rid}/records/{next(h for h in card if True)['row']}").json()
    assert "4111 1111 1111 1111" not in str(detail)

    assert client.post("/api/feedback", json={"page": "/explain", "record_ref": "C-1", "message": "Looks odd"},
                       headers=H).status_code == 200


def test_decisions_are_remembered_for_a_new_export_of_the_same_file(client):
    pid = new_project(client, "Repeat customer")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    client.post(f"/api/runs/{rid}/decisions", json={"code": "NAME_JUNK", "action": "exclude", "all_undecided": True},
                headers=H)
    # customer sends a fresh export before go-live
    fid2 = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid2 = client.post(f"/api/files/{fid2}/runs", headers=H).json()["id"]
    work()
    rev = client.get(f"/api/runs/{rid2}/issues").json()
    junk = next(g for g in rev["needs_decision"] if g["code"] == "NAME_JUNK")
    assert junk["undecided_records"] == 0 and rev["waiting_records"] == 6


def test_unknown_layout_needs_mapping_and_saves_recipe(client):
    pid = new_project(client, "Swapped columns Ltd")
    fid = upload(client, pid, TORTURE / "swapped_name_columns.csv")
    work()
    assert client.get(f"/api/files/{fid}").json()["status"] == "mapping"
    m = client.get(f"/api/files/{fid}/mapping").json()
    assert m["mapping"]["Forename"] == "first_name"
    bad = client.put(f"/api/files/{fid}/mapping", json={"mapping": {"ID": "legacy_id"}}, headers=H)
    assert bad.status_code == 422 and "Choose what to do with" in bad.json()["detail"]
    dup = dict(m["mapping"], Surname="first_name")
    assert "More than one column" in client.put(f"/api/files/{fid}/mapping", json={"mapping": dup},
                                                headers=H).json()["detail"]
    ok = client.put(f"/api/files/{fid}/mapping", json={"mapping": m["mapping"], "save_recipe_as": "Swapped CRM"},
                    headers=H)
    assert ok.status_code == 200
    q = client.get(f"/api/files/{fid}/questions").json()
    assert any("swapped" in a for a in q["auto"])
    # second file with the same headings goes straight past the mapping step
    fid2 = upload(client, pid, TORTURE / "swapped_name_columns.csv")
    work()
    f2 = client.get(f"/api/files/{fid2}").json()
    assert f2["status"] == "questions" and f2["recipe_name"] == "Swapped CRM"


def test_questions_must_be_answered(client):
    pid = new_project(client, "Dates Ltd")
    fid = upload(client, pid, TORTURE / "ambiguous_dates.csv")
    work()
    f = client.get(f"/api/files/{fid}").json()
    if f["status"] == "mapping":
        m = client.get(f"/api/files/{fid}/mapping").json()["mapping"]
        client.put(f"/api/files/{fid}/mapping", json={"mapping": m}, headers=H)
    q = client.get(f"/api/files/{fid}/questions").json()["questions"]
    assert q and q[0]["id"] == "date_order:Created"
    assert client.post(f"/api/files/{fid}/runs", headers=H).status_code == 422
    assert client.put(f"/api/files/{fid}/questions", json={"answers": {q[0]["id"]: "nonsense"}},
                      headers=H).status_code == 422
    client.put(f"/api/files/{fid}/questions", json={"answers": {q[0]["id"]: "mdy"}}, headers=H)
    assert client.post(f"/api/files/{fid}/runs", headers=H).status_code == 200


def test_damaged_file_fails_with_plain_message(client):
    pid = new_project(client, "Broken Ltd")
    fid = upload(client, pid, TORTURE / "unclosed_quote.csv")
    work()
    f = client.get(f"/api/files/{fid}").json()
    assert f["status"] == "failed" and "never closed" in f["error"]


def test_wrong_file_type_rejected(client):
    pid = new_project(client, "PDF Ltd")
    r = client.post(f"/api/projects/{pid}/files", files={"file": ("x.pdf", b"%PDF", "application/pdf")}, headers=H)
    assert r.status_code == 400 and "CSV or Excel" in r.json()["detail"]


def test_bulk_decision_needs_confirmation(client, monkeypatch):
    monkeypatch.setitem(config.settings()["decisions"], "bulk_confirm_threshold", 2)
    pid = new_project(client, "Bulk Ltd")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    r = client.post(f"/api/runs/{rid}/decisions", json={"code": "NAME_JUNK", "action": "exclude",
                                                         "all_undecided": True}, headers=H)
    assert r.status_code == 409 and r.json()["detail"]["needs_confirmation"] and r.json()["detail"]["records"] == 4
    r = client.post(f"/api/runs/{rid}/decisions", json={"code": "NAME_JUNK", "action": "exclude",
                                                         "all_undecided": True, "confirm": True}, headers=H)
    assert r.status_code == 200


def test_worker_crash_mid_processing_resumes_with_identical_output(client, monkeypatch):
    monkeypatch.setitem(config.settings()["processing"], "chunk_size", 150)
    pid = new_project(client, "Crash Ltd")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    # A worker claims the job, writes some checkpoints, then dies (no more heartbeats).
    with SessionLocal() as db:
        from api import jobs
        job = jobs.claim(db, "doomed-worker")
        assert job.type == "process"
        from api.models import File as F
        f = db.get(F, fid)
        from engine.profile import apply_answers
        with pytest.raises(RuntimeError):
            process_file(f.stored_path, f.profile["format"], f.mapping, apply_answers(f.questions["defaults"], {}),
                         services.run_dir(rid), _fail_after_rows=400)
        job.heartbeat_at = job.heartbeat_at - dt.timedelta(minutes=5)
        db.commit()
    assert (services.run_dir(rid) / "chunks" / "000002.jsonl").exists()
    work()  # a healthy worker notices the stale job, re-queues it and resumes from the checkpoints
    with SessionLocal() as db:
        j = db.scalar(select(Job).where(Job.payload["run_id"].as_integer() == rid))
        assert j.status == "done" and j.attempts == 2
    assert client.get(f"/api/runs/{rid}").json()["status"] == "review"
    # identical to an uninterrupted run
    fid2 = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid2 = client.post(f"/api/files/{fid2}/runs", headers=H).json()["id"]
    work()
    for i in range(1, 8):
        a = (services.run_dir(rid) / "chunks" / f"{i:06d}.jsonl").read_bytes()
        b = (services.run_dir(rid2) / "chunks" / f"{i:06d}.jsonl").read_bytes()
        assert a == b


def test_large_file_progress_updates(client, tmp_path):
    """Regression: progress callbacks during the initial check of files over 20,000 rows."""
    import subprocess
    import sys

    from conftest import REPO
    subprocess.run([sys.executable, str(REPO / "sample-data" / "generate_sample_data.py"), "--contacts", "25000",
                    "--out", str(tmp_path)], check=True, capture_output=True)
    pid = new_project(client, "Large Ltd")
    fid = upload(client, pid, tmp_path / "contacts_export.csv")
    work()
    f = client.get(f"/api/files/{fid}").json()
    assert f["status"] == "questions" and f["rows"] == 25000 and f["progress_done"] == 25000
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    assert client.get(f"/api/runs/{rid}").json()["status"] == "review"


def test_review_workflow_advice_fixes_and_bring_back(client):
    """Context, recommendations, typed-in fixes, apply-recommendations, bring back and the left-out list."""
    from conftest import REPO
    pid = new_project(client, "Review Ltd")
    fid = upload(client, pid, REPO / "sample-data" / "agency_contacts_export.csv")
    work()
    m = client.get(f"/api/files/{fid}/mapping").json()["mapping"]
    client.put(f"/api/files/{fid}/mapping", json={"mapping": m}, headers=H)
    q = client.get(f"/api/files/{fid}/questions").json()["questions"]
    client.put(f"/api/files/{fid}/questions", json={"answers": {q[0]["id"]: "dmy"}}, headers=H)
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    rev = client.get(f"/api/runs/{rid}/issues").json()
    groups = {g["code"]: g for g in rev["needs_decision"] + rev["for_information"]}
    # every group says what happens if you do nothing, and warnings now have real actions
    assert all(g["consequence"].startswith("If you do nothing") for g in groups.values())
    assert [o["id"] for o in groups["DATE_CONFLICTS_WITH_FILE_FORMAT"]["options"]] == ["use_other_order", "ok", "edit_value"]
    assert groups["DATE_CONFLICTS_WITH_FILE_FORMAT"]["recommendation"]["label"] == "Read it the other way round"
    assert groups["NAME_ORDER_UNCLEAR"]["recommendation"]["action"] == "surname_first"

    # items carry the contact's details, advice and previews of each choice
    it = client.get(f"/api/runs/{rid}/issues/NAME_ORDER_UNCLEAR").json()["items"][0]
    assert it["context"]["reference"].startswith("AG") and it["context"]["address"]
    assert it["previews"] == {"surname_first": "Grace Taylor", "first_name_first": "Taylor Grace"}
    dup = client.get(f"/api/runs/{rid}/issues/DUPLICATE_POSSIBLE").json()["items"][0]
    assert dup["context"]["other"]["name"] == dup["context"]["name"]          # shows the other contact
    assert dup["recommendation"]["action"] == "exclude"

    # typed-in values are validated and normalised
    pc = client.get(f"/api/runs/{rid}/issues/POSTCODE_INVALID").json()["items"][0]
    bad = client.post(f"/api/runs/{rid}/decisions", json={"code": "POSTCODE_INVALID", "action": "edit_value",
                                                          "fingerprints": [pc["fingerprint"]], "value": "XYZ"}, headers=H)
    assert bad.status_code == 422 and "postcode" in bad.json()["detail"]
    ok = client.post(f"/api/runs/{rid}/decisions", json={"code": "POSTCODE_INVALID", "action": "edit_value",
                                                         "fingerprints": [pc["fingerprint"]], "value": "nr302ab"}, headers=H)
    assert ok.status_code == 200 and ok.json()["message"].startswith("Saved the corrected value")

    # apply all recommendations in one go
    res = client.post(f"/api/runs/{rid}/recommendations/apply", json={}, headers=H).json()
    assert res["records"] >= 8 and res["message"].startswith("Applied our recommendation")
    rev = client.get(f"/api/runs/{rid}/issues").json()
    still = {g["code"] for g in rev["needs_decision"] if g["undecided_records"]}
    assert still <= {"NAME_JUNK", "NAME_MISSING"}  # these need a person: they have contact details but no usable name

    out = client.get(f"/api/runs/{rid}/left-out").json()
    assert any(e["code"] == "DUPLICATE_POSSIBLE" for e in out["left_out"])
    # bring the duplicate back
    d = next(e for e in out["left_out"] if e["code"] == "DUPLICATE_POSSIBLE")
    assert client.post(f"/api/runs/{rid}/decisions/clear", json={"code": d["code"], "fingerprints": [d["fingerprint"]]},
                       headers=H).status_code == 200
    out2 = client.get(f"/api/runs/{rid}/left-out").json()
    assert out2["counts"]["left_out"] == out["counts"]["left_out"] - 1

    # the fixes land in the import file
    client.post(f"/api/runs/{rid}/exports", headers=H)
    work()
    exp = client.get(f"/api/runs/{rid}/results").json()["export"]
    imp = next(x for x in exp["files"] if x["kind"] == "import")
    rows = list(csv.DictReader(io.StringIO(client.get(f"/api/exports/{exp['id']}/download/{imp['name']}").text)))
    assert any(r["Postcode"] == "NR30 2AB" for r in rows)
    assert any(r["CreatedDate"] == "25/12/2021" for r in rows)              # US date read the other way round
    assert any(r["Email"] == "jo.bloggs@hotmail.com" for r in rows)         # typo corrected
    taylor = next(r for r in rows if r["LastName1"] == "Taylor" and r["FirstName1"] == "Grace")
    assert taylor


# ------------------------------------------------------------------ finishing projects & data retention
def test_finished_projects_files_are_deleted_after_the_retention_period(client):
    from api.scripts.cleanup import delete_expired
    pid = new_project(client, "Finished customer")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    eid = client.post(f"/api/runs/{rid}/exports", headers=H).json()["id"]
    work()
    files = client.get(f"/api/runs/{rid}/results").json()["export"]["files"]
    url = f"/api/exports/{eid}/download/{files[0]['name']}"
    assert client.get(url).status_code == 200

    r = client.patch(f"/api/projects/{pid}", json={"completed": True}, headers=H).json()
    assert r["deletes_on"] and r["retention_days"] == 30
    p = client.get(f"/api/projects/{pid}").json()
    assert p["completed"] and p["files_deleted_at"] is None
    # no new files once finished
    with open(SAMPLE_CONTACTS, "rb") as f:
        blocked = client.post(f"/api/projects/{pid}/files", files={"file": ("x.csv", f, "text/csv")}, headers=H)
    assert blocked.status_code == 409 and "Reopen" in blocked.json()["detail"]

    with SessionLocal() as db:
        assert pid not in delete_expired(db)                                   # not yet due
        assert pid in delete_expired(db, now=dt.datetime.now(dt.UTC) + dt.timedelta(days=31))
    assert not services.upload_dir(fid).exists() and not services.run_dir(rid).exists()
    assert client.get(f"/api/projects/{pid}").json()["files_deleted_at"]
    gone = client.get(url)
    assert gone.status_code == 410 and "deleted" in gone.json()["detail"]
    reopen = client.patch(f"/api/projects/{pid}", json={"completed": False}, headers=H)
    assert reopen.status_code == 409


def test_finished_project_can_be_reopened_before_deletion(client):
    pid = new_project(client, "Changed their mind")
    client.patch(f"/api/projects/{pid}", json={"completed": True}, headers=H)
    assert client.patch(f"/api/projects/{pid}", json={"completed": False}, headers=H).status_code == 200
    p = client.get(f"/api/projects/{pid}").json()
    assert not p["completed"] and p["deletes_on"] is None


def test_worker_cleanup_never_crashes_the_worker(monkeypatch):
    import api.scripts.cleanup as cleanup
    monkeypatch.setattr(cleanup, "delete_expired", lambda db: 1 / 0)
    worker.run_cleanup()  # logs and carries on


# ------------------------------------------------------------------ audit follow-ups
def test_https_responses_tell_browsers_to_stay_on_https(client):
    r = client.get("/api/projects", headers={"X-Forwarded-Proto": "https", "X-Forwarded-For": "203.0.113.5"})
    assert r.headers["strict-transport-security"].startswith("max-age=")
    assert "strict-transport-security" not in client.get("/api/projects").headers  # plain http (local dev)
    assert r.headers["cache-control"] == "no-store"


def test_same_decision_sent_twice_is_recorded_once(client):
    pid = new_project(client, "Double clicker")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    fp = client.get(f"/api/runs/{rid}/issues/NAME_JUNK?status=undecided").json()["items"][0]["fingerprint"]
    body = {"code": "NAME_JUNK", "action": "exclude", "fingerprints": [fp]}
    first = client.post(f"/api/runs/{rid}/decisions", json=body, headers=H).json()
    second = client.post(f"/api/runs/{rid}/decisions", json=body, headers=H).json()
    assert first["group_id"] and second["group_id"] is None and "already decided" in second["message"]
    # so a single Undo really brings it back
    client.post(f"/api/decision-groups/{first['group_id']}/undo", headers=H)
    items = client.get(f"/api/runs/{rid}/issues/NAME_JUNK?status=undecided").json()["items"]
    assert fp in {i["fingerprint"] for i in items}


def test_search_treats_percent_and_underscore_literally(client):
    pid = new_project(client, "Wildcards")
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    client.post(f"/api/files/{fid}/runs", headers=H)
    work()
    assert client.get(f"/api/projects/{pid}/explain", params={"q": "%%"}).json() == []
    assert client.get(f"/api/projects/{pid}/explain", params={"q": "__"}).json() == []
    assert client.get(f"/api/projects/{pid}/explain", params={"q": "Taylor Grace"}).json()


# ------------------------------------------------------------------ AI pass
def _review_run(client, name):
    pid = new_project(client, name)
    fid = upload(client, pid, SAMPLE_CONTACTS)
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    return rid


def test_ai_pass_is_off_without_an_api_key(client, monkeypatch):
    from api import settings
    monkeypatch.setattr(settings, "AI_API_KEY", "")
    monkeypatch.setattr(settings, "AI_AVAILABLE", False)
    rid = _review_run(client, "No AI")
    st = client.get(f"/api/runs/{rid}/ai").json()
    assert st["available"] is False and st["eligible"]["values"] > 0
    e = st["eligible"]
    assert e["records"] == e["need_decision"] + e["worth_checking"] and e["need_decision"] > 0
    # the "need your decision" count matches the overview tile (each contact counted once)
    review = client.get(f"/api/runs/{rid}/issues").json()
    assert e["need_decision"] == review["health"]["waiting"]
    assert e["new_values"] == e["values"]                         # the AI hasn't looked at anything yet
    r = client.post(f"/api/runs/{rid}/ai", headers=H)
    assert r.status_code == 409 and "API key" in r.json()["detail"]


def test_ai_pass_rules_first_then_only_safe_confident_ai_answers(client, monkeypatch):
    import json as _json

    from api import ai_review, settings
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)
    sent = []

    def fake(code, items):
        sent.append((code, items))
        out = []
        for it in items:
            c = it.get("contact") or {}
            if code == "NAME_JUNK" and c.get("emails"):
                # invents a name that isn't in the record -> must be refused by the guard
                out.append({"id": it["id"], "action": "edit", "value": "Mr Zebedee Quux", "confidence": "high",
                            "reason": "Guessing."})
            elif code == "NAME_JUNK":
                out.append({"id": it["id"], "action": "exclude", "value": None, "confidence": "high",
                            "reason": "Not a real contact."})
            elif code == "NAME_MISSING":
                out.append({"id": it["id"], "action": "exclude", "value": None, "confidence": "medium",
                            "reason": "Probably not needed."})
            else:
                out.append({"id": it["id"], "action": "leave_for_person", "value": None, "confidence": "low",
                            "reason": "Not sure."})
        return out, {"input_tokens": 1000, "output_tokens": 200}

    monkeypatch.setattr(ai_review, "call_model", fake)
    rid = _review_run(client, "AI customer")
    before = client.get(f"/api/runs/{rid}/ai").json()
    assert before["available"] and before["latest"] is None
    aid = client.post(f"/api/runs/{rid}/ai", headers=H).json()["id"]
    work()
    ov = client.get(f"/api/runs/{rid}/ai").json()["latest"]
    assert ov["id"] == aid and ov["status"] == "done" and ov["total"] == ov["done"] > 0
    assert ov["by_rules"] > 0                                     # rules settled what they were sure of
    groups = {g["code"]: g for g in ov["groups"]}
    junk = groups["NAME_JUNK"]
    # invented name refused; "leave out" only applied where there are no contact details
    for ex in junk["left_examples"]:
        assert ex["why_not"]
    assert any("not found in the record" in (ex["why_not"] or "") or "phone number or email" in (ex["why_not"] or "")
               for ex in junk["left_examples"])
    # medium confidence is never acted on
    assert groups["NAME_MISSING"]["by_ai"] == {} and groups["NAME_MISSING"]["left"] > 0
    assert ov["left_by_ai"] > 0 and ov["cost_usd"] is not None
    # what's left has all been looked at, so another pass isn't offered for it
    elig = client.get(f"/api/runs/{rid}/ai").json()["eligible"]
    assert elig["values"] > 0 and elig["new_values"] == 0

    # the person sees the AI's suggestion and reason on what's left
    vals = client.get(f"/api/runs/{rid}/issues/NAME_MISSING?status=undecided").json()["items"]
    note = vals[0]["ai_note"]
    assert note["reason"] == "Probably not needed." and not note["applied"] and note["suggestion"] == "Leave out"

    # privacy: no notes, and phone numbers only as their last three digits
    blob = _json.dumps([its for _, its in sent], ensure_ascii=False)
    assert "notes" not in blob and "4111" not in blob
    for _, its in sent:
        for it in its:
            for side in ("contact", "other"):
                for p in (it.get(side) or {}).get("phones", []):
                    assert p.startswith("…") and len(p) <= 4

    # undo the AI's decisions only, then everything
    if ov["by_ai"]:
        assert "Undone" in client.post(f"/api/ai-runs/{aid}/undo", json={"which": "ai"}, headers=H).json()["message"]
        assert client.get(f"/api/runs/{rid}/ai").json()["latest"]["ai_undone"]
    client.post(f"/api/ai-runs/{aid}/undo", json={"which": "all"}, headers=H)
    assert client.get(f"/api/runs/{rid}/ai").json()["latest"]["rules_undone"]


def test_ai_answers_are_checked_like_a_persons(client, monkeypatch):
    from api import ai_review, settings
    from api.models import AiSuggestion
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)

    def fake(code, items):
        out = []
        for it in items:
            emails = (it.get("contact") or {}).get("emails") or []
            if code == "NAME_TITLES_ONLY" and emails:
                surname = emails[0].split("@")[0].split(".")[1].rstrip("0123456789").title()
                out.append({"id": it["id"], "action": "edit", "value": f"Mr & Mrs {surname}", "confidence": "high",
                            "reason": f"The email shows the surname is {surname}."})
            elif code == "NAME_JUNK" and it["value"] == "test test":
                # has a phone and email, so leaving it out must be refused even though it looks like a test
                out.append({"id": it["id"], "action": "exclude", "value": None, "confidence": "high",
                            "reason": "A test record."})
            elif code == "NAME_MISSING":
                out.append({"id": it["id"], "action": "delete_everything", "value": None, "confidence": "high",
                            "reason": "Not allowed."})
            else:
                out.append({"id": it["id"], "action": "leave_for_person", "value": None, "confidence": "low",
                            "reason": "Not sure."})
        return out, {"input_tokens": 10, "output_tokens": 10}

    monkeypatch.setattr(ai_review, "call_model", fake)
    rid = _review_run(client, "Checked AI")
    client.post(f"/api/runs/{rid}/ai", headers=H)
    work()
    ov = client.get(f"/api/runs/{rid}/ai").json()["latest"]
    groups = {g["code"]: g for g in ov["groups"]}
    # confident, allowed, supported by the record -> applied (with the source and reason recorded)
    assert groups["NAME_TITLES_ONLY"]["by_ai"] and groups["NAME_JUNK"]["by_ai"] == {}
    assert any("phone number or email" in (e["why_not"] or "") for e in groups["NAME_JUNK"]["left_examples"])
    decided = client.get(f"/api/runs/{rid}/issues/NAME_TITLES_ONLY?status=ai").json()["items"]
    # the "By AI" list holds only the AI's decisions - nothing undecided, nothing by rules or people
    assert decided and all(i["decision"] and i["decision"]["source"] == "ai" for i in decided)
    everything = client.get(f"/api/runs/{rid}/issues/NAME_MISSING?status=ai").json()["items"]
    assert all(i["decision"] and i["decision"]["source"] == "ai" for i in everything)
    d = decided[0]["decision"]
    assert d["source"] == "ai" and d["value"] == "Mr & Mrs Davies" and "Davies" in d["reason"]
    with SessionLocal() as db:
        bad = db.scalars(select(AiSuggestion).where(AiSuggestion.code == "NAME_MISSING",
                                                    AiSuggestion.action.is_(None))).all()
    assert bad and all(not s.applied and "isn't allowed" in s.not_applied_because for s in bad)
    # an invalid typed value is refused by the same validator people use
    from api.models import Issue
    with SessionLocal() as db:
        iss = db.scalars(select(Issue).where(Issue.run_id == rid)).first()
    assert ai_review.guard("NAME_JUNK", "edit", "Mr Made Up", iss) is not None


def test_ai_pass_survives_the_ai_service_failing(client, monkeypatch):
    from api import ai_review, settings
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)

    def down(code, items):
        raise ConnectionError("service unavailable")

    monkeypatch.setattr(ai_review, "call_model", down)
    rid = _review_run(client, "AI down")
    client.post(f"/api/runs/{rid}/ai", headers=H)
    work()
    ov = client.get(f"/api/runs/{rid}/ai").json()["latest"]
    assert ov["status"] == "failed" and "couldn't reach the AI" in ov["error"]
    from api.ai_review import explain_failure
    assert "run out of credit" in explain_failure(ValueError("Your credit balance is too low to access the API"))
    assert ov["by_rules"] > 0 and ov["by_ai"] == 0                # rules still applied; nothing guessed


def test_role_choices_must_be_real_contact_types():
    import pytest

    from api import services
    assert services.check_choice("ROLE_UNKNOWN", "edit_value", "applicant") == "applicant"
    with pytest.raises(services.ChoiceError):
        services.check_choice("ROLE_UNKNOWN", "edit_value", "wizard")


def test_ai_gets_first_go_at_safe_defaults_and_rules_still_apply_them_if_it_declines(client, monkeypatch):
    from api import ai_review, settings
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)
    seen_codes = set()

    def unsure(code, items):
        seen_codes.add(code)
        return ([{"id": it["id"], "action": "leave_for_person", "value": None, "confidence": "low",
                  "reason": "Not sure."} for it in items], {"input_tokens": 1, "output_tokens": 1})

    monkeypatch.setattr(ai_review, "call_model", unsure)
    rid = _review_run(client, "Fallback Ltd")
    client.post(f"/api/runs/{rid}/ai", headers=H)
    work()
    ov = client.get(f"/api/runs/{rid}/ai").json()["latest"]
    # values whose only rule answer was "keep both" / "keep as it is" were offered to the AI first...
    assert "DUPLICATE_POSSIBLE" in seen_codes
    # ...and because it declined, the safe default was applied by our rules - nothing extra left for people
    dup = client.get(f"/api/runs/{rid}/issues/DUPLICATE_POSSIBLE?status=all").json()["items"]
    assert dup and all(i["decision"] and i["decision"]["source"] in ("rule", "person") for i in dup)
    groups = {g["code"]: g for g in ov["groups"]}
    assert groups["DUPLICATE_POSSIBLE"]["left"] == 0 and groups["DUPLICATE_POSSIBLE"]["by_rules"]


def test_a_retried_ai_pass_doesnt_duplicate_anything(client, monkeypatch):
    from sqlalchemy import func as sfunc

    from api import ai_review, settings
    from api.models import AiRun, AiSuggestion, Decision
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)
    monkeypatch.setattr(ai_review, "call_model", ai_review.fake_model)
    rid = _review_run(client, "Retry Ltd")
    aid = client.post(f"/api/runs/{rid}/ai", headers=H).json()["id"]
    work()
    with SessionLocal() as db:
        first = (db.scalar(select(sfunc.count()).select_from(Decision).where(Decision.undone_at.is_(None))),
                 db.scalar(select(sfunc.count()).select_from(AiSuggestion).where(AiSuggestion.ai_run_id == aid)))
        groups = (db.get(AiRun, aid).rule_group, db.get(AiRun, aid).ai_group)
        ai_review.run_pass(db, aid)          # as if the worker had restarted and run the job again
        again = (db.scalar(select(sfunc.count()).select_from(Decision).where(Decision.undone_at.is_(None))),
                 db.scalar(select(sfunc.count()).select_from(AiSuggestion).where(AiSuggestion.ai_run_id == aid)))
        assert (db.get(AiRun, aid).rule_group, db.get(AiRun, aid).ai_group) == groups
    assert again[0] == first[0]                      # no extra decisions
    assert again[1] <= first[1]                      # suggestions recalculated, not stacked up


# ------------------------------------------------------------------ per-contact decisions (regression)
def _shared_junk_file(tmp_path):
    """Three different people all called 'TBC', plus two genuinely identical 'Taylor Grace' values."""
    p = tmp_path / "shared_values.csv"
    p.write_text(
        "ContactID,Fullname,Tel1,Tel2,Email,Addr1,Addr2,Town,County,PCode,ContactType,Created,Notes\r\n"
        "C-1,TBC,07700 900101,,richard.johnson@example.com,1 High St,,Leeds,,LS1 1AA,Tenant,25/02/2020,\r\n"
        "C-2,TBC,07700 900102,,jack.turner@example.com,2 High St,,Leeds,,LS1 1AA,Tenant,25/02/2020,\r\n"
        "C-3,TBC,07700 900103,,amy.patel@example.com,3 High St,,Leeds,,LS1 1AA,Tenant,25/02/2020,\r\n"
        "C-4,Mr John Smith,07700 900104,,john.smith@example.com,4 High St,,Leeds,,LS1 1AA,Tenant,25/02/2020,\r\n",
        encoding="utf-8")
    return p


def test_junk_names_on_different_contacts_are_decided_one_contact_at_a_time(client, tmp_path):
    pid = new_project(client, "Shared values")
    fid = upload(client, pid, _shared_junk_file(tmp_path))
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    items = client.get(f"/api/runs/{rid}/issues/NAME_JUNK?status=all").json()["items"]
    # three separate items, one per contact - not one item covering all three
    assert len(items) == 3 and all(i["records"] == 1 for i in items)


def test_file_from_older_rules_can_be_processed_again_and_shared_values_offer_no_typed_name(client, tmp_path):
    from api.models import Issue, Run
    pid = new_project(client, "Older rules")
    fid = upload(client, pid, _shared_junk_file(tmp_path))
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    # make it look like a run from before each contact got its own decision: one item for all three 'TBC's
    with SessionLocal() as db:
        db.query(Issue).filter(Issue.run_id == rid, Issue.code == "NAME_JUNK").update({Issue.fp: "legacy-tbc"})
        db.get(Run, rid).rules_version = "contacts-1.0.0"
        db.commit()
    assert client.get(f"/api/runs/{rid}/issues").json()["older_rules"] is True
    [item] = client.get(f"/api/runs/{rid}/issues/NAME_JUNK?status=all").json()["items"]
    assert item["records"] == 3 and item["shared"] is True
    assert item["recommendation"] is None or item["recommendation"]["action"] not in ("edit", "edit_value")
    # our rules never type one name for all three, even when asked to apply everything
    client.post(f"/api/runs/{rid}/recommendations/apply", json={"confirm": True}, headers=H)
    [item] = client.get(f"/api/runs/{rid}/issues/NAME_JUNK?status=all").json()["items"]
    assert item["decision"] is None or item["decision"]["action"] not in ("edit", "edit_value")
    # processing again from the review step gives each contact its own item, with the current rules
    r = client.post(f"/api/files/{fid}/runs", headers=H)
    assert r.status_code == 200, r.text
    work()
    new = r.json()["id"]
    assert client.get(f"/api/runs/{new}/issues").json()["older_rules"] is False
    items = client.get(f"/api/runs/{new}/issues/NAME_JUNK?status=all").json()["items"]
    assert len(items) == 3 and not any(i["shared"] for i in items)


def test_ai_names_each_contact_from_its_own_email_never_one_name_for_all(client, tmp_path, monkeypatch):
    from api import ai_review, settings
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)

    def from_own_email(code, items):
        out = []
        for it in items:
            emails = (it.get("contact") or {}).get("emails") or []
            if code == "NAME_JUNK" and emails:
                first, last = emails[0].split("@")[0].split(".")
                out.append({"id": it["id"], "action": "edit", "value": f"{first.title()} {last.title()}",
                            "confidence": "high", "reason": "The email shows the name."})
            else:
                out.append({"id": it["id"], "action": "leave_for_person", "value": None, "confidence": "low",
                            "reason": "Not sure."})
        return out, {"input_tokens": 1, "output_tokens": 1}

    monkeypatch.setattr(ai_review, "call_model", from_own_email)
    pid = new_project(client, "Own names")
    fid = upload(client, pid, _shared_junk_file(tmp_path))
    work()
    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    client.post(f"/api/runs/{rid}/ai", headers=H)
    work()
    names_by_row = {}
    for row in (1, 2, 3):
        rec = client.get(f"/api/runs/{rid}/records/{row}").json()
        names_by_row[row] = rec["after"]["addressee"] if "after" in rec else str(rec)
    assert "Richard Johnson" in names_by_row[1]
    assert "Jack Turner" in names_by_row[2]
    assert "Amy Patel" in names_by_row[3]


def test_ai_never_types_a_name_for_a_value_shared_by_several_contacts():
    from types import SimpleNamespace

    from api.ai_review import guard
    iss = SimpleNamespace(raw="TBC", context={"emails": ["richard.johnson@example.com"], "phones": []})
    assert "3 different contacts" in guard("NAME_JUNK", "edit", "Richard Johnson", iss, records=3)
    assert guard("NAME_JUNK", "edit", "Richard Johnson", iss, records=1) is None
    # value-level problems are fine to decide once for every repeat
    assert guard("ROLE_UNKNOWN", "edit_value", "applicant", iss, records=40) is None


def test_engine_gives_per_contact_problems_their_own_fingerprint():
    from engine.issues import make_issue, personalise
    a = personalise(make_issue("NAME_JUNK", "name", "TBC"), "C-1", 1)
    b = personalise(make_issue("NAME_JUNK", "name", "TBC"), "C-2", 2)
    c = personalise(make_issue("ROLE_UNKNOWN", "role", "Lead"), "C-1", 1)
    d = personalise(make_issue("ROLE_UNKNOWN", "role", "Lead"), "C-2", 2)
    assert a["fp"] != b["fp"] and c["fp"] == d["fp"]


# ------------------------------------------------------------------ the contract with the website and phone app
CONTRACT = __import__("conftest").REPO / "shared" / "contract" / "responses.json"
# maps whose keys are data (issue codes, column names, choices…) rather than field names
_DATA_KEYS = {"decided", "by_rules", "by_ai", "previews", "mapping", "original", "final", "answers"}
_KEEP = 6  # list items kept per list, so the recording stays small and reviewable


def _trim(v):
    if isinstance(v, dict):
        return {k: _trim(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_trim(x) for x in v[:_KEEP]]
    return v


def _shape(v, path="$", out=None):
    """Every (path, kind) in a response: the structure the apps rely on, without the data."""
    out = set() if out is None else out
    kind = {dict: "object", list: "array", str: "string", bool: "boolean", type(None): "null"}.get(type(v), "number")
    out.add((path, kind))
    if isinstance(v, dict):
        data_keys = path.rsplit(".", 1)[-1] in _DATA_KEYS
        for k, x in v.items():
            _shape(x, f"{path}.{'*' if data_keys else k}", out)
    elif isinstance(v, list):
        for x in v:
            _shape(x, f"{path}[]", out)
    return out


def test_responses_match_the_contract_the_apps_are_built_against(client, monkeypatch):
    """Records what the apps read, from a real run of the sample file. If the server's responses change shape,
    this fails until the recording is refreshed (UPDATE_CONTRACT=1) – and then the apps' type-check says what
    to change in shared/api-types.ts."""
    import json as _json

    from api import ai_review, settings
    monkeypatch.setattr(settings, "AI_AVAILABLE", True)

    def fake(code, items):
        out = [{"id": it["id"], "action": "exclude", "value": None, "confidence": "high", "reason": "Not a contact."}
               if code == "NAME_JUNK" and not (it.get("contact") or {}).get("emails") else
               {"id": it["id"], "action": "leave_for_person", "value": None, "confidence": "low", "reason": "Not sure."}
               for it in items]
        return out, {"input_tokens": 100, "output_tokens": 20}
    monkeypatch.setattr(ai_review, "call_model", fake)

    phone = TestClient(app)
    signed_in = phone.post("/api/auth/login", json={"email": EMAIL, "password": PW, "app": True, "device_name": "Pixel"},
                           headers=H).json()
    got = {"me": client.get("/api/auth/me").json(), "devices": client.get("/api/auth/devices").json(),
           "login_reply": {**signed_in, "token": "redacted"}}
    created = client.post("/api/projects", json={"name": "Contract Lettings", "source_system": "OldCRM"}, headers=H).json()
    got["create_project_reply"] = created
    pid = created["id"]
    # a file whose columns need matching, and one with a question to answer
    mfid = upload(client, pid, TORTURE / "swapped_name_columns.csv")
    qfid = upload(client, pid, TORTURE / "ambiguous_dates.csv")
    with open(SAMPLE_CONTACTS, "rb") as fh:
        got["upload_reply"] = client.post(f"/api/projects/{pid}/files", headers=H,
                                          files={"file": (SAMPLE_CONTACTS.name, fh, "text/csv")}).json()
    fid = got["upload_reply"]["id"]
    work()
    if client.get(f"/api/files/{mfid}").json()["status"] == "mapping":   # unless an earlier test saved this layout
        m = client.get(f"/api/files/{mfid}/mapping").json()["mapping"]
        client.put(f"/api/files/{mfid}/mapping", json={"mapping": m, "save_recipe_as": "Contract CRM"}, headers=H)
    mfid = upload(client, pid, TORTURE / "swapped_name_columns.csv")    # now recognised by its saved layout
    work()
    got["mapping"] = client.get(f"/api/files/{mfid}/mapping").json()
    assert got["mapping"]["recipe"]
    if client.get(f"/api/files/{qfid}").json()["status"] == "mapping":
        m = client.get(f"/api/files/{qfid}/mapping").json()["mapping"]
        client.put(f"/api/files/{qfid}/mapping", json={"mapping": m}, headers=H)
    got["questions"] = client.get(f"/api/files/{qfid}/questions").json()
    assert got["questions"]["questions"]

    rid = client.post(f"/api/files/{fid}/runs", headers=H).json()["id"]
    work()
    client.post(f"/api/runs/{rid}/ai", headers=H)
    work()
    vals = client.get(f"/api/runs/{rid}/issues/NAME_ORDER_UNCLEAR").json()["items"]
    waiting = next(g for g in client.get(f"/api/runs/{rid}/issues").json()["needs_decision"] if g["undecided_records"])
    item = client.get(f"/api/runs/{rid}/issues/{waiting['code']}?status=undecided").json()["items"][0]
    choice = next(o["id"] for o in waiting["options"] if o["id"] == "exclude")
    got["decision_reply"] = client.post(f"/api/runs/{rid}/decisions", headers=H, json={
        "code": waiting["code"], "action": choice, "fingerprints": [item["fingerprint"]]}).json()
    assert got["decision_reply"]["group_id"]
    got["undo_reply"] = client.post(f"/api/decision-groups/{got['decision_reply']['group_id']}/undo", headers=H).json()
    assert "detail" not in got["undo_reply"]
    client.post(f"/api/runs/{rid}/decisions", headers=H,
                json={"code": "NAME_ORDER_UNCLEAR", "action": "surname_first", "fingerprints": [vals[0]["fingerprint"]]})
    client.post(f"/api/runs/{rid}/decisions", headers=H, json={"code": "NAME_JUNK", "action": "exclude", "all_undecided": True})

    got["run"] = client.get(f"/api/runs/{rid}").json()
    got["review"] = client.get(f"/api/runs/{rid}/issues").json()
    got["values"] = client.get(f"/api/runs/{rid}/issues/NAME_ORDER_UNCLEAR").json()
    got["left_out"] = client.get(f"/api/runs/{rid}/left-out").json()
    got["decision_groups"] = client.get(f"/api/runs/{rid}/decision-groups").json()
    got["ai"] = client.get(f"/api/runs/{rid}/ai").json()
    got["export_reply"] = client.post(f"/api/runs/{rid}/exports", headers=H).json()
    work()
    got["results"] = client.get(f"/api/runs/{rid}/results").json()
    got["file"] = client.get(f"/api/files/{fid}").json()
    got["project"] = client.get(f"/api/projects/{pid}").json()
    got["projects"] = [p for p in client.get("/api/projects").json() if p["id"] == pid]
    got["explain"] = client.get(f"/api/projects/{pid}/explain", params={"q": "Taylor"}).json()
    got["record"] = client.get(f"/api/runs/{rid}/records/{got['explain'][0]['row']}").json()
    got["phone_app"] = client.get("/api/phone-app").json()
    for k, v in got.items():
        assert v not in (None, [], {}), f"{k} came back empty, so it can't be checked"

    got = _trim(got)
    if os.environ.get("UPDATE_CONTRACT"):
        CONTRACT.parent.mkdir(parents=True, exist_ok=True)
        CONTRACT.write_text(_json.dumps(got, indent=1, ensure_ascii=False, sort_keys=True) + "\n")
        return
    recorded = _json.loads(CONTRACT.read_text())
    assert set(got) == set(recorded)
    for k in got:
        now, then = _shape(got[k]), _shape(recorded[k])
        assert now == then, (
            f"/{k}: the response changed shape. New: {sorted(now - then)}. Gone: {sorted(then - now)}. "
            "Run `UPDATE_CONTRACT=1 pytest -k contract`, then `node scripts/sync-shared.mjs` and fix the type errors.")
