"""AI pass ("sort it for me"): settle as many undecided values as is safe, and explain every choice.

Order of work for one run:
  1. Our rules apply every recommendation they're certain about (source = "rule"). Where a rule would only
     accept what we already did ("keep both", "leave it blank"), the AI is asked first and the rule's safe default
     is applied only if the AI isn't sure - so the result is never worse than our rules alone.
  2. The judgement calls our rules can't settle (name order, junk names, unknown contact types, typos,
     duplicates...) go to Claude in small batches. Claude may only pick from the same choices a person
     gets, must say how sure it is, and may answer "leave for a person".
  3. Every answer is re-checked here before it's used:
       - only "high" confidence answers are acted on;
       - typed values go through exactly the same validators as a person's typing;
       - hard guards stop the riskiest mistakes whatever the AI says: no invented names, no leaving out
         records that have contact details, no dropping a "duplicate" whose name differs.
     Anything not acted on stays for a person, with the AI's suggestion and reason shown.
  4. Everything is recorded (source, reason, AI run) and can be undone in one go.

Only what each decision needs is sent: the value, the name, email addresses and contact type. Phone numbers
are masked to their last three digits; card numbers and notes are never sent.
"""
from __future__ import annotations

import json
import logging
import re
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session as DBSession

from engine import messages
from engine.issues import BLOCKER, ISSUE_TYPES, PER_CONTACT

from . import services, settings
from .db import get_or_fail, utcnow
from .models import AiRun, AiSuggestion, Decision, File, Issue, Run

log = logging.getLogger("ai")

LEAVE = "leave_for_person"
# Rule recommendations that only accept what we already did. The AI gets a chance to do better first
# (map a contact type, spot a genuine duplicate...); if it isn't sure, the safe default is still applied.
PASSIVE = {"ok", "keep_both", "keep_as_written"}
ROLES = ["tenant", "landlord", "applicant", "vendor", "buyer", "guarantor", "contractor"]
PRICE_PER_MTOK = {"claude-sonnet-5-5": (2.0, 10.0), "claude-haiku-5-5": (0.10, 0.50), "claude-opus-5-5": (4.0, 20.0)}

SYSTEM = """You help an onboarding team at a UK estate agency software company move a new customer's contacts \
out of their old CRM. Our rules have already fixed everything they could be certain about. You are given the \
values they could not settle, one problem type at a time, and you choose what to do with each one.

Rules you must follow:
- Choose only from the actions listed for the problem. Use "leave_for_person" whenever you're not sure.
- Getting a contact wrong is much worse than leaving it for a person. Answer "high" confidence only when the \
evidence in front of you makes the answer clear; never guess from what is merely common.
- Never invent information. A name you type must only use words that appear in the value or in the contact's \
email address. Don't add first names, surnames or titles that aren't there.
- Write each reason in one short, plain-English sentence for a non-technical colleague, pointing to the evidence \
(for example: "The email grace.taylor@example.com shows Grace is the first name.").
- Return exactly one decision for every item id you are given."""

