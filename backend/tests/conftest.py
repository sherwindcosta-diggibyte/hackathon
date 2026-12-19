"""In-memory fake of backend.app.db (sqlite) so unit tests never touch Databricks."""

import sqlite3
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from backend.app import ai_stub, auth, db, routes
from backend.app.main import app

PREFIX = "test_cat.test_sch."
SCHEMA = """
CREATE TABLE users (user_id, name, role, student_id);
CREATE TABLE students (student_id, name, program, prior_extensions, gpa_band);
CREATE TABLE policies (policy_id, title, case_type, text);
CREATE TABLE cases (case_id, student_id, case_type, course, description, requested_days, has_evidence, status,
  priority, risk_score, assigned_to, created_at, updated_at, closed_at);
CREATE TABLE case_events (event_id, case_id, ts, actor_id, actor_role, event_type, from_status, to_status, detail);
CREATE TABLE ai_suggestions (suggestion_id, case_id, ts, model, summary, next_step, policy_ids, raw_json);
"""
USERS = [
    ("u_s001", "Stu One", "student", "S001"), ("u_s002", "Stu Two", "student", "S002"),
    ("u_rahul", "Rahul", "caseworker", None), ("u_sana", "Sana", "caseworker", None),
    ("u_mehta", "Mehta", "approver", None), ("u_asha", "Asha", "analyst", None),
]  # fmt: skip
GOOD = {
    "case_type": "extension",
    "course": "Data Structures",
    "description": "My laptop crashed and I lost my work, I need an extension.",
    "requested_days": 3,
    "has_evidence": True,
}


@pytest.fixture(autouse=True)
def fake_db(monkeypatch):
    monkeypatch.setenv("UC_CATALOG", "test_cat")
    monkeypatch.setenv("UC_SCHEMA", "test_sch")
    con = sqlite3.connect(":memory:", check_same_thread=False)
    con.row_factory = lambda cur, row: {
        d[0]: v for d, v in zip(cur.description, row, strict=True)
    }
    con.executescript(SCHEMA)
    con.executemany("INSERT INTO users VALUES (?,?,?,?)", USERS)
    con.executemany(
        "INSERT INTO students VALUES (?,?,?,?,?)",
        [("S001", "Stu One", "BSc", 0, "mid"), ("S002", "Stu Two", "BA", 3, "low")],
    )
    con.execute(
        "INSERT INTO policies VALUES ('P-03','Tech','extension','x'), ('P-09','Out','none','x')"
    )

    def _p(params):
        return {
            k: (v.isoformat() if isinstance(v, datetime) else v)
            for k, v in (params or {}).items()
        }

    def query(sql, params=None):
        return con.execute(sql.replace(PREFIX, ""), _p(params)).fetchall()

    def execute(sql, params=None):
        con.execute(sql.replace(PREFIX, ""), _p(params))

    monkeypatch.setattr(db, "query", query)
    monkeypatch.setattr(db, "execute", execute)
    # never call the real model from unit tests
    monkeypatch.setattr(routes, "screen_and_summarise", ai_stub.screen_and_summarise)
    monkeypatch.setattr(routes, "score_case", ai_stub.score_case)
    auth.clear_cache()
    yield con
    auth.clear_cache()


@pytest.fixture
def client():
    return TestClient(app)


def as_user(uid):
    return {"X-Demo-User": uid}


def make_case(client, uid="u_s001", **over):
    r = client.post("/api/cases", json={**GOOD, **over}, headers=as_user(uid))
    assert r.status_code == 200, r.text
    return r.json()


def move(client, uid, cid, to, note=None):
    return client.post(
        f"/api/cases/{cid}/transition",
        json={"to_status": to, "note": note},
        headers=as_user(uid),
    )


def to_pending(client):
    cid = make_case(client)["case_id"]
    assert move(client, "u_rahul", cid, "IN_REVIEW").status_code == 200
    assert move(client, "u_rahul", cid, "PENDING_APPROVAL").status_code == 200
    return cid
