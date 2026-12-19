from conftest import GOOD, as_user, make_case, move, to_pending


def test_auth_missing_and_unknown(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers=as_user("nobody")).status_code == 401
    assert len(client.get("/api/demo-users").json()) == 6


def test_role_comes_from_table_not_client(client):
    h = {**as_user("u_s001"), "X-Role": "approver"}
    assert client.get("/api/me", headers=h).json()["role"] == "student"
    cid = to_pending(client)
    r = client.post(
        f"/api/cases/{cid}/transition",
        json={"to_status": "APPROVED", "role": "approver"},
        headers=h,
    )
    assert r.status_code == 403


def test_student_cannot_read_other_students_case(client):
    cid = make_case(client, "u_s001")["case_id"]
    assert client.get(f"/api/cases/{cid}", headers=as_user("u_s002")).status_code == 404
    assert move(client, "u_s002", cid, "IN_REVIEW").status_code == 404
    assert client.get(f"/api/cases/{cid}", headers=as_user("u_s001")).status_code == 200
    assert client.get("/api/cases", headers=as_user("u_s002")).json() == []


def test_student_and_caseworker_cannot_approve(client):
    cid = to_pending(client)
    assert move(client, "u_s001", cid, "APPROVED").status_code == 403
    assert move(client, "u_rahul", cid, "APPROVED").status_code == 403
    assert client.get("/api/metrics", headers=as_user("u_s001")).status_code == 403


def test_invalid_transition_409(client):
    cid = make_case(client)["case_id"]  # TRIAGED
    assert move(client, "u_rahul", cid, "PENDING_APPROVAL").status_code == 409
    assert move(client, "u_mehta", cid, "APPROVED").status_code == 409
    assert move(client, "u_rahul", cid, "BOGUS").status_code == 422


def test_approve_closes_with_audit_rows(client):
    cid = to_pending(client)
    r = move(client, "u_mehta", cid, "APPROVED", "ok")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "CLOSED" and body["closed_at"]
    ev = [
        (e["event_type"], e["from_status"], e["to_status"], e["actor_id"])
        for e in body["events"]
    ]
    assert ev == [
        ("SUBMITTED", None, "NEW", "u_s001"),
        ("AI_SUGGESTED", None, None, "ai"),
        ("STATUS_CHANGED", "NEW", "TRIAGED", "system"),
        ("STATUS_CHANGED", "TRIAGED", "IN_REVIEW", "u_rahul"),
        ("STATUS_CHANGED", "IN_REVIEW", "PENDING_APPROVAL", "u_rahul"),
        ("APPROVED", "PENDING_APPROVAL", "APPROVED", "u_mehta"),
        ("STATUS_CHANGED", "PENDING_APPROVAL", "APPROVED", "u_mehta"),
        ("STATUS_CHANGED", "APPROVED", "CLOSED", "system"),
    ]
    assert body["allowed_transitions"] == []
    assert move(client, "u_mehta", cid, "REJECTED").status_code == 409


def test_needs_info_roundtrip_and_detail_shape(client):
    cid = make_case(client)["case_id"]
    move(client, "u_rahul", cid, "IN_REVIEW")
    assert move(client, "u_s001", cid, "NEEDS_INFO").status_code == 403
    assert move(client, "u_rahul", cid, "NEEDS_INFO", "need note").status_code == 200
    assert move(client, "u_rahul", cid, "IN_REVIEW").status_code == 403
    d = move(client, "u_s001", cid, "IN_REVIEW", "here").json()
    assert d["events"][-1]["event_type"] == "INFO_PROVIDED"
    assert {
        "student",
        "ai_suggestion",
        "score",
        "events",
        "allowed_transitions",
    } <= d.keys()
    assert d["ai_suggestion"]["policy_ids"] and d["score"]["reasons"]


