"""Create and fill the APP-003 tables with SYNTHETIC data. Re-running resets these tables only.

Run from the repo root:  uv run python backend/seed/seed_casemgmt_2026-12-19.py
"""

import os
import random
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState
from dotenv import load_dotenv

load_dotenv()
C, S = os.environ["UC_CATALOG"], os.environ["UC_SCHEMA"]
WH = os.environ["DATABRICKS_WAREHOUSE_ID"]
w = WorkspaceClient()
rnd = random.Random(2026)
NOW = datetime.now(UTC).replace(microsecond=0, tzinfo=None)


def run(sql: str):
    r = w.statement_execution.execute_statement(
        statement=sql, warehouse_id=WH, wait_timeout="50s"
    )
    while r.status.state in (StatementState.PENDING, StatementState.RUNNING):
        time.sleep(2)
        r = w.statement_execution.get_statement(r.statement_id)
    if r.status.state != StatementState.SUCCEEDED:
        raise RuntimeError(
            f"{r.status.error.message if r.status.error else r.status.state}: {sql[:80]}"
        )
    return r


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, datetime):
        return f"TIMESTAMP'{v:%Y-%m-%d %H:%M:%S}'"
    if isinstance(v, (int, float)):
        return repr(round(v, 3)) if isinstance(v, float) else str(v)
    return "'" + str(v).replace("\\", "\\\\").replace("'", "''") + "'"


def insert(table: str, cols: list[str], rows: list[tuple]):
    for i in range(0, len(rows), 40):
        vals = ",".join(
            "(" + ",".join(lit(v) for v in r) + ")" for r in rows[i : i + 40]
        )
        run(f"INSERT INTO {C}.{S}.{table} ({','.join(cols)}) VALUES {vals}")


ddl = (
    (Path(__file__).parent / "schema_2026-12-19.sql")
    .read_text()
    .replace("{C}", C)
    .replace("{S}", S)
)
ddl = "\n".join(line for line in ddl.splitlines() if not line.startswith("--"))
for stmt in [s.strip() for s in ddl.split(";\n") if s.strip()]:
    run(stmt.rstrip(";"))

# ---- users and students (fake names) ----
first = [
    "Priya",
    "Arjun",
    "Meera",
    "Kabir",
    "Ananya",
    "Rohan",
    "Isha",
    "Vikram",
    "Neha",
    "Aditya",
    "Sara",
    "Dev",
    "Tara",
    "Nikhil",
    "Zoya",
    "Karan",
    "Diya",
    "Rahul S",
    "Maya",
    "Imran",
]
last = [
    "Sharma",
    "Rao",
    "Iyer",
    "Nair",
    "Gupta",
    "Khan",
    "Patel",
    "Das",
    "Menon",
    "Reddy",
]
programs = [
    "BSc Computer Science",
    "BA Economics",
    "BEng Mechanical",
    "BSc Biology",
    "BCom",
    "MSc Data Science",
]
students = []
for i in range(1, 41):
    name = f"{first[(i - 1) % len(first)]} {last[(i * 3) % len(last)]}"
    students.append(
        (
            f"S{i:03d}",
            name,
            rnd.choice(programs),
            rnd.choice([0, 0, 0, 1, 1, 2, 3]),
            rnd.choice(["low", "mid", "mid", "high"]),
        )
    )
insert(
    "students",
    ["student_id", "name", "program", "prior_extensions", "gpa_band"],
    students,
)
sinfo = {s[0]: s for s in students}

users = [
    ("u_s001", students[0][1], "student", "S001"),
    ("u_s002", students[1][1], "student", "S002"),
    ("u_s003", students[2][1], "student", "S003"),
    ("u_s004", students[3][1], "student", "S004"),
    ("u_rahul", "Rahul Verma", "caseworker", None),
    ("u_sana", "Sana Joseph", "caseworker", None),
    ("u_mehta", "Dr. Mehta", "approver", None),
    ("u_asha", "Asha Pillai", "analyst", None),
]
insert("users", ["user_id", "name", "role", "student_id"], users)

