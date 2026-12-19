import json
import logging
import re
import statistics
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from . import ai_stub, auth, config, db, workflow
from .auth import current_user, require_role

try:
    from backend.app.ai import score_case, screen_and_summarise
except ImportError:
    from .ai_stub import score_case, screen_and_summarise

log = logging.getLogger("app.routes")
router = APIRouter(prefix="/api")

Json = Annotated[dict, Body()]
Student = Annotated[dict, Depends(require_role("student"))]
Party = Annotated[dict, Depends(require_role("student", "caseworker", "approver"))]
Reporter = Annotated[dict, Depends(require_role("analyst", "caseworker"))]
Anyone = Annotated[dict, Depends(current_user)]

CASE_TYPES = {"extension", "fee_waiver"}
_last_ts = datetime.min


def _now() -> datetime:
    """Strictly increasing naive-UTC timestamps so audit rows keep their order."""
    global _last_ts
    _last_ts = max(
        datetime.now(UTC).replace(tzinfo=None), _last_ts + timedelta(microseconds=1)
    )
    return _last_ts


def _bad(field: str, detail: str):
    return JSONResponse({"detail": detail, "field": field}, 422)


def _par(*fns):
    """Run independent database calls at the same time; each call is a slow network round trip."""
    with ThreadPoolExecutor(len(fns)) as ex:
        futs = [ex.submit(f) for f in fns]
        return [f.result() for f in futs]


def _events(case_id, items):
    """One INSERT for several audit rows. items: (actor_id, actor_role, event_type, from, to, detail)."""
    vals, params = [], {"cid": case_id}
    for i, (aid, arole, et, frm, to, d) in enumerate(items):
        vals.append(f"(:id{i}, :cid, :ts{i}, :aid{i}, :arole{i}, :et{i}, :frm{i}, :to{i}, :d{i})")
        params.update({f"id{i}": "E" + uuid.uuid4().hex[:12], f"ts{i}": _now(), f"aid{i}": aid,
                       f"arole{i}": arole, f"et{i}": et, f"frm{i}": frm, f"to{i}": to, f"d{i}": d})  # fmt: skip
    db.execute(
        f"INSERT INTO {config.table('case_events')} (event_id, case_id, ts, actor_id, actor_role, event_type, "
        "from_status, to_status, detail) VALUES " + ",".join(vals),
        params,
    )


# ---------- audit (case_events is append-only: INSERT only, never UPDATE/DELETE) ----------
def _event(case_id, actor_id, actor_role, etype, frm=None, to=None, detail=None):
    db.execute(
        f"INSERT INTO {config.table('case_events')} (event_id, case_id, ts, actor_id, actor_role, event_type, "
        "from_status, to_status, detail) VALUES (:id, :cid, :ts, :aid, :arole, :et, :frm, :to, :d)",
        {"id": "E" + uuid.uuid4().hex[:12], "cid": case_id, "ts": _now(), "aid": actor_id, "arole": actor_role,
         "et": etype, "frm": frm, "to": to, "d": detail},
    )  # fmt: skip


# ---------- AI hooks (fallback to the rule stub on any exception) ----------
def _screen(*a):
    try:
        return screen_and_summarise(*a)
    except Exception:
        log.exception("screen_and_summarise failed; using stub")
        return ai_stub.screen_and_summarise(*a)


def _score(*a):
    try:
        return score_case(*a)
    except Exception:
        log.exception("score_case failed; using stub")
        return ai_stub.score_case(*a)


# ---------- reads ----------
def _get_case(case_id: str) -> dict | None:
    rows = db.query(
        f"SELECT * FROM {config.table('cases')} WHERE case_id = :c", {"c": case_id}
    )
    return rows[0] if rows else None


def _visible_case(case_id: str, user: dict, read: bool) -> dict:
    case = _get_case(case_id)
    if not case:
        raise HTTPException(404, "Case not found")
    if user["role"] == "student" and case["student_id"] != user["student_id"]:
        raise HTTPException(
            404, "Case not found"
        )  # 404, not 403: do not reveal other students' cases
    if (
        read
        and user["role"] == "approver"
        and case["status"] != "PENDING_APPROVAL"
        and not _decided_by(case_id, user["user_id"])
    ):
        raise HTTPException(404, "Case not found")
    return case