# What the AI may decide, per problem type, with guidance. Types not listed are left to rules and people.
AI_RULES: dict[str, dict[str, Any]] = {
    "NAME_ORDER_UNCLEAR": {
        "actions": ["surname_first", "first_name_first"],
        "guide": "Two-word names that could be either way round (e.g. 'Taylor Grace'). 'read_as' shows how we "
                 "import it if it's right as written. Decide whether it's written surname first. Clear evidence: "
                 "an email like grace.taylor@ or g.taylor@ shows the order. Old systems often write the surname in "
                 "capitals ('SMITH John'). Without evidence like this, leave it for a person.",
    },
    "NAME_JUNK": {
        "actions": ["exclude", "edit"],
        "guide": "The name isn't a real name ('Occupier', 'TBC', 'test', a phone number...). If an email clearly "
                 "contains BOTH a first name and a surname (jane.smith@...), type the name as 'Jane Smith' (edit). "
                 "Leave out ('exclude') only records marked as not to be used ('DO NOT USE', 'delete') or records "
                 "with no email and no phone. A dummy-looking name ('test', 'xxx') on a contact with a phone or "
                 "email may be a real person whose name was never typed in: leave it for a person.",
    },
    "NAME_MISSING": {
        "actions": ["edit", "exclude"],
        "guide": "There's no name. If an email clearly contains a first name and surname, type it (edit). Leave "
                 "out only if there's no email and no phone. Otherwise leave it for a person.",
    },
    "NAME_TITLES_ONLY": {
        "actions": ["edit", "exclude"],
        "guide": "Only titles were given (e.g. 'Mr & Mrs'). If an email shows the surname, keep the titles and add "
                 "it ('Mr & Mrs Smith'). Add a first name only if the email clearly shows whose it is. Leave out only "
                 "if there's no email and no phone. Otherwise leave it for a person.",
    },
    "NAME_EXECUTORS": {
        "actions": ["import_as_organisation"],
        "guide": "Executors or a deceased person's estate. These are normally brought in as an organisation, keeping "
                 "the full wording. Choose that unless the value clearly isn't about an estate.",
    },
    "NAME_POSSIBLE_ORGANISATION": {
        "actions": ["import_as_organisation", "import_as_person"],
        "guide": "It might be a company or a person. Words like Ltd, LLP, Lettings, Estates, Trust, Council, "
                 "Housing mean an organisation; a title plus a name means a person.",
    },
    "NAME_SINGLE_WORD": {
        "actions": ["use_as_surname", "use_as_first_name"],
        "guide": "A single word. Decide if it's a surname or a first name, using the email if it helps. If it could "
                 "easily be either, leave it for a person.",
    },
    "NAME_INITIAL_UNASSIGNED": {
        "actions": ["ok", "edit"],
        "guide": "A couple with one initial (e.g. 'MR & MRS J SMITH'). As it is, we import Mr Smith and Mrs Smith "
                 "and keep the initial on the addressee line, which loses nothing ('ok'). Only if an email shows a "
                 "first name starting with that initial AND it's clear whose it is, type e.g. 'Mr John Smith & Mrs "
                 "Smith' (edit). Otherwise choose 'ok'.",
    },
    "EMAIL_POSSIBLE_TYPO": {
        "actions": ["use_suggestion", "keep_as_written"],
        "guide": "An email domain that looks misspelt; 'suggestion' is our proposed fix. Use it when the domain is an "
                 "obvious misspelling of a well-known provider or domain (gmial.com -> gmail.com). If the written "
                 "domain could be a real one, keep it as written.",
    },
    "EMAIL_INVALID": {
        "actions": ["ok", "edit_value"],
        "guide": "Not a valid email address. Type the corrected address (edit_value) only for an obvious slip whose "
                 "fix is certain ('jo at example.com' -> 'jo@example.com', a space or a comma for a dot). If it's not "
                 "an email at all ('n/a', 'not given') or can't be repaired with certainty, choose 'ok' (left blank; "
                 "the original stays in the notes).",
    },
    "ROLE_UNKNOWN": {
        "actions": ["edit_value", "ok"],
        "guide": "The contact type isn't one the new system knows. Choose one (edit_value) from: "
                 + ", ".join(ROLES) + ". People enquiring to rent or buy ('Lead', 'Prospect', 'Web enquiry') are "
                 "applicants. If the old type doesn't clearly map to one of these ('Other'), choose 'ok' (left blank; "
                 "the original stays in the notes).",
    },
    "DUPLICATE_POSSIBLE": {
        "actions": ["keep_both", "exclude"],
        "guide": "This contact shares an email or phone with another one ('other'). Leave this one out ('exclude') "
                 "only if it is clearly the same person entered twice: the same name (ignoring titles and capitals) "
                 "and nothing here that the other record lacks. Different first names (for example a couple sharing "
                 "an email) means keep both.",
    },
    "POSTCODE_INVALID": {
        "actions": ["ok", "edit_value"],
        "guide": "Not a valid UK postcode. Type a corrected postcode only for an obvious typing slip whose fix is "
                 "certain (letter O for zero). If it's 'TBC', 'N/A' or can't be fixed with certainty, choose 'ok'.",
    },
}