policies = [
    (
        "P-01",
        "Extension limits",
        "extension",
        "A student may request an extension of up to 7 calendar days for one assignment. Longer extensions need approver sign-off.",
    ),
    (
        "P-02",
        "Evidence for medical reasons",
        "extension",
        "Medical extensions need a doctor's note dated within the extension period.",
    ),
    (
        "P-03",
        "Evidence for technical failure",
        "extension",
        "Technical failure (laptop, network) needs proof such as a repair receipt or provider outage notice.",
    ),
    (
        "P-04",
        "Repeat requests",
        "extension",
        "A student with 2 or more extensions this term is flagged for closer review by a caseworker.",
    ),
    (
        "P-05",
        "Bereavement and emergencies",
        "extension",
        "Family bereavement or emergencies can receive up to 14 days without further evidence on first request.",
    ),
    (
        "P-06",
        "Late requests",
        "extension",
        "Requests made after the deadline are reviewed case by case and need a clear reason for the delay.",
    ),
    (
        "P-07",
        "Fee hardship waiver",
        "fee_waiver",
        "A partial fee waiver may be granted for documented financial hardship, reviewed by the approver.",
    ),
    (
        "P-08",
        "Fee instalments",
        "fee_waiver",
        "Students may split tuition fees into up to 3 instalments without approval.",
    ),
    (
        "P-09",
        "Out of scope requests",
        "none",
        "Grade changes, exam re-marks and disciplinary matters are handled by the Exam Office and cannot be raised here.",
    ),
    (
        "P-10",
        "Approval authority",
        "all",
        "Only an approver may approve or reject. The caseworker who reviewed a case cannot approve it.",
    ),
]
insert("policies", ["policy_id", "title", "case_type", "text"], policies)

# ---- cases and events ----
courses = [
    "Data Structures",
    "Microeconomics",
    "Thermodynamics",
    "Genetics",
    "Accounting 101",
    "Machine Learning",
    "Linear Algebra",
    "Operating Systems",
]
reasons = [
    ("laptop crashed and I lost my work", True, "P-03"),
    ("I was ill and have a doctor's note", True, "P-02"),
    ("a family emergency came up", False, "P-05"),
    ("my internet was down for days", True, "P-03"),
    ("I had a clash with another deadline", False, "P-01"),
    ("I was hospitalised for a week", True, "P-02"),
]
cw = ["u_rahul", "u_sana"]
cases, events, sugg = [], [], []
eid = 0


def ev(cid, ts, actor, role, etype, frm=None, to=None, detail=None):
    global eid
    eid += 1
    events.append((f"E{eid:05d}", cid, ts, actor, role, etype, frm, to, detail))


def hrs(a, b):
    return timedelta(hours=rnd.uniform(a, b))


