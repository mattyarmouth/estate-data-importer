"""Prepare the project the phone app's emulator tests use (mobile/.maestro/04-decide-and-undo.yaml): a clearly named
project with the sample contacts file processed and waiting for review, under the given login.

Usage (on the server):  docker compose exec -e SEED_PASSWORD api python -m api.scripts.seed_phone_tests EMAIL
Safe to run again: if the project already has a file in review, nothing changes.
It goes through the importer's own API, so the file is checked exactly as an upload from the website would be."""
import json
import os
import sys
import time
import urllib.request
import uuid
from pathlib import Path

PROJECT = "Phone app tests (automatic – not a customer)"
SAMPLE = Path(__file__).resolve().parents[3] / "sample-data" / "agency_contacts_export.csv"
BASE = os.environ.get("SEED_API", "http://127.0.0.1:8000/api")


def call(method: str, path: str, token: str | None = None, body=None, form: tuple[str, bytes] | None = None):
    headers = {"X-Requested-With": "importer"}
    data = None
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if form:
        boundary = uuid.uuid4().hex
        name, content = form
        data = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n"
                f"Content-Type: text/csv\r\n\r\n").encode() + content + f"\r\n--{boundary}--\r\n".encode()
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if not BASE.startswith(("http://", "https://")):
        raise SystemExit("SEED_API must be an http(s) address.")
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)  # noqa: S310 - checked above
    with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310 - checked above
        return json.loads(r.read() or b"null")


def wait_for(token: str, fid: int, statuses: set[str], minutes: int = 10) -> dict:
    end = time.time() + minutes * 60
    while time.time() < end:
        f = call("GET", f"/files/{fid}", token)
        if f["status"] in statuses:
            return f
        if f["status"] == "failed":
            raise SystemExit(f"The sample file failed: {f.get('error')}")
        time.sleep(2)
    raise SystemExit("Timed out waiting for the worker.")


def main() -> int:
    if len(sys.argv) < 2 or not os.environ.get("SEED_PASSWORD"):
        print(__doc__)
        return 1
    token = call("POST", "/auth/login", body={"email": sys.argv[1], "password": os.environ["SEED_PASSWORD"],
                                              "app": True, "device_name": "Test set-up"})["token"]
    try:
        project = next((p for p in call("GET", "/projects", token) if p["name"] == PROJECT), None)
        pid = project["id"] if project else call("POST", "/projects", token,
                                                 {"name": PROJECT, "source_system": "Test data"})["id"]
        files = call("GET", f"/projects/{pid}", token)["files"]
        if any(f["status"] == "review" for f in files):
            print("Already prepared.")
            return 0
        fid = call("POST", f"/projects/{pid}/files", token, form=(SAMPLE.name, SAMPLE.read_bytes()))["id"]
        f = wait_for(token, fid, {"mapping", "questions"})
        if f["status"] == "mapping":
            mapping = call("GET", f"/files/{fid}/mapping", token)["mapping"]
            call("PUT", f"/files/{fid}/mapping", token, {"mapping": mapping})
            wait_for(token, fid, {"questions"})
        q = call("GET", f"/files/{fid}/questions", token)
        if q["questions"]:
            call("PUT", f"/files/{fid}/questions", token, {"answers": {x["id"]: x["default"] for x in q["questions"]}})
        call("POST", f"/files/{fid}/runs", token)
        wait_for(token, fid, {"review"})
        print(f"Ready: project {pid}, file {fid} is waiting for review.")
        return 0
    finally:
        call("POST", "/auth/logout", token)


if __name__ == "__main__":
    sys.exit(main())