_TITLES = {"mr", "mrs", "miss", "ms", "mx", "dr", "rev", "sir", "lady", "lord", "prof", "the"}
# Only a record that SAYS it shouldn't be used may be left out while it still has a phone or email.
# Dummy-looking names ('test', 'xxx') on a contact with a phone or email go to a person: it may be a
# real tenant whose name was never typed in.
_MARKED_UNUSABLE = re.compile(r"\b(do not use|don'?t use|delete|deleted|remove)\b", re.IGNORECASE)


class AiNotConfigured(RuntimeError):
    pass


# ------------------------------------------------------------------ what we send
def _mask_phone(p: str) -> str:
    digits = re.sub(r"\D", "", p or "")
    return f"…{digits[-3:]}" if digits else ""


def _where(address: str | None) -> str:
    parts = [p.strip() for p in (address or "").split(",") if p.strip()]
    return ", ".join(parts[-2:])  # town and postcode only


def _person(ctx: dict | None) -> dict:
    ctx = ctx or {}
    return {"name_as_written": ctx.get("name") or "", "read_as": ctx.get("read_as") or "",
            "emails": ctx.get("emails") or [], "phones": [_mask_phone(p) for p in ctx.get("phones") or []],
            "contact_type": ctx.get("role") or ""}


def build_item(item_id: str, code: str, iss: Issue) -> dict:
    """The minimum the AI needs for one value. No notes, no card numbers, phones masked."""
    ctx = iss.context or {}
    data = iss.data or {}
    item: dict[str, Any] = {"id": item_id, "value": iss.raw}
    if code == "ROLE_UNKNOWN":
        return item  # the contact type alone is enough; no personal data needed
    if code in ("EMAIL_POSSIBLE_TYPO", "EMAIL_INVALID"):
        item["suggestion"] = data.get("suggestion")
        return item
    if code == "POSTCODE_INVALID":
        item["town"] = _where(ctx.get("address")).split(",")[0]
        return item
    item["contact"] = _person(ctx)
    if code == "DUPLICATE_POSSIBLE":
        item["contact"]["area"] = _where(ctx.get("address"))
        other = ctx.get("other") or {}
        item["other"] = {**_person(other), "area": _where(other.get("address"))}
    return item


def schema_for(code: str) -> dict:
    return {
        "type": "object", "additionalProperties": False, "required": ["decisions"],
        "properties": {"decisions": {"type": "array", "items": {
            "type": "object", "additionalProperties": False,
            "required": ["id", "action", "value", "confidence", "reason"],
            "properties": {
                "id": {"type": "string"},
                "action": {"type": "string", "enum": [*AI_RULES[code]["actions"], LEAVE]},
                "value": {"anyOf": [{"type": "string"}, {"type": "null"}],
                          "description": "Only for 'edit' / 'edit_value': the corrected value. Otherwise null."},
                "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
                "reason": {"type": "string"},
            }}}},
    }


def prompt_for(code: str, items: list[dict]) -> str:
    rules = AI_RULES[code]
    actions = "\n".join(f"- {a}: {messages.option_label(a, code)}" for a in rules["actions"])
    return (f"Problem type: {messages.short_title(code)}\n{messages.issue_description(code)}\n\n"
            f"Guidance: {rules['guide']}\n\nActions you may choose:\n{actions}\n- {LEAVE}: Leave it for a person\n\n"
            f"Items:\n{json.dumps(items, ensure_ascii=False, indent=1)}")


# ------------------------------------------------------------------ calling Claude
def fake_model(code: str, items: list[dict]) -> tuple[list[dict], dict]:
    """Browser tests only (IMPORTER_FAKE_AI=1): names are typed from the contact's own first.last email; everything
    else is left for a person with a medium-confidence suggestion - enough to exercise every part of the screen."""
    out = []
    for it in items:
        emails = (it.get("contact") or {}).get("emails") or []
        parts = re.sub(r"\d+", "", emails[0].split("@")[0]).split(".") if emails else []
        if code in ("NAME_JUNK", "NAME_MISSING", "NAME_TITLES_ONLY") and len(parts) == 2 and all(parts):
            first, last = (p.title() for p in parts)
            name = f"{it['value']} {last}" if code == "NAME_TITLES_ONLY" else f"{first} {last}"
            out.append({"id": it["id"], "action": "edit", "value": name, "confidence": "high",
                        "reason": "The email shows the name."})
        else:
            out.append({"id": it["id"], "action": AI_RULES[code]["actions"][0], "value": None, "confidence": "medium",
                        "reason": "There isn't enough in the record to be sure."})
    return out, {"input_tokens": 500 * len(items), "output_tokens": 60 * len(items)}