STATES = ["TRIAGED", "IN_REVIEW", "NEEDS_INFO", "PENDING_APPROVAL"]
for n in range(1, 151):
    cid = f"C{1000 + n}"
    sid = f"S{rnd.randint(1, 40):03d}"
    st = sinfo[sid]
    ctype = "fee_waiver" if rnd.random() < 0.15 else "extension"
    reason, evidence, pol = rnd.choice(reasons)
    days = rnd.choice([2, 3, 4, 5, 5, 7, 7, 10, 14])
    course = rnd.choice(courses)
    desc = (
        f"I need a {days}-day extension for {course} because {reason}."
        if ctype == "extension"
        else f"I am requesting a fee hardship waiver because {reason}."
    )
    risk = (
        0.12
        + 0.11 * st[3]
        + 0.025 * days
        - (0.12 if evidence else 0)
        + (0.1 if st[4] == "low" else 0)
        + rnd.uniform(-0.06, 0.06)
    )
    risk = min(max(risk, 0.02), 0.98)
    prio = (
        "high" if (days >= 10 or risk > 0.55) else ("medium" if risk > 0.3 else "low")
    )
    is_open = n > 130
    created = (
        NOW - timedelta(days=rnd.uniform(0.2, 5))
        if is_open
        else NOW - timedelta(days=rnd.uniform(6, 60))
    )
    rev = rnd.choice(cw)
    t = created
    ev(cid, t, f"u_{sid.lower()}", "student", "SUBMITTED", None, "NEW", desc[:120])
    t += timedelta(minutes=1)
    ev(cid, t, "ai", "ai", "AI_SUGGESTED", None, None, f"suggest review under {pol}")
    ev(cid, t, "system", "system", "STATUS_CHANGED", "NEW", "TRIAGED")
    path = ["TRIAGED"]
    steps = [("IN_REVIEW", rev, "caseworker", hrs(2, 20))]
    if rnd.random() < 0.15:
        steps += [
            ("NEEDS_INFO", rev, "caseworker", hrs(1, 6)),
            ("IN_REVIEW", f"u_{sid.lower()}", "student", hrs(4, 24)),
        ]
    steps += [("PENDING_APPROVAL", rev, "caseworker", hrs(2, 30))]
    approved = rnd.random() > risk * 0.9
    steps += [
        ("APPROVED" if approved else "REJECTED", "u_mehta", "approver", hrs(12, 96)),
        ("CLOSED", "system", "system", timedelta(0)),
    ]
    if is_open:
        steps = steps[: rnd.randint(1, 4)]
    prev, status, closed = "TRIAGED", "TRIAGED", None
    for to, actor, role, dt in steps:
        t += dt
        if t > NOW:
            break
        etype = {
            "APPROVED": "APPROVED",
            "REJECTED": "REJECTED",
            "NEEDS_INFO": "INFO_REQUESTED",
        }.get(to, "STATUS_CHANGED")
        if to == "IN_REVIEW" and prev == "NEEDS_INFO":
            ev(cid, t, actor, role, "INFO_PROVIDED", prev, to)
        else:
            ev(cid, t, actor, role, etype, prev, to)
        if etype != "STATUS_CHANGED" and to in ("APPROVED", "REJECTED"):
            ev(cid, t, actor, role, "STATUS_CHANGED", prev, to)
        prev = status = to
        if to == "CLOSED":
            closed = t
    cases.append(
        (
            cid,
            sid,
            ctype,
            course,
            desc,
            days,
            evidence,
            status,
            prio,
            risk,
            None if status == "TRIAGED" else rev,
            created,
            min(t, NOW),
            closed,
        )
    )
    if n % 5 == 0 or is_open:
        step = (
            f"Approve {days} days"
            if risk < 0.5
            else "Send to approver with note on risk"
        )
        sugg.append(
            (
                f"A{n:04d}",
                cid,
                created + timedelta(minutes=1),
                "seed",
                f"{ctype} request, {days} days, evidence={'yes' if evidence else 'no'}. Policy {pol} applies.",
                step,
                pol,
                "{}",
            )
        )

insert(
    "cases",
    [
        "case_id",
        "student_id",
        "case_type",
        "course",
        "description",
        "requested_days",
        "has_evidence",
        "status",
        "priority",
        "risk_score",
        "assigned_to",
        "created_at",
        "updated_at",
        "closed_at",
    ],
    cases,
)
insert(
    "case_events",
    [
        "event_id",
        "case_id",
        "ts",
        "actor_id",
        "actor_role",
        "event_type",
        "from_status",
        "to_status",
        "detail",
    ],
    events,
)
insert(
    "ai_suggestions",
    [
        "suggestion_id",
        "case_id",
        "ts",
        "model",
        "summary",
        "next_step",
        "policy_ids",
        "raw_json",
    ],
    sugg,
)

for t_ in [
    "users",
    "students",
    "policies",
    "cases",
    "case_events",
    "ai_suggestions",
    "v_case_metrics",
    "v_status_dwell",
]:
    print(t_, run(f"SELECT count(*) FROM {C}.{S}.{t_}").result.data_array[0][0])
