# APP-003: AI-Assisted Case Management Workspace (Education Edition)

A student submits an extension request through a form. The app validates it, an AI summarises it and suggests a next step, a risk model scores its priority, a caseworker reviews it, an approver decides, and the case closes. Every step is written to an insert-only audit log, and a dashboard shows volume, status mix, turnaround and the bottleneck.

All data is synthetic. Login is a demo user picker, not real SSO.

## Prerequisites

| Tool | Version | Check |
|---|---|---|
| Python | 3.13 or newer | `python --version` |
| uv | recent | `uv --version` |
| Node.js + npm | 20 or newer | `node --version` |
| Databricks CLI | 1.18 or newer | `databricks --version` |

Databricks access (ask the workspace owner if any is missing):

- A CLI profile named `diggibyte-hackathon`. Use only this profile.
- `CAN_USE` on the SQL warehouse (id in `.env`).
- Read/write on catalog `sherwin_dcosta`, schema `casemgmt` (the seed script creates the tables).
- Permission to call `ai_query` on `system.ai.claude-haiku-5-5` and `system.ai.claude-sonnet-5-5` through the warehouse.

## Setup (once)

```powershell
copy .env.example .env
```

Edit `.env` and fill in:

| Variable | Meaning |
|---|---|
| `DATABRICKS_HOST` | Workspace URL |
| `DATABRICKS_CONFIG_PROFILE` | `diggibyte-hackathon` |
| `DATABRICKS_WAREHOUSE_ID` | SQL warehouse id |
| `UC_CATALOG` | `sherwin_dcosta` |
| `UC_SCHEMA` | `casemgmt` |
| `MODEL_SERVING_ENDPOINT` | Optional. Overrides the default `system.ai.claude-sonnet-5-5` |
| `MODEL_FAST_ENDPOINT` | Optional. Overrides the default `system.ai.claude-haiku-5-5` |

Never commit `.env`.

```powershell
uv sync
cd frontend; npm install; cd ..
databricks auth login --profile diggibyte-hackathon
uv run python backend/seed/seed_casemgmt_2026-12-19.py
```

The seed script creates the tables and views and loads synthetic students, policies and about 150 cases. **Running it again resets all case data.**

## Run the app

```powershell
cd frontend; npm run build; cd ..
uv run uvicorn backend.app.main:app --port 8001
```

Open http://localhost:8001. The first start can take 10-20 seconds. Check http://localhost:8001/api/health (`{"status":"ok"}`) and http://localhost:8001/api/db-check (confirms the warehouse connection).

Rebuild the frontend (`npm run build`) after any UI change; the backend serves `frontend/dist`.

### Frontend hot reload (optional)

`frontend/vite.config.ts` proxies `/api` to port **8000**, so start the backend on 8000 for this mode:

```powershell
uv run uvicorn backend.app.main:app --reload --port 8000
cd frontend; npm run dev      # http://localhost:5173
```

## Demo users

Pick one from the user picker. The role comes from the `users` table on the server.

| User id | Role | Can do |
|---|---|---|
| `u_s001` to `u_s004` | student | Submit a case, see own cases, answer an info request |
| `u_rahul`, `u_sana` | caseworker | See all cases, review, request info, send to approver, view dashboard |
| `u_mehta` | approver | See pending cases, approve or reject |
| `u_asha` | analyst | Dashboard only |

## Try the main flow

1. As `u_s001`, submit an extension request (course, 1-14 days, a description of at least 20 characters, evidence yes/no). Submitting takes about 18 seconds because of the live AI calls.
2. As `u_rahul`, open the case, read the AI suggestion and risk score, move it to **In review**, then **Pending approval**.
3. As `u_mehta`, approve or reject it. The case closes automatically.
4. As `u_asha`, open the dashboard and see the new case counted.
5. Submit "Please change my grade" as a student. The app declines politely, creates no case and logs the decline.

Workflow: `NEW -> TRIAGED -> IN_REVIEW -> PENDING_APPROVAL -> APPROVED | REJECTED -> CLOSED`, plus `IN_REVIEW <-> NEEDS_INFO` (the student replies to move it back). Wrong role returns 403, an invalid transition 409, another student's case 404.

## Checks

```powershell
uv run pytest
uv run ruff check
cd frontend; npm run lint; npm run build
```

## Deploy (Databricks Apps)

Not ready to deploy until the first two gaps under "Known gaps" are fixed.

1. `cd frontend; npm run build` (the backend serves `frontend/dist`).
2. Regenerate dependencies: `uv export --no-dev --no-hashes --no-emit-project -o requirements.txt`.
3. In `app.yaml`, the resource key `sql-warehouse` must match a resource added to the app in `databricks.yml`. The app's service principal needs `CAN_USE` on the warehouse, access to catalog `sherwin_dcosta`, schema `casemgmt`, and permission to call `ai_query` on the models.
4. `databricks apps deploy --profile diggibyte-hackathon` (or sync, then deploy), then open the app URL and check the app logs.

`app.yaml` starts uvicorn on `${DATABRICKS_APP_PORT:-8000}`. Confirm the port the platform assigns.

## Notes and limits

- AI runs through SQL `ai_query` on the warehouse. If a model call fails, the app falls back to rule-based results.
- AI budget is limited (about 40 USD in total). Do not script repeated submissions.
- The risk score is a scikit-learn logistic regression trained on the seeded cases, with a rule-based fallback.
- The AI only suggests. It can never change a case status.
- The demo header `X-Demo-User` has no `DEMO_MODE` gate yet. Do not expose this build publicly.

## Known gaps

- `requirements.txt` lacks scikit-learn, numpy and scipy. Regenerate before deploying: `uv export --no-dev --no-hashes --no-emit-project -o requirements.txt`.
- No Unity Catalog grants or `ai_query` access are set up for a Databricks Apps service principal, so the deployed app will not reach the data yet.
- Case ids use max+1 and writes in `POST /cases` are not atomic, so concurrent submits can clash.
- The prompt-injection guard is narrow.
- The API returns the AI score and GPA band to students (the UI hides them).
