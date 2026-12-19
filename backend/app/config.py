import os
import re

from dotenv import load_dotenv

load_dotenv()  # local dev only; no-op on Databricks Apps


def warehouse_id() -> str | None:
    return os.getenv("DATABRICKS_WAREHOUSE_ID") or None


def model_endpoint() -> str | None:
    return os.getenv("MODEL_SERVING_ENDPOINT") or None


def uc_catalog() -> str | None:
    return os.getenv("UC_CATALOG") or None


def uc_schema() -> str | None:
    return os.getenv("UC_SCHEMA") or None


def table(name: str) -> str:
    """Fully qualified catalog.schema.name; identifiers come from env so they are checked."""
    parts = [uc_catalog(), uc_schema(), name]
    if not all(p and re.fullmatch(r"\w+", p) for p in parts):
        raise RuntimeError("UC_CATALOG / UC_SCHEMA not set or invalid")
    return ".".join(parts)  # type: ignore[arg-type]