def _reviewed_by(case_id: str, user_id: str) -> bool:
    rows = db.query(
        f"SELECT 1 AS x FROM {config.table('case_events')} WHERE case_id = :c AND actor_id = :u "
        "AND to_status IN ('IN_REVIEW', 'NEEDS_INFO', 'PENDING_APPROVAL')",
        {"c": case_id, "u": user_id},
    )
    return bool(rows)


def _decided_by(case_id: str, user_id: str) -> bool:
    """True if this approver approved or rejected the case, so they can still read it once it is CLOSED."""
    rows = db.query(
        f"SELECT 1 AS x FROM {config.table('case_events')} WHERE case_id = :c AND actor_id = :u "
        "AND event_type IN ('APPROVED', 'REJECTED')",
        {"c": case_id, "u": user_id},
    )
    return bool(rows)


def _allowed(user: dict, case: dict) -> list[str]:
    targets = workflow.allowed_targets(user["role"], case["status"])
    if (
        user["role"] == "approver"
        and targets
        and _reviewed_by(case["case_id"], user["user_id"])
    ):
        return []
    return targets


def _detail(case: dict, user: dict) -> dict:
    cid = case["case_id"]
    student, events, sug = _par(
        lambda: db.query(
            f"SELECT * FROM {config.table('students')} WHERE student_id = :s",
            {"s": case["student_id"]},
        ),
        lambda: db.query(
            f"SELECT * FROM {config.table('case_events')} WHERE case_id = :c ORDER BY ts",
            {"c": cid},
        ),
        lambda: db.query(
            f"SELECT * FROM {config.table('ai_suggestions')} WHERE case_id = :c ORDER BY ts DESC LIMIT 1",
            {"c": cid},
        ),
    )
    ai, reasons = None, []
    if sug:
        s = sug[0]
        try:
            raw = json.loads(s.get("raw_json") or "{}")
        except ValueError:
            raw = {}
        reasons = (raw.get("score") or {}).get("reasons", [])
        ai = {
            "summary": s["summary"],
            "next_step": s["next_step"],
            "policy_ids": [p for p in (s["policy_ids"] or "").split(",") if p],
            "confidence": raw.get("confidence"),
            "mismatch": raw.get("mismatch"),
            "model": s["model"],
        }
    return {
        **case,
        "student": student[0] if student else None,
        "ai_suggestion": ai,
        "score": {
            "priority": case["priority"],
            "risk_score": case["risk_score"],
            "reasons": reasons,
        },
        "events": events,
        "allowed_transitions": _allowed(user, case),
    }


# ---------- routes ----------
@router.get("/demo-users")
def demo_users():
    return [{k: u[k] for k in ("user_id", "name", "role")} for u in auth.all_users()]


@router.get("/me")
def me(user: Anyone):
    return user


