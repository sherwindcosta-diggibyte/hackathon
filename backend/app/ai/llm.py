"""One place that talks to the models and the warehouse (so tests can mock it).

Call style: SQL `ai_query('<model>', :prompt, modelParameters => ...)` on the SQL warehouse using managed auth.
The direct AI Gateway HTTP path (/ai-gateway/mlflow/v1/chat/completions) returned a login redirect on this
workspace host, so it is not used. The prompt is a bound parameter, never string-formatted into SQL.
"""
import logging
import os
import re
from functools import lru_cache

from dotenv import load_dotenv

load_dotenv()  # local dev only; no-op on Databricks Apps
log = logging.getLogger("app.ai")

TIMEOUT_S = 20
MAX_TOKENS = 400
_NAME_OK = re.compile(r"^[\w.\-]+$")


def fast_model() -> str:
    return os.getenv("MODEL_FAST_ENDPOINT") or "system.ai.claude-haiku-5-5"


def smart_model() -> str:
    return os.getenv("MODEL_SERVING_ENDPOINT") or "system.ai.claude-sonnet-5-5"


@lru_cache(maxsize=1)
def _client():
    from databricks.sdk import WorkspaceClient

    return WorkspaceClient()


def run_sql(statement: str, parameters: list[tuple[str, str]] | None = None) -> list[list]:
    """Run one statement on the warehouse and return rows. Raises on failure or timeout."""
    from databricks.sdk.service.sql import (
        ExecuteStatementRequestOnWaitTimeout,
        StatementParameterListItem,
        StatementState,
    )

    r = _client().statement_execution.execute_statement(
        statement=statement,
        warehouse_id=os.environ["DATABRICKS_WAREHOUSE_ID"],
        parameters=[StatementParameterListItem(name=n, value=v) for n, v in (parameters or [])] or None,
        wait_timeout=f"{TIMEOUT_S}s",
        on_wait_timeout=ExecuteStatementRequestOnWaitTimeout.CANCEL,
    )
    if r.status.state != StatementState.SUCCEEDED:
        raise RuntimeError(f"sql {r.status.state}: {r.status.error.message if r.status.error else ''}")
    return (r.result.data_array if r.result else None) or []


def call_llm(model: str, prompt: str, max_tokens: int = MAX_TOKENS) -> str:
    """Single model call via ai_query. Raises on any failure; callers fall back to rules."""
    if not _NAME_OK.match(model):
        raise ValueError("bad model name")
    max_tokens = min(int(max_tokens), MAX_TOKENS)
    rows = run_sql(
        f"SELECT ai_query('{model}', :prompt, modelParameters => named_struct('max_tokens', {max_tokens}))",
        [("prompt", prompt)],
    )
    return str(rows[0][0])
