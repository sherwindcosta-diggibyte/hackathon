from datetime import UTC, datetime, timedelta

from conftest import as_user

NOW = datetime.now(UTC).replace(tzinfo=None)  # routes treat stored timestamps as naive UTC
H = lambda h: (NOW - timedelta(hours=h)).isoformat()
URL = "/api/metrics"


def _case(con, cid, sid, status, age_h, risk, ev=True, ctype="extension", assignee=None, closed_after=None):
    closed = H(age_h - closed_after) if closed_after is not None else None
    con.execute(
        "INSERT INTO cases VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (cid, sid, ctype, "X", "d", 3, ev, status, "low", risk, assignee, H(age_h), H(age_h), closed),
    )


def _event(con, cid, age_h, role, etype, to=None):
    con.execute(
        "INSERT INTO case_events VALUES (?,?,?,?,?,?,?,?,?)",
        (f"E{cid}{age_h}{etype}", cid, H(age_h), "a", role, etype, None, to, None),
    )


def seed(con):
    _case(con, "C1", "S001", "CLOSED", 200, 0.1, True, closed_after=50, assignee="u_rahul")  # approved, 50h
    _case(con, "C2", "S002", "CLOSED", 200, 0.9, False, "fee_waiver", "u_sana", closed_after=100)  # rejected, breach
    _case(con, "C3", "S002", "IN_REVIEW", 100, 0.5, False, assignee="u_rahul")  # overdue
    _case(con, "C4", "S002", "NEEDS_INFO", 10, None, True, assignee=None)
    for cid, dec in (("C1", "APPROVED"), ("C2", "REJECTED")):
        _event(con, cid, 199, "caseworker", "STATUS_CHANGED", "IN_REVIEW")
        _event(con, cid, 150 if cid == "C1" else 120, "approver", dec, dec)
    _event(con, "C1", 200, "student", "SUBMITTED", "NEW")
    _event(con, "C3", 99, "caseworker", "STATUS_CHANGED", "IN_REVIEW")
    _event(con, "C3", 90, "caseworker", "STATUS_CHANGED", "PENDING_APPROVAL")
    con.execute("INSERT INTO ai_suggestions VALUES ('A1','C1',?, 'm','s','Approve 3 days','P-03','{}')", (H(199),))
    con.execute("INSERT INTO ai_suggestions VALUES ('A2','C2',?, 'm','s','Approve 3 days','P-03','{}')", (H(199),))
    con.execute("INSERT INTO ai_suggestions VALUES ('A3','C3',?, 'm','s','Check evidence','P-03','{}')", (H(99),))


def get(client, q=""):
    r = client.get(URL + q, headers=as_user("u_asha"))
    assert r.status_code == 200, r.text
    return r.json()


def test_empty_tables(client):
    d = get(client)
    assert d["total_cases"] == 0 and d["open_cases"] == 0 and d["sla_breaches"] == 0
    assert d["avg_hours_to_close"] is None and d["median_hours_to_close"] is None
    assert d["breach_rate_pct"] is None and d["approval_rate_pct"] is None
    assert d["first_response_hours"] is None and d["bottleneck"] is None
    assert d["trends"] == {"cases": None, "avg_hours_to_close": None, "breach_rate_pct": None, "approval_rate_pct": None}
    assert d["attention"] == [] and d["workload"] == [] and d["repeat_students"] == []
    assert d["ai_agreement"] == {"compared": 0, "agreed": 0, "pct": None}
    assert [b["cases"] for b in d["risk_histogram"]] == [0] * 5
    assert d["evidence_gap"]["without_evidence_pct"] is None


def test_values(client, fake_db):
    seed(fake_db)
    d = get(client)
    assert d["total_cases"] == 4 and d["open_cases"] == 2
    assert d["overdue_now"] == 1 and d["awaiting_student"] == 1
    assert d["sla_breaches"] == 2 and d["breach_rate_pct"] == 50.0  # C2 (100h) and C3 (100h open)
    assert d["avg_hours_to_close"] == 75.0 and d["median_hours_to_close"] == 75.0
    assert d["approval_rate_pct"] == 50.0
    assert d["first_response_hours"] is not None and d["first_response_hours"] > 0
    assert [b["bucket"] for b in d["risk_histogram"]] == ["0-20", "20-40", "40-60", "60-80", "80-100"]
    assert [b["cases"] for b in d["risk_histogram"]] == [1, 0, 1, 0, 1]
    assert d["evidence_gap"] == {"without_evidence_pct": 50.0, "approval_rate_with": 100.0, "approval_rate_without": 0.0}
    assert d["ai_agreement"] == {"compared": 2, "agreed": 1, "pct": 50.0}  # C3 "Check evidence" is not compared
    assert d["repeat_students"] == [{"student_id": "S002", "name": "Stu Two", "prior_extensions": 3, "open_cases": 2}]
    assert [a["case_id"] for a in d["attention"]] == ["C3", "C4"]
    assert d["attention"][0]["assigned_to"] == "Rahul" and d["attention"][1]["assigned_to"] is None
    assert {w["assignee"]: w["open_cases"] for w in d["workload"]} == {"Rahul": 1, "Unassigned": 1}
    assert d["type_breach"][0] == {"case_type": "fee_waiver", "cases": 1, "breach_rate_pct": 100.0}
    assert {"case_type": "extension", "status": "IN_REVIEW", "cases": 1} in d["type_status_heatmap"]
    st = [x["status"] for x in d["avg_hours_per_status"]]
    assert "CLOSED" not in st and "APPROVED" not in st and "REJECTED" not in st
    assert d["bottleneck"] == d["avg_hours_per_status"][0]
    assert d["trends"]["cases"] is None  # no cases older than 28 days to compare with


def test_days_filter(client, fake_db):
    seed(fake_db)
    d = get(client, "?days=1")  # only C4 (10h old)
    assert d["total_cases"] == 1 and d["open_cases"] == 1 and d["overdue_now"] == 0
    assert get(client, "?days=0")["total_cases"] == 4


def test_trends(client, fake_db):
    for i in range(2):
        _case(fake_db, f"N{i}", "S001", "TRIAGED", 24 * 5, 0.2)  # current window
    _case(fake_db, "P0", "S001", "TRIAGED", 24 * 40, 0.2)  # previous window
    assert get(client)["trends"]["cases"] == 100.0


def test_requires_reporter_and_valid_days(client):
    assert client.get(URL, headers=as_user("u_s001")).status_code == 403
    assert client.get(URL + "?days=-1", headers=as_user("u_asha")).status_code == 422