@router.post("/cases")
def create_case(body: Json, user: Student):
    case_type, course, desc = (
        body.get("case_type"),
        body.get("course"),
        body.get("description"),
    )
    days, ev = body.get("requested_days"), body.get("has_evidence")
    if case_type not in CASE_TYPES:
        return _bad(
            "case_type", "case_type must be one of: " + ", ".join(sorted(CASE_TYPES))
        )
    if not isinstance(course, str) or not 2 <= len(course.strip()) <= 80:
        return _bad("course", "course must be 2-80 characters")
    if not isinstance(desc, str) or not 20 <= len(desc.strip()) <= 2000:
        return _bad("description", "description must be 20-2000 characters")
    if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 14:
        return _bad(
            "requested_days", "requested_days must be a whole number from 1 to 14"
        )
    if not isinstance(ev, bool):
        return _bad("has_evidence", "has_evidence must be true or false")
    course, desc = course.strip(), desc.strip()

    rows, policies, m = _par(
        lambda: db.query(
            f"SELECT * FROM {config.table('students')} WHERE student_id = :s",
            {"s": user["student_id"]},
        ),
        lambda: db.query(
            f"SELECT policy_id, title, case_type, text FROM {config.table('policies')}"
        ),
        lambda: db.query(
            f"SELECT max(CAST(substr(case_id, 2) AS INT)) AS m FROM {config.table('cases')}"
        ),
    )
    if not rows:
        raise HTTPException(404, "Student profile not found")
    student = {**rows[0], "prior_extensions": rows[0]["prior_extensions"] or 0}

    ai = _screen(case_type, course, desc, days, student, policies, ev)
    if ai.get("intent") == "unsupported":
        _event(
            None,
            user["user_id"],
            user["role"],
            "REQUEST_DECLINED",
            None,
            None,
            desc[:200],
        )
        return {
            "declined": True,
            "message": ai.get("decline_message")
            or "Sorry, we cannot help with this request here.",
            "redirect": ai.get("redirect") or "Please contact Student Services.",
        }
    score = _score(
        days, ev, student["prior_extensions"], student["gpa_band"], case_type
    )

    # shortcut: max()+1 id is racy under concurrent submits; fine for a demo, use a sequence/UUID later
    cid = f"C{(m[0]['m'] or 1000) + 1}"
    now = _now()
    policy_ids = [str(p) for p in ai.get("policy_ids", [])]
    raw = {
        "confidence": ai.get("confidence"),
        "intent": ai.get("intent"),
        "mismatch": ai.get("mismatch"),
        "score": score,
    }
    # Three independent writes at once. Not atomic: a failure can leave a case without all its rows.
    # The case row is stored as TRIAGED; the audit log still records NEW -> TRIAGED.
    _par(
        lambda: db.execute(
            f"INSERT INTO {config.table('cases')} (case_id, student_id, case_type, course, description, requested_days, "
            "has_evidence, status, priority, risk_score, assigned_to, created_at, updated_at, closed_at) VALUES "
            "(:c, :s, :t, :co, :d, :n, :e, 'TRIAGED', :p, :r, NULL, :now, :now, NULL)",
            {"c": cid, "s": user["student_id"], "t": case_type, "co": course, "d": desc, "n": days, "e": ev,
             "p": score["priority"], "r": float(score["risk_score"]), "now": now},
        ),
        lambda: db.execute(
            f"INSERT INTO {config.table('ai_suggestions')} (suggestion_id, case_id, ts, model, summary, next_step, "
            "policy_ids, raw_json) VALUES (:id, :c, :ts, :m, :s, :n, :p, :raw)",
            {"id": "A" + cid[1:], "c": cid, "ts": _now(), "m": ai.get("model") or "unknown",
             "s": str(ai.get("summary", ""))[:400], "n": str(ai.get("next_step", ""))[:200],
             "p": ",".join(policy_ids), "raw": json.dumps(raw)},
        ),
        lambda: _events(
            cid,
            [
                (user["user_id"], "student", "SUBMITTED", None, "NEW", desc[:120]),
                ("ai", "ai", "AI_SUGGESTED", None, None, "Suggested " + ",".join(policy_ids)),
                ("system", "system", "STATUS_CHANGED", "NEW", "TRIAGED", None),
            ],
        ),
    )
    return _detail(_get_case(cid), user)


def _enrich_pending(rows: list[dict]) -> list[dict]:
    """Add what an approver needs to decide: AI note, flags and the caseworker's note. Reads only, no model call."""
    if not rows:
        return rows
    ph = ",".join(f":c{i}" for i in range(len(rows)))
    p = {f"c{i}": r["case_id"] for i, r in enumerate(rows)}
    sug, evs = _par(
        lambda: db.query(
            f"SELECT case_id, summary, policy_ids, raw_json FROM {config.table('ai_suggestions')} "
            f"WHERE case_id IN ({ph}) ORDER BY ts",
            p,
        ),
        lambda: db.query(
            f"SELECT case_id, detail FROM {config.table('case_events')} "
            f"WHERE to_status = 'PENDING_APPROVAL' AND case_id IN ({ph}) ORDER BY ts",
            p,
        ),
    )
    ai, note = {s["case_id"]: s for s in sug}, {e["case_id"]: e["detail"] for e in evs}  # latest row wins
    for r in rows:
        s = ai.get(r["case_id"])
        try:
            raw = json.loads((s or {}).get("raw_json") or "{}")
        except ValueError:
            raw = {}
        r["ai_summary"] = s["summary"] if s else None
        r["policy_ids"] = [x for x in ((s or {}).get("policy_ids") or "").split(",") if x]
        r["mismatch"] = raw.get("mismatch")
        r["reasons"] = (raw.get("score") or {}).get("reasons", [])
        r["reviewer_note"] = note.get(r["case_id"])
    return rows


