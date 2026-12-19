"""The one transition table. Deterministic code owns state; the AI never changes it."""

from fastapi import HTTPException

# (from, to) -> roles allowed. "system" transitions are never requestable by a client.
TRANSITIONS: dict[tuple[str, str], set[str]] = {
    ("NEW", "TRIAGED"): {"system"},
    ("TRIAGED", "IN_REVIEW"): {"caseworker"},
    ("IN_REVIEW", "NEEDS_INFO"): {"caseworker"},
    ("NEEDS_INFO", "IN_REVIEW"): {"student"},
    ("IN_REVIEW", "PENDING_APPROVAL"): {"caseworker"},
    ("PENDING_APPROVAL", "APPROVED"): {"approver"},
    ("PENDING_APPROVAL", "REJECTED"): {"approver"},
    ("APPROVED", "CLOSED"): {"system"},
    ("REJECTED", "CLOSED"): {"system"},
}
STATUSES = {s for pair in TRANSITIONS for s in pair}


def allowed_targets(role: str, status: str) -> list[str]:
    return [
        to
        for (frm, to), roles in TRANSITIONS.items()
        if frm == status and role in roles
    ]


def check(role: str, status: str, to: str) -> None:
    """Raise 403 for a wrong role, 409 for an invalid transition."""
    if not any(role in r for (_, t), r in TRANSITIONS.items() if t == to):
        raise HTTPException(403, "Your role cannot make this change")
    roles = TRANSITIONS.get((status, to))
    if roles is None:
        raise HTTPException(409, f"Cannot move from {status} to {to}")
    if role not in roles:
        raise HTTPException(403, "Your role cannot make this change")
