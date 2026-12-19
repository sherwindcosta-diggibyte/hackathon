"""Deterministic check: do the form fields (days, proof) agree with the description text?

Advisory only. Shared by the AI module, the rule stub and the model-failure fallback.
shortcut: "N days" phrases and a few proof words only (no "a week"/"two weeks", which
false-positive on "ill for a week"); the model flag covers other wording. Mirrored in
frontend/src/lib/consistency.ts: keep both in step.
"""

import re

_WORDS = {w: i for i, w in enumerate(
    ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
     "ten", "eleven", "twelve", "thirteen", "fourteen"])}
_DAYS = re.compile(
    r"\b(\d{1,2}|" + "|".join(w for w in _WORDS if w != "zero")
    + r")\s+(?:(?:more|extra|additional|working)\s+)*days?\b",
    re.IGNORECASE,
)
_PROOF = re.compile(
    r"doctor['’]?s?\s+(?:note|letter|certificate)|medical\s+(?:certificate|report|note|proof)"
    r"|\b(?:certificate|proof|evidence|receipt|documentation|documents?)\b",
    re.IGNORECASE,
)
_NO_PROOF = re.compile(
    r"\b(?:no|without|lack|don['’]?t have|do not have|cannot provide|can['’]?t provide)\b[^.]{0,25}"
    r"\b(?:note|certificate|proof|evidence|receipt|documentation|documents?)\b",
    re.IGNORECASE,
)


def check(description, requested_days, has_evidence) -> str | None:
    """Return one short sentence describing a mismatch, or None. Never raises."""
    try:
        text = str(description or "")
        issues = []
        nums = {int(n) if n.isdigit() else _WORDS[n.lower()] for n in _DAYS.findall(text)}
        if nums and isinstance(requested_days, int) and requested_days not in nums:
            found = ", ".join(str(n) for n in sorted(nums))
            issues.append(f"Form says {requested_days} day(s) but the description mentions {found}.")
        if has_evidence is False and _PROOF.search(text) and not _NO_PROOF.search(text):
            issues.append("Description mentions proof but 'proof available' is not ticked.")
        return " ".join(issues)[:200] or None
    except Exception:  # noqa: BLE001
        return None