@router.get("/cases")
def list_cases(user: Party, view: str | None = None):
    sql = (
        f"SELECT c.*, s.name AS student_name, s.program AS student_program FROM {config.table('cases')} c "
        f"LEFT JOIN {config.table('students')} s ON s.student_id = c.student_id"
    )
    params: dict = {}
    if user["role"] == "approver" and view == "decided":
        # the cases this approver approved or rejected, newest decision first
        return db.query(
            sql.replace(
                "s.program AS student_program",
                "s.program AS student_program, e.event_type AS decision, e.detail AS decision_note, e.ts AS decided_at",
            )
            + f" JOIN {config.table('case_events')} e ON e.case_id = c.case_id AND e.actor_id = :u "
            "AND e.event_type IN ('APPROVED', 'REJECTED') ORDER BY e.ts DESC LIMIT 200",
            {"u": user["user_id"]},
        )
    if user["role"] == "student":
        sql, params = sql + " WHERE c.student_id = :s", {"s": user["student_id"]}
    elif user["role"] == "approver":
        sql += " WHERE c.status = 'PENDING_APPROVAL'"
    rows = db.query(
        sql + " ORDER BY c.created_at DESC LIMIT 200", params
    )  # shortcut: no paging
    return _enrich_pending(rows) if user["role"] == "approver" else rows


@router.get("/cases/{case_id}")
def get_case(
    case_id: str,
    user: Party,
):
    return _detail(_visible_case(case_id, user, read=True), user)


@router.post("/cases/{case_id}/transition")
def transition(
    case_id: str,
    body: Json,
    user: Party,
):
    to, note = body.get("to_status"), body.get("note")
    if to not in workflow.STATUSES:
        return _bad("to_status", "to_status must be a valid status")
    if note is not None and (not isinstance(note, str) or len(note) > 1000):
        return _bad("note", "note must be text up to 1000 characters")
    case = _visible_case(case_id, user, read=False)
    frm = case["status"]
    workflow.check(user["role"], frm, to)
    if user["role"] == "approver" and _reviewed_by(case_id, user["user_id"]):
        raise HTTPException(403, "You reviewed this case and cannot decide it")

    uid, role = user["user_id"], user["role"]
    now = _now()
    if to in ("APPROVED", "REJECTED"):
        _event(case_id, uid, role, to, frm, to, note)
        _event(case_id, uid, role, "STATUS_CHANGED", frm, to, note)
        _event(case_id, "system", "system", "STATUS_CHANGED", to, "CLOSED")
        db.execute(
            f"UPDATE {config.table('cases')} SET status = 'CLOSED', updated_at = :now, closed_at = :now "
            "WHERE case_id = :c",
            {"now": now, "c": case_id},
        )
    else:
        etype = {"NEEDS_INFO": "INFO_REQUESTED"}.get(to, "STATUS_CHANGED")
        if frm == "NEEDS_INFO" and to == "IN_REVIEW":
            etype = "INFO_PROVIDED"
        _event(case_id, uid, role, etype, frm, to, note)
        assign = (
            uid if to == "IN_REVIEW" and role == "caseworker" else case["assigned_to"]
        )
        db.execute(
            f"UPDATE {config.table('cases')} SET status = :to, assigned_to = :a, updated_at = :now WHERE case_id = :c",
            {"to": to, "a": assign, "now": now, "c": case_id},
        )
    return _detail(_get_case(case_id), user)


def _dt(v):
    """Warehouse gives datetime, sqlite test db gives ISO text; return naive UTC or None."""
    if v is None:
        return None
    if isinstance(v, str):
        v = datetime.fromisoformat(v)
    return v.astimezone(UTC).replace(tzinfo=None) if v.tzinfo else v


def _avg(xs):
    return round(sum(xs) / len(xs), 2) if xs else None


def _pct(n, d):
    return round(100 * n / d, 1) if d else None


def _change(cur, prev):
    return round(100 * (cur - prev) / prev, 1) if cur is not None and prev else None


def _kpis(cs, now, outcome):
    """Core KPIs for a set of cases: count, avg close hours, breach rate, approval rate."""
    closed = [(c["closed_at"] - c["created_at"]).total_seconds() / 3600 for c in cs if c["closed_at"]]
    dec = [outcome[c["case_id"]] for c in cs if c["case_id"] in outcome]
    return {"cases": len(cs), "avg_hours_to_close": _avg(closed),
            "breach_rate_pct": _pct(sum(c["breached"] for c in cs), len(cs)),
            "approval_rate_pct": _pct(dec.count("APPROVED"), len(dec))}