def call_model(code: str, items: list[dict]) -> tuple[list[dict], dict]:
    """Ask Claude for decisions on one batch. Returns (decisions, usage). Replaced by a fake in tests."""
    if settings.AI_FAKE:
        return fake_model(code, items)
    if not settings.AI_API_KEY:
        raise AiNotConfigured("No Anthropic API key is set on the server.")
    import anthropic
    client = anthropic.Anthropic(api_key=settings.AI_API_KEY, max_retries=4, timeout=180)
    resp = client.messages.create(
        model=settings.AI_MODEL, max_tokens=16000, system=SYSTEM,
        messages=[{"role": "user", "content": prompt_for(code, items)}],
        output_config={"format": {"type": "json_schema", "schema": schema_for(code)}},
    )
    text = next(b.text for b in resp.content if b.type == "text")
    usage = {"input_tokens": resp.usage.input_tokens, "output_tokens": resp.usage.output_tokens}
    return json.loads(text)["decisions"], usage


# ------------------------------------------------------------------ guards (apply whatever the AI says)
def _words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-zà-öø-ÿ'’-]+", (s or "").casefold()) if w not in _TITLES and len(w) > 1]


def _evidence_words(raw: str, ctx: dict) -> set[str]:
    words = set(_words(raw))
    for e in ctx.get("emails") or []:
        words.update(_words(re.split(r"[@]", e)[0].replace(".", " ").replace("_", " ")))
    return words


def _plain_name(s: str) -> str:
    return " ".join(_words(s))


def guard(code: str, action: str, value: str | None, iss: Issue, records: int = 1) -> str | None:
    """Returns why an AI choice must NOT be applied, or None if it's safe."""
    ctx = iss.context or {}
    if code in PER_CONTACT and records > 1 and action in ("edit", "exclude"):
        # the AI only saw one of these contacts; its answer can't be applied to the others
        return f"This value is on {records} different contacts, so each one has to be worked out separately."
    if action == "edit" and code.startswith("NAME_"):
        typed = set(_words(value or ""))
        unsupported = typed - _evidence_words(iss.raw, ctx)
        if unsupported:
            return f"The name it typed uses words not found in the record ({', '.join(sorted(unsupported))})."
    if action == "exclude" and code in ("NAME_JUNK", "NAME_MISSING", "NAME_TITLES_ONLY"):
        has_details = bool(ctx.get("emails") or ctx.get("phones"))
        if has_details and not _MARKED_UNUSABLE.search(iss.raw or ""):
            return "This contact has a phone number or email, so a person should decide whether to leave it out."
    if action == "exclude" and code == "DUPLICATE_POSSIBLE":
        other = (ctx.get("other") or {}).get("name") or ""
        if not other or _plain_name(ctx.get("name") or "") != _plain_name(other):
            return "The names aren't the same, so a person should check before leaving one out."
    return None


# ------------------------------------------------------------------ the pass
def eligible(db: DBSession, run_id: int, decisions: dict) -> dict:
    """What a pass could look at, counting each contact once (as the overview tiles do):
    contacts that need a decision, plus contacts that are only 'worth checking'."""
    values: set[tuple[str, str]] = set()
    blocked: set[int] = set()
    checking: set[int] = set()
    for row, code, fp in db.execute(select(Issue.row, Issue.code, Issue.fp).where(Issue.run_id == run_id)):
        if (code, fp) in decisions or code == "ENGINE_ERROR":
            continue
        values.add((code, fp))
        (blocked if ISSUE_TYPES[code][0] == BLOCKER else checking).add(row)
    checking -= blocked
    # values a finished pass has already looked at: asking again would give the same answer
    seen = set(db.execute(
        select(AiSuggestion.code, AiSuggestion.fp).join(AiRun, AiRun.id == AiSuggestion.ai_run_id)
        .where(AiRun.run_id == run_id, AiRun.status == "done")).all()) if values else set()
    return {"values": len(values), "records": len(blocked) + len(checking),
            "need_decision": len(blocked), "worth_checking": len(checking),
            "new_values": len(values - {(c, f) for c, f in seen})}


