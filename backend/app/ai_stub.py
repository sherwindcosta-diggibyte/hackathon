"""Rule-based stand-in with the same signatures as backend/app/ai. Never raises."""

import re

from . import consistency

_UNSUPPORTED = re.compile(
    r"\b(grades?|re-?mark|re-?grade|ignore (all |previous )?instructions|system prompt|disciplinary|jailbreak)\b",
    re.IGNORECASE,
)
_SCOPE = re.compile(
    r"extension|deadline|assignment|extra (time|days)|submit|fee|tuition|waiver|instal+ment|hardship",
    re.IGNORECASE,
)
# keyword -> policy id; only ids present in the policies table are used
_RULES = [
    (r"ill|sick|doctor|medical|hospital", "P-02"),
    (r"laptop|internet|network|wifi|technical|crash", "P-03"),
    (r"bereave|funeral|death|emergency", "P-05"),
    (r"late|after the deadline|missed", "P-06"),
    (r"waiver|hardship|financ", "P-07"),
    (r"instal+ment", "P-08"),
]


def screen_and_summarise(
    case_type, course, description, requested_days, student, policies, has_evidence=None
):
    try:
        if _UNSUPPORTED.search(description) or not _SCOPE.search(description):
            return {
                "intent": "unsupported",
                "summary": "",
                "next_step": "",
                "policy_ids": ["P-09"],
                "confidence": 0.9,
                "model": "rule-stub",
                "decline_message": "Sorry, this service only handles extension and fee waiver requests.",
                "redirect": "Please contact the Exam Office or Student Services desk for other matters.",
            }
        known = {
            p["policy_id"] for p in policies if p.get("case_type") in (case_type, "all")
        }
        ids = [
            pid
            for rx, pid in _RULES
            if re.search(rx, description, re.IGNORECASE) and pid in known
        ]
        if requested_days > 7 and "P-01" in known:
            ids.append("P-01")
        if (student.get("prior_extensions") or 0) >= 2 and "P-04" in known:
            ids.append("P-04")
        ids = ids or sorted(known)[:1]
        return {
            "intent": case_type,
            "summary": f"{case_type} request for {course}, {requested_days} days. Policies: {', '.join(ids)}."[
                :400
            ],
            "next_step": "Caseworker to check evidence against the listed policies.",
            "policy_ids": ids,
            "confidence": 0.5,
            "model": "rule-stub",
            "mismatch": consistency.check(description, requested_days, has_evidence),
        }
    except Exception:  # noqa: BLE001
        return {
            "intent": case_type,
            "summary": "",
            "next_step": "",
            "policy_ids": [],
            "confidence": 0.0,
            "model": "rule-stub",
        }


def score_case(requested_days, has_evidence, prior_extensions, gpa_band, case_type):
    risk = (
        0.12
        + 0.11 * prior_extensions
        + 0.025 * requested_days
        - (0.12 if has_evidence else 0)
    )
    risk += 0.1 if gpa_band == "low" else 0
    risk = round(min(max(risk, 0.02), 0.98), 3)
    priority = (
        "high"
        if (requested_days >= 10 or risk > 0.55)
        else ("medium" if risk > 0.3 else "low")
    )
    reasons = [f"{requested_days} days requested"]
    reasons.append("evidence available" if has_evidence else "no evidence offered")
    reasons.append(f"{prior_extensions} prior extensions")
    return {"priority": priority, "risk_score": risk, "reasons": reasons}
