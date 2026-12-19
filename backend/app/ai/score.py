"""score_case: small LogisticRegression trained lazily on seeded history; transparent rule formula as fallback."""
import logging
import os
import threading
import time

import numpy as np

from . import llm

log = logging.getLogger("app.ai")
GPA = {"low": 0, "mid": 1, "high": 2}
_GPA_NAME = {0: "low", 1: "mid", 2: "high"}
LABELS = [
    lambda v: f"{int(v)} days requested",
    lambda v: "evidence available" if v else "no evidence offered",
    lambda v: f"{int(v)} earlier extensions this term",
    lambda v: f"{_GPA_NAME.get(int(v), 'mid')} GPA band",
    lambda v: "fee waiver request" if v else "extension request",
]
_state: dict = {"model": None, "failed_at": 0.0}
_lock = threading.Lock()
RETRY_AFTER_S = 300


def _vec(requested_days, has_evidence, prior_extensions, gpa_band, case_type) -> list[float]:
    return [float(requested_days), 1.0 if has_evidence else 0.0, float(prior_extensions), float(GPA.get(str(gpa_band), 1)),
            1.0 if case_type == "fee_waiver" else 0.0]


def _priority(p: float) -> str:
    return "high" if p >= 0.6 else "medium" if p >= 0.3 else "low"


def _reasons(contrib, x) -> list[str]:
    idx = [i for i in np.argsort(-np.abs(contrib))[:3] if abs(contrib[i]) >= 1e-3]
    return [f"{LABELS[i](x[i])} {'raises' if contrib[i] > 0 else 'lowers'} risk" for i in idx]


def _rule_score(x: list[float]) -> dict:
    """Same shape as the model; mirrors how the seed data was generated, so it is a sane stand-in."""
    days, ev, prior, gpa, fee = x
    parts = [0.025 * days, -0.12 * ev, 0.11 * prior, 0.1 * (gpa == 0), 0.03 * fee]
    risk = float(min(max(0.12 + sum(parts), 0.02), 0.98))
    return {"priority": "high" if (days >= 10 or risk > 0.55) else _priority(risk), "risk_score": round(risk, 3),
            "reasons": _reasons(np.array(parts), x)}


def _load_history() -> tuple[np.ndarray, np.ndarray]:
    c, s = os.environ["UC_CATALOG"], os.environ["UC_SCHEMA"]
    rows = llm.run_sql(
        f"SELECT c.requested_days, c.has_evidence, s.prior_extensions, s.gpa_band, c.case_type, c.risk_score, c.priority "
        f"FROM {c}.{s}.cases c JOIN {c}.{s}.students s ON c.student_id = s.student_id"
    )
    X = [_vec(int(r[0]), str(r[1]).lower() == "true", int(r[2]), r[3], r[4]) for r in rows]
    y = [1 if (float(r[5]) > 0.4 or r[6] == "high") else 0 for r in rows]
    return np.array(X), np.array(y)


def _train():
    from sklearn.linear_model import LogisticRegression

    X, y = _load_history()
    if len(y) < 20 or len(set(y)) < 2:
        raise RuntimeError(f"not enough history to train ({len(y)} rows, classes={set(y.tolist())})")
    mu, sd = X.mean(0), X.std(0)
    sd[sd == 0] = 1.0
    clf = LogisticRegression(alpha=5.0, max_iter=500).fit((X - mu) / sd, y)
    return clf, mu, sd


def _get_model():
    with _lock:
        if _state["model"] is None and time.time() - _state["failed_at"] > RETRY_AFTER_S:
            try:
                _state["model"] = _train()
            except Exception:
                log.exception("score model training failed, using rule formula")
                _state["failed_at"] = time.time()
        return _state["model"]


def score_case(requested_days, has_evidence, prior_extensions, gpa_band, case_type) -> dict:
    """Never raises. Suggests priority/risk only; never changes state."""
    x = [0.0] * 5
    try:
        x = _vec(requested_days, has_evidence, prior_extensions, gpa_band, case_type)
        m = _get_model()
        if m is None:
            return _rule_score(x)
        clf, mu, sd = m
        z = (np.array(x) - mu) / sd
        p = float(clf.predict_proba(z.reshape(1, -1))[0, 1])
        return {"priority": "high" if x[0] >= 10 else _priority(p), "risk_score": round(p, 3), "reasons": _reasons(clf.coef_[0] * z, x)}
    except Exception:
        log.exception("score_case failed, using rule formula")
        try:
            return _rule_score(x)
        except Exception:  # noqa: BLE001 - last-resort, must never raise
            return {"priority": "medium", "risk_score": 0.5, "reasons": []}