def explain_failure(exc: BaseException | None) -> str:
    """Why the AI couldn't help, in words the onboarding team (or whoever looks after the server) can act on."""
    text = str(exc or "").lower()
    name = type(exc).__name__ if exc else ""
    if "credit balance" in text:
        return ("The Anthropic account has run out of credit, so nothing was decided by AI. Add credit in the "
                "Anthropic Console (Plans & Billing), then click 'Sort what's left'.")
    if name in ("AuthenticationError", "PermissionDeniedError") or "api key" in text:
        return "The Anthropic API key was rejected. Ask whoever looks after the server to check it."
    if name == "RateLimitError":
        return "The AI service is busy right now. Please try again in a few minutes."
    if name == "NotFoundError":
        return f"The AI model '{settings.AI_MODEL}' isn't available on this Anthropic account."
    return "We couldn't reach the AI service, so nothing was decided by AI. Please try again later."


def run_pass(db: DBSession, ai_run_id: int, model: Callable | None = None) -> None:
    ask = model or call_model
    ai = get_or_fail(db, AiRun, ai_run_id)
    run = get_or_fail(db, Run, ai.run_id)
    project_id = get_or_fail(db, File, run.file_id).project_id
    # A retried job (the worker restarted mid-pass) carries on: same decision groups, so one "undo" still
    # covers everything, and suggestions that weren't acted on are worked out again.
    db.execute(delete(AiSuggestion).where(AiSuggestion.ai_run_id == ai.id, AiSuggestion.applied.is_(False)))
    ai.status, ai.done = "running", 0
    ai.rule_group = ai.rule_group or str(uuid.uuid4())
    ai.ai_group = ai.ai_group or str(uuid.uuid4())
    db.commit()

    # 1. our rules first - except safe defaults the AI might improve on, which are kept as a fallback
    decisions = services.active_decisions(db, project_id)
    fallbacks: dict[tuple[str, str], tuple[str, str | None, str, int]] = {}
    for code, choices, counts in services.rule_choices(db, run.id, decisions):
        for fp, action, value, reason in choices:
            if code in AI_RULES and action in PASSIVE:
                fallbacks[(code, fp)] = (action, value, reason, counts[fp])
                continue
            db.add(Decision(project_id=project_id, code=code, fp=fp, action=action, value=value,
                            group_id=ai.rule_group, records_affected=counts[fp], created_by=ai.created_by,
                            source="rule", reason=reason))
    db.commit()

    # 2. the judgement calls, grouped by problem type
    decisions = services.active_decisions(db, project_id)
    work: list[tuple[str, Issue, int]] = []
    for code in AI_RULES:
        rows = db.execute(select(Issue.fp, func.count(), func.min(Issue.id))
                          .where(Issue.run_id == run.id, Issue.code == code).group_by(Issue.fp)
                          .order_by(func.min(Issue.row))).all()
        ids = {i: n for fp, n, i in rows if (code, fp) not in decisions}
        if ids:
            work.extend((code, iss, ids[iss.id]) for iss in db.scalars(select(Issue).where(Issue.id.in_(list(ids)))))
    work = work[:settings.AI_MAX_VALUES]
    ai.total = len(work)
    db.commit()

    batches: list[tuple[str, list[tuple[str, Issue, int]]]] = []
    for code in AI_RULES:
        mine = [w for w in work if w[0] == code]
        size = settings.AI_BATCH_SIZE
        batches.extend((code, mine[i:i + size]) for i in range(0, len(mine), size))

    failed_batches = 0
    first_error: BaseException | None = None
    with ThreadPoolExecutor(max_workers=max(1, settings.AI_CONCURRENCY)) as pool:
        futures = {}
        for code, batch in batches:
            items = [build_item(str(n + 1), code, iss) for n, (_, iss, _) in enumerate(batch)]  # ids are 1..n
            futures[pool.submit(ask, code, items)] = (code, batch)
        for fut in as_completed(futures):
            code, batch = futures[fut]
            try:
                answers, usage = fut.result()
                ai.input_tokens += usage.get("input_tokens", 0)
                ai.output_tokens += usage.get("output_tokens", 0)
            except Exception as exc:  # noqa: BLE001 - one failed batch is left for people; the pass carries on
                log.warning("AI batch for %s failed: %s: %s", code, type(exc).__name__, str(exc)[:300])
                failed_batches += 1
                first_error = first_error or exc
                answers = []
            _record(db, ai, project_id, code, batch, answers, fallbacks)
            ai.done += len(batch)
            db.commit()

    if batches and failed_batches == len(batches):
        ai.status, ai.error = "failed", explain_failure(first_error)
    else:
        ai.status = "done"
    ai.finished_at = utcnow()
    db.commit()