def test_validation_422(client):
    for field, val in [("case_type", "grade"), ("course", "x"), ("description", "short"),
                       ("requested_days", 15), ("requested_days", 0), ("requested_days", "3"),
                       ("has_evidence", "yes")]:  # fmt: skip
        r = client.post(
            "/api/cases", json={**GOOD, field: val}, headers=as_user("u_s001")
        )
        assert (
            r.status_code == 422 and r.json()["field"] == field and r.json()["detail"]
        ), field
    assert (
        client.post("/api/cases", json=GOOD, headers=as_user("u_rahul")).status_code
        == 403
    )


def test_declined_request_creates_no_case(client, fake_db):
    r = client.post(
        "/api/cases",
        json={**GOOD, "description": "Please change my grade for the exam to an A."},
        headers=as_user("u_s001"),
    )
    assert r.status_code == 200
    j = r.json()
    assert j["declined"] is True and j["message"] and j["redirect"]
    assert fake_db.execute("SELECT count(*) AS n FROM cases").fetchone()["n"] == 0
    ev = fake_db.execute("SELECT event_type FROM case_events").fetchall()
    assert [e["event_type"] for e in ev] == ["REQUEST_DECLINED"]


def test_approver_who_reviewed_cannot_approve(client, fake_db):
    cid = to_pending(client)
    fake_db.execute(
        "INSERT INTO case_events VALUES ('E1',?,'2026-01-01','u_mehta','approver','STATUS_CHANGED','NEW','IN_REVIEW',NULL)",
        (cid,),
    )
    assert move(client, "u_mehta", cid, "APPROVED").status_code == 403


def test_approver_queue_carries_ai_and_reviewer_note(client):
    cid = make_case(client)["case_id"]
    move(client, "u_rahul", cid, "IN_REVIEW")
    move(client, "u_rahul", cid, "PENDING_APPROVAL", "evidence checked")
    row = client.get("/api/cases", headers=as_user("u_mehta")).json()[0]
    assert row["case_id"] == cid and row["student_name"] == "Stu One" and row["student_program"] == "BSc"
    assert row["ai_summary"] and isinstance(row["policy_ids"], list) and row["reviewer_note"] == "evidence checked"
    assert "reasons" in row and "mismatch" in row
    caseworker_row = client.get("/api/cases", headers=as_user("u_rahul")).json()[0]
    assert "ai_summary" not in caseworker_row  # other roles keep the plain list


def test_decided_view_splits_approved_and_rejected(client):
    a, b = to_pending(client), to_pending(client)
    assert move(client, "u_mehta", a, "APPROVED", "fine").status_code == 200
    assert move(client, "u_mehta", b, "REJECTED", "no proof").status_code == 200
    rows = client.get("/api/cases?view=decided", headers=as_user("u_mehta")).json()
    got = {r["case_id"]: (r["decision"], r["decision_note"]) for r in rows}
    assert got == {a: ("APPROVED", "fine"), b: ("REJECTED", "no proof")}
    assert rows[0]["case_id"] == b and rows[0]["decided_at"]  # newest decision first
    assert client.get("/api/cases", headers=as_user("u_mehta")).json() == []
    other = client.get("/api/cases?view=decided", headers=as_user("u_rahul")).json()
    assert all("decision" not in r for r in other)  # view is approver-only


def test_approver_can_still_read_case_they_decided(client):
    cid = to_pending(client)
    assert move(client, "u_mehta", cid, "REJECTED", "no proof").status_code == 200
    r = client.get(f"/api/cases/{cid}", headers=as_user("u_mehta"))
    assert r.status_code == 200 and r.json()["status"] == "CLOSED"
    assert client.get("/api/cases", headers=as_user("u_mehta")).json() == []  # queue stays pending-only


def test_approver_sees_only_pending(client):
    cid = make_case(client)["case_id"]
    assert client.get("/api/cases", headers=as_user("u_mehta")).json() == []
    assert (
        client.get(f"/api/cases/{cid}", headers=as_user("u_mehta")).status_code == 404
    )
    assert client.get(f"/api/cases/{cid}", headers=as_user("u_asha")).status_code == 403
