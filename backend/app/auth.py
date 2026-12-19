"""Demo auth: X-Demo-User is looked up in the users table; role always comes from the table."""

from typing import Annotated

from fastapi import Depends, Header, HTTPException

from . import config, db

_cache: dict[str, dict] = {}


def clear_cache() -> None:
    _cache.clear()


def _load() -> None:
    rows = db.query(
        f"SELECT user_id, name, role, student_id FROM {config.table('users')}"
    )
    _cache.clear()
    _cache.update({r["user_id"]: r for r in rows})


def all_users() -> list[dict]:
    if not _cache:
        _load()
    return list(_cache.values())


def current_user(x_demo_user: Annotated[str | None, Header()] = None) -> dict:
    if not x_demo_user:
        raise HTTPException(401, "Missing X-Demo-User header")
    if x_demo_user not in _cache:
        _load()  # table is tiny; reload once on a miss
    user = _cache.get(x_demo_user)
    if not user:
        raise HTTPException(401, "Unknown user")
    return user


def require_role(*roles: str):
    """The single role check used by every route."""

    def dep(user: Annotated[dict, Depends(current_user)]) -> dict:
        if user["role"] not in roles:
            raise HTTPException(403, "Your role cannot do this")
        return user

    return dep