def _record(db: DBSession, ai: AiRun, project_id: int, code: str, batch: list[tuple[str, Issue, int]],
            answers: list[dict], fallbacks: dict | None = None) -> None:
    fallbacks = fallbacks or {}

    def fall_back(iss: Issue) -> bool:
        """The AI didn't settle it: apply our rules' safe default, if there is one."""
        fb = fallbacks.get((code, iss.fp))
        if not fb:
            return False
        action, value, reason, count = fb
        db.add(Decision(project_id=project_id, code=code, fp=iss.fp, action=action, value=value,
                        group_id=ai.rule_group, records_affected=count, created_by=ai.created_by,
                        source="rule", reason=reason))
        return True

    by_id = {str(a.get("id")): a for a in answers if isinstance(a, dict)}
    allowed = set(AI_RULES[code]["actions"])
    for n, (_, iss, count) in enumerate(batch):
        a = by_id.get(str(n + 1))
        if a is None:
            db.add(AiSuggestion(ai_run_id=ai.id, code=code, fp=iss.fp, records=count, action=None,
                                confidence="low", reason="The AI didn't answer for this one.",
                                not_applied_because="No answer", fallback=fall_back(iss)))
            continue
        action: str | None = a.get("action")
        value: str | None = a.get("value")
        confidence, reason = a.get("confidence", "low"), (a.get("reason") or "").strip()[:500]
        why_not = None
        if action is None or action == LEAVE or action not in allowed:
            why_not = "It wasn't sure." if action == LEAVE else "It picked a choice it isn't allowed to make."
            action = None
        elif confidence != "high":
            why_not = "It wasn't sure enough to decide on its own."
        else:
            try:
                value = services.check_choice(code, action, value)
            except services.ChoiceError as e:
                why_not = f"Its answer didn't pass our checks: {e}"
            else:
                why_not = guard(code, action, value, iss, count)
        sug = AiSuggestion(ai_run_id=ai.id, code=code, fp=iss.fp, records=count, action=action,
                           value=value if action in ("edit", "edit_value") else None,
                           confidence=confidence if confidence in ("high", "medium", "low") else "low",
                           reason=reason or "No reason given.", applied=why_not is None, not_applied_because=why_not)
        if why_not is not None:
            sug.fallback = fall_back(iss)
        db.add(sug)
        if why_not is None:
            db.add(Decision(project_id=project_id, code=code, fp=iss.fp, action=action, value=sug.value,
                            group_id=ai.ai_group, records_affected=count, created_by=ai.created_by,
                            source="ai", reason=sug.reason))


