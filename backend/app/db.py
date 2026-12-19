"""Thin SQL helper over the Databricks statement API. Tests replace query/execute with a fake.

Params are a dict {name: value} bound to :name markers (statement parameters, never string-formatted).
"""

import time
from datetime import datetime
from functools import lru_cache

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementParameterListItem, StatementState

from . import config

_INTS = {"INT", "LONG", "SHORT", "BYTE"}
_FLOATS = {"DOUBLE", "FLOAT", "DECIMAL"}


@lru_cache(maxsize=1)
def _client() -> WorkspaceClient:
    return WorkspaceClient()


def _param(name: str, v) -> StatementParameterListItem:
    if v is None:
        return StatementParameterListItem(name=name, value=None, type="STRING")
    if isinstance(v, bool):
        return StatementParameterListItem(
            name=name, value=str(v).lower(), type="BOOLEAN"
        )
    if isinstance(v, int):
        return StatementParameterListItem(name=name, value=str(v), type="BIGINT")
    if isinstance(v, float):
        return StatementParameterListItem(name=name, value=repr(v), type="DOUBLE")
    if isinstance(v, datetime):
        return StatementParameterListItem(
            name=name, value=v.strftime("%Y-%m-%d %H:%M:%S.%f"), type="TIMESTAMP"
        )
    return StatementParameterListItem(name=name, value=str(v), type="STRING")


def _run(sql: str, params: dict | None):
    wid = config.warehouse_id()
    if not wid:
        raise RuntimeError("DATABRICKS_WAREHOUSE_ID not set")
    c = _client().statement_execution
    r = c.execute_statement(
        statement=sql,
        warehouse_id=wid,
        parameters=[_param(k, v) for k, v in (params or {}).items()] or None,
        wait_timeout="50s",
    )
    while r.status and r.status.state in (
        StatementState.PENDING,
        StatementState.RUNNING,
    ):
        time.sleep(1)  # cold warehouse start can exceed the 50s wait
        r = c.get_statement(r.statement_id)
    if not r.status or r.status.state != StatementState.SUCCEEDED:
        msg = (
            r.status.error.message
            if r.status and r.status.error
            else "statement failed"
        )
        raise RuntimeError(msg)
    return r


def _cast(v, type_name: str):
    if v is None:
        return None
    if type_name in _INTS:
        return int(v)
    if type_name in _FLOATS:
        return float(v)
    if type_name == "BOOLEAN":
        return v in (True, "true", "True")
    return v


def query(sql: str, params: dict | None = None) -> list[dict]:
    r = _run(sql, params)
    cols = [
        (c.name, c.type_name.value if c.type_name else "STRING")
        for c in r.manifest.schema.columns
    ]
    rows = r.result.data_array if r.result and r.result.data_array else []
    return [
        {n: _cast(v, t) for (n, t), v in zip(cols, row, strict=True)} for row in rows
    ]


def execute(sql: str, params: dict | None = None) -> None:
    _run(sql, params)
