import logging
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse

from . import config
from .routes import router

log = logging.getLogger("app")


def _warm_up():
    # Train the risk model and wake the warehouse once, so the first user request is not slow.
    try:
        from .ai import score_case

        score_case(5, True, 0, "mid", "extension")
    except Exception:
        log.exception("warm-up failed")


@asynccontextmanager
async def lifespan(_app):
    threading.Thread(target=_warm_up, daemon=True).start()
    yield


app = FastAPI(title="Hackathon App", lifespan=lifespan)
app.include_router(router)

DIST = (Path(__file__).resolve().parents[2] / "frontend" / "dist").resolve()


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/db-check")
def db_check():
    wid = config.warehouse_id()
    if not wid:
        return JSONResponse(
            {"status": "error", "detail": "warehouse not configured"}, 503
        )
    try:
        r = WorkspaceClient().statement_execution.execute_statement(
            statement="SELECT 1", warehouse_id=wid, wait_timeout="30s"
        )
        if r.status and r.status.state == StatementState.SUCCEEDED:
            return {"status": "ok"}
    except Exception:
        log.exception("db-check failed")  # details go to logs only
    return JSONResponse({"status": "error", "detail": "database unavailable"}, 503)


if (DIST / "index.html").is_file():

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse({"detail": "Not Found"}, 404)
        try:
            f = (DIST / path).resolve()
            if f.is_file() and f.is_relative_to(DIST):
                return FileResponse(f)
        except ValueError:  # e.g. null byte in path
            return JSONResponse({"detail": "Not Found"}, 404)
        return FileResponse(DIST / "index.html")