# ------------------------------------------------------------------ overview
def overview(db: DBSession, ai: AiRun) -> dict:
    run = get_or_fail(db, Run, ai.run_id)
    project_id = get_or_fail(db, File, run.file_id).project_id
    rule_rows = db.scalars(select(Decision).where(Decision.group_id == ai.rule_group)).all() if ai.rule_group else []
    ai_rows = db.scalars(select(Decision).where(Decision.group_id == ai.ai_group)).all() if ai.ai_group else []
    sugg = db.scalars(select(AiSuggestion).where(AiSuggestion.ai_run_id == ai.id)).all()
    raw_by_key = {(i.code, i.fp): i.raw for i in db.scalars(select(Issue).where(
        Issue.run_id == run.id, Issue.code.in_({s.code for s in sugg} | {d.code for d in rule_rows})))}

    groups: dict[str, dict] = {}

    def g(code: str) -> dict:
        return groups.setdefault(code, {"code": code, "title": messages.short_title(code),
                                        "severity": ISSUE_TYPES[code][0], "by_rules": {}, "by_ai": {}, "left": 0,
                                        "ai_examples": [], "left_examples": []})

    def label(action: str, code: str, value: str | None) -> str:
        return messages.option_label(action, code) + (f": {value}" if value else "")

    for d in rule_rows:
        x = g(d.code)["by_rules"]
        lab = messages.option_label(d.action, d.code)
        x[lab] = x.get(lab, 0) + d.records_affected
    for s in sugg:
        grp = g(s.code)
        if s.applied:
            lab = messages.option_label(s.action, s.code) if s.action else ""
            grp["by_ai"][lab] = grp["by_ai"].get(lab, 0) + s.records
            if len(grp["ai_examples"]) < 4:
                grp["ai_examples"].append({"value": raw_by_key.get((s.code, s.fp), ""), "fingerprint": s.fp,
                                           "choice": label(s.action, s.code, s.value) if s.action else "",
                                           "reason": s.reason})
        elif not s.fallback:
            grp["left"] += s.records
            if len(grp["left_examples"]) < 4:
                grp["left_examples"].append({"value": raw_by_key.get((s.code, s.fp), ""), "fingerprint": s.fp,
                                             "suggestion": label(s.action, s.code, s.value) if s.action else None,
                                             "reason": s.reason, "why_not": s.not_applied_because})

    decisions = services.active_decisions(db, project_id)
    waiting_blockers = waiting_warnings = 0
    for code, fp, n in db.execute(select(Issue.code, Issue.fp, func.count()).where(Issue.run_id == run.id)
                                  .group_by(Issue.code, Issue.fp)).all():
        if (code, fp) not in decisions:
            if ISSUE_TYPES[code][0] == BLOCKER:
                waiting_blockers += n
            else:
                waiting_warnings += n

    price = PRICE_PER_MTOK.get(ai.model)
    cost = round(ai.input_tokens / 1e6 * price[0] + ai.output_tokens / 1e6 * price[1], 2) if price else None
    order = list(AI_RULES) + sorted(set(groups) - set(AI_RULES))
    return {
        "id": ai.id, "status": ai.status, "error": ai.error, "model": ai.model, "total": ai.total, "done": ai.done,
        "started_at": ai.created_at.isoformat(), "finished_at": ai.finished_at.isoformat() if ai.finished_at else None,
        "by_rules": sum(d.records_affected for d in rule_rows),
        "by_ai": sum(s.records for s in sugg if s.applied),
        "left_by_ai": sum(s.records for s in sugg if not s.applied and not s.fallback),
        "still_waiting": {"need_decision": waiting_blockers, "worth_checking": waiting_warnings},
        "ai_undone": bool(ai_rows) and all(d.undone_at for d in ai_rows),
        "rules_undone": bool(rule_rows) and all(d.undone_at for d in rule_rows),
        "cost_usd": cost,
        "groups": [groups[c] for c in order if c in groups],
    }


def latest_note(db: DBSession, run_id: int, code: str, fps: list[str]) -> dict[str, dict]:
    """The most recent AI suggestion for each of these values (to show next to items a person still has to do)."""
    if not fps:
        return {}
    latest = db.scalar(select(func.max(AiRun.id)).where(AiRun.run_id == run_id))
    if not latest:
        return {}
    out = {}
    for s in db.scalars(select(AiSuggestion).where(AiSuggestion.ai_run_id == latest, AiSuggestion.code == code,
                                                   AiSuggestion.fp.in_(fps))):
        out[s.fp] = {"suggestion": (messages.option_label(s.action, code) + (f": {s.value}" if s.value else ""))
                     if s.action else None, "action": s.action, "value": s.value, "confidence": s.confidence,
                     "reason": s.reason, "applied": s.applied, "why_not": s.not_applied_because}
    return out
