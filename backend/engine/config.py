"""Loads settings, lookups, templates and recipes from the config directory."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = Path(os.environ.get("IMPORTER_CONFIG_DIR", REPO_ROOT / "config"))


def _truthy(v: str | None) -> bool:
    return str(v).lower() in {"1", "true", "yes", "on"}


@lru_cache(maxsize=1)
def settings() -> dict:
    with open(CONFIG_DIR / "settings.yaml", encoding="utf-8") as f:
        s = yaml.safe_load(f)
    if _truthy(os.environ.get("IMPORTER_ALLOW_TEST_PHONE_RANGES")):
        s["phones"]["allow_test_ranges"] = True
    if os.environ.get("IMPORTER_CHUNK_SIZE"):
        s["processing"]["chunk_size"] = int(os.environ["IMPORTER_CHUNK_SIZE"])
    return s


def rules_version() -> str:
    return settings()["rules_version"]


def _load_list(name: str) -> frozenset[str]:
    out = set()
    with open(CONFIG_DIR / "lookups" / name, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#"):
                out.add(line.casefold())
    return frozenset(out)


@lru_cache(maxsize=1)
def name_lists() -> tuple[frozenset[str], frozenset[str]]:
    return _load_list("forenames.txt"), _load_list("surnames.txt")


@lru_cache(maxsize=None)
def template(name: str = "contacts_import_v1") -> dict:
    with open(CONFIG_DIR / "templates" / f"{name}.yaml", encoding="utf-8") as f:
        return yaml.safe_load(f)


def file_recipes() -> list[dict]:
    out = []
    for p in sorted((CONFIG_DIR / "recipes").glob("*.yaml")):
        with open(p, encoding="utf-8") as f:
            r = yaml.safe_load(f)
            r["source"] = f"config:{p.name}"
            out.append(r)
    return out