# AI "next_step" predicts APPROVED if it starts with "approve"; REJECTED if it mentions reject/decline/deny/risk
# (the seed's "Send to approver with note on risk" is a caution); anything else is no prediction and is not compared.
_AI_APPROVE = re.compile(r"^\s*approve\b", re.IGNORECASE)
_AI_REJECT = re.compile(r"reject|decline|deny|\brisk", re.IGNORECASE)


@router.get("/metrics")
def metrics(user: Reporter, days: Annotated[int, Query(ge=0, le=3650)] = 0):
    # Base tables are small; fetch with plain SQL (works in sqlite and Databricks) and aggregate in Python.
    rows = db.query(
        "SELECT c.case_id, c.case_type, c.status, c.has_evidence, c.risk_score, c.assigned_to, c.created_at, "
        "c.closed_at, c.student_id, s.name AS student_name, s.prior_extensions, u.name AS assignee "
        f"FROM {config.table('cases')} c LEFT JOIN {config.table('students')} s ON s.student_id = c.student_id "
        f"LEFT JOIN {config.table('users')} u ON u.user_id = c.assigned_to"
    )
    events = db.query(
        f"SELECT case_id, ts, actor_role, event_type, to_status FROM {config.table('case_events')} ORDER BY ts"
    )
    sugg = db.query(f"SELECT case_id, ts, next_step FROM {config.table('ai_suggestions')} ORDER BY ts")
    now = datetime.now(UTC).replace(tzinfo=None)
    for c in rows:
        c["created_at"], c["closed_at"] = _dt(c["created_at"]), _dt(c["closed_at"])
        c["hours_open"] = (now - c["created_at"]).total_seconds() / 3600
        c["is_open"] = c["status"] != "CLOSED"
        c["breached"] = ((c["closed_at"] or now) - c["created_at"]).total_seconds() / 3600 > 72
        c["assignee"] = c["assignee"] or ("Unassigned" if not c["assigned_to"] else c["assigned_to"])
    outcome, first_staff = {}, {}  # outcome: last APPROVED/REJECTED event per case
    for e in events:
        e["ts"] = _dt(e["ts"])
        if e["event_type"] in ("APPROVED", "REJECTED"):
            outcome[e["case_id"]] = (e["event_type"], e["ts"])
        if e["actor_role"] in ("caseworker", "approver"):
            first_staff.setdefault(e["case_id"], e["ts"])
    decision = {k: v[0] for k, v in outcome.items()}

    # trends ignore `days`: last 28 days vs the 28 before
    cur = _kpis([c for c in rows if c["created_at"] >= now - timedelta(days=28)], now, decision)
    prev = _kpis(
        [c for c in rows if now - timedelta(days=56) <= c["created_at"] < now - timedelta(days=28)], now, decision
    )
    trends = {k: _change(cur[k], prev[k]) for k in cur}

    cs = [c for c in rows if not days or c["created_at"] >= now - timedelta(days=days)]
    ids = {c["case_id"] for c in cs}
    k = _kpis(cs, now, decision)
    closed_h = sorted((c["closed_at"] - c["created_at"]).total_seconds() / 3600 for c in cs if c["closed_at"])
    med = round(statistics.median(closed_h), 2) if closed_h else None
    open_cs = [c for c in cs if c["is_open"]]

    weeks = Counter(f"{(c['created_at'] - timedelta(days=c['created_at'].weekday())):%Y-%m-%d} 00:00:00" for c in cs)
    mix = Counter(c["status"] for c in cs)

    # dwell per status = time until the next STATUS_CHANGED of the same case (as v_status_dwell); terminal excluded
    by_case, dwell_h = {}, {}
    for e in events:
        if e["event_type"] == "STATUS_CHANGED" and e["case_id"] in ids:
            by_case.setdefault(e["case_id"], []).append(e)
    for evs in by_case.values():
        for a, b in pairwise(evs):
            dwell_h.setdefault(a["to_status"], []).append((b["ts"] - a["ts"]).total_seconds() / 3600)
    dwell = sorted(
        ({"status": s, "avg_hours": _avg(v), "transitions": len(v)}
         for s, v in dwell_h.items() if s not in ("CLOSED", "APPROVED", "REJECTED", "DECLINED")),
        key=lambda d: -d["avg_hours"],
    )

    resp = [(first_staff[c["case_id"]] - c["created_at"]).total_seconds() / 3600 for c in cs if c["case_id"] in first_staff]

    # AI agreement: latest suggestion per case vs the human decision made after it
    last_ai = {s["case_id"]: s for s in sugg if s["case_id"] in ids}
    compared = agreed = 0
    for cid, s in last_ai.items():
        pred = "APPROVED" if _AI_APPROVE.search(s["next_step"] or "") else (
            "REJECTED" if _AI_REJECT.search(s["next_step"] or "") else None)
        if pred and cid in outcome and outcome[cid][1] >= _dt(s["ts"]):
            compared += 1
            agreed += pred == outcome[cid][0]

    hist = [0] * 5
    for c in cs:
        if c["risk_score"] is not None:
            hist[min(int(c["risk_score"] * 100 // 20), 4)] += 1  # risk_score is 0-1

    def appr(group):
        d = [decision[c["case_id"]] for c in group if c["case_id"] in decision]
        return _pct(d.count("APPROVED"), len(d))

    with_ev = [c for c in cs if c["has_evidence"]]
    without_ev = [c for c in cs if not c["has_evidence"]]

    stud = {}
    for c in open_cs:
        s = stud.setdefault(c["student_id"], {"student_id": c["student_id"], "name": c["student_name"],
                                              "prior_extensions": int(c["prior_extensions"] or 0), "open_cases": 0})
        s["open_cases"] += 1
    repeat = sorted((s for s in stud.values() if s["prior_extensions"] >= 2),
                    key=lambda s: (-s["open_cases"], -s["prior_extensions"]))[:5]

    load = {}
    for c in open_cs:
        load.setdefault(c["assignee"], []).append(c["hours_open"])
    types = {}
    for c in cs:
        types.setdefault(c["case_type"], []).append(c["breached"])
    heat = Counter((c["case_type"], c["status"]) for c in cs)

    attention = sorted(open_cs, key=lambda c: (-c["hours_open"], -(c["risk_score"] if c["risk_score"] is not None else -1)))[:8]
    return {
        "volume_per_week": [{"week": w, "cases": n} for w, n in sorted(weeks.items())],
        "status_mix": [{"status": s, "cases": n} for s, n in mix.most_common()],
        "total_cases": k["cases"],
        "avg_hours_to_close": k["avg_hours_to_close"],
        "avg_hours_per_status": dwell,
        "bottleneck": dwell[0] if dwell else None,
        "sla_breaches": sum(c["breached"] for c in cs),
        "open_cases": len(open_cs),
        "overdue_now": sum(c["hours_open"] > 72 for c in open_cs),
        "breach_rate_pct": k["breach_rate_pct"],
        "approval_rate_pct": k["approval_rate_pct"],
        "median_hours_to_close": med,
        "first_response_hours": _avg(resp),
        "awaiting_student": sum(c["status"] == "NEEDS_INFO" for c in cs),
        "trends": trends,
        "attention": [
            {"case_id": c["case_id"], "student_name": c["student_name"], "case_type": c["case_type"],
             "status": c["status"], "hours_open": round(c["hours_open"], 1),
             "risk_score": None if c["risk_score"] is None else round(float(c["risk_score"]), 3),
             "assigned_to": c["assignee"] if c["assigned_to"] else None}
            for c in attention
        ],
        "ai_agreement": {"compared": compared, "agreed": agreed, "pct": _pct(agreed, compared)},
        "risk_histogram": [{"bucket": f"{i * 20}-{i * 20 + 20}", "cases": n} for i, n in enumerate(hist)],
        "evidence_gap": {"without_evidence_pct": _pct(len(without_ev), len(cs)),
                         "approval_rate_with": appr(with_ev), "approval_rate_without": appr(without_ev)},
        "repeat_students": repeat,
        "workload": sorted(
            ({"assignee": a, "open_cases": len(h), "avg_hours_open": _avg(h)} for a, h in load.items()),
            key=lambda w: -w["open_cases"],
        ),
        "type_breach": sorted(
            ({"case_type": t, "cases": len(b), "breach_rate_pct": _pct(sum(b), len(b))} for t, b in types.items()),
            key=lambda x: -x["breach_rate_pct"],
        ),
        "type_status_heatmap": [{"case_type": t, "status": s, "cases": n} for (t, s), n in sorted(heat.items())],
    }
