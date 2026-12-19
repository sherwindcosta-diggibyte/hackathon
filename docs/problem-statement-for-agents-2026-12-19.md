# APP-003: AI-Assisted Case Management Workspace (Education Edition)

Read this first. It is the plain-language brief for any AI agent working in this repo.
Exact API shapes, tables and the transition table live in `docs/app-003-contract-2026-12-19.md`.

## 1. One-line summary

A student fills a web form describing a problem. The app validates it, an AI summarises it and suggests a next step, a caseworker reviews it, an approver approves or rejects it, and the case closes. Every step is audit-logged.

## 2. Example

Student S001 writes: "I was ill for a week and missed the assignment deadline. I need 5 more days. I have a doctor's note."

1. The form checks required fields and sane values (days 1-30, description length).
2. The AI screens the intent (is this a real extension request?), writes a 2-3 line summary, suggests a next step, cites matching policy ids, and a risk model gives a priority score with reasons.
3. Case status is TRIAGED. A caseworker opens it, reads the AI suggestion, may ask the student for more info, then sends it to the approver.
4. The approver approves or rejects with a note. The case is closed.
5. The dashboard shows volume, status mix, time spent per status and the bottleneck.

A request like "change my grade" is out of scope. The app declines politely, says why, and points to the right office. No case is created and no model summary is made.

## 3. Roles

| Role | Can do |
|---|---|
| student | Submit a case; see only their own cases and status |
| caseworker | See all cases, review, request info, send to approver |
| approver | Approve or reject cases pending approval |
| analyst (optional) | View the dashboard only |

The AI is **not a role**. It only suggests. It can never change a case status.

## 4. Workflow (one transition table in `backend/app/workflow.py`)

`NEW -> TRIAGED -> IN_REVIEW -> PENDING_APPROVAL -> APPROVED | REJECTED -> CLOSED`
Also `IN_REVIEW <-> NEEDS_INFO`.

- Wrong role: HTTP 403.
- Invalid transition: HTTP 409.
- Student asking for another student's case: 404.
- Human approval gate: only an approver can approve or reject.

## 5. What the brief requires

1. Intake form with validation.
2. AI summary and suggested next step (suggestion only).
3. Data science: a priority/risk score with an explanation.
4. Case workflow with role-aware access.
5. Audit log of every action (insert-only).
6. BI dashboard: volume, status mix, turnaround, bottlenecks.
7. Graceful response to unsupported requests.
8. Synthetic data only.
9. README so someone else can reproduce it.
10. Submission: codebase with README, demo video, short deck.

## 6. Decisions already made (do not re-open)

- Student entry is a **form**, not a chatbot.
- A **demo user picker**, not real SSO. Header `X-Demo-User: <user_id>` is checked against the `users` table; the role always comes from the table, never from the client.
- One case type for now: `extension`. `fee_waiver` only if time allows.
- Data lives in catalog `sherwin_dcosta`, schema `casemgmt`. Always use full names (`sherwin_dcosta.casemgmt.<table>`), because the warehouse default catalog is different.
- Single FastAPI service serving the built `frontend/dist`. No microservices.
- Demo users: `u_s001..u_s004` (students), `u_rahul`, `u_sana` (caseworkers), `u_mehta` (approver), `u_asha` (analyst).

## 7. Stack and how things run

- Frontend: React + TypeScript + Vite + Tailwind. Backend: Python + FastAPI. Data: Databricks Unity Catalog + Delta, SQL warehouse `3a4cb98d75b7c093`.
- AI works through SQL `ai_query('system.ai.claude-haiku-5-5' | 'system.ai.claude-sonnet-5-5', ...)` on the warehouse. The serving-endpoint / OpenAI-client route does **not** work from this machine. `temperature` is rejected.
- Risk score: scikit-learn logistic regression trained on seeded cases, with a rule-based fallback.
- Run the integrated app on **http://localhost:8001** (UI + API). Port 8000 and the Vite dev server on 5173 belong to the old skeleton and are not part of this app.
- Seed data: `uv run python backend/seed/seed_casemgmt_2026-12-19.py`.
- Tests and lint: `uv run pytest`, `uv run ruff check`, and in `frontend/`: `npm run lint`, `npm run build`.

## 8. Rules for any agent

- Synthetic data only. No secrets in code. Auth via Databricks managed auth and env vars.
- Keep the app working end to end at all times. Test each integration before adding features.
- AI budget is limited (about $40 total). Do not loop live model calls.
- `screen_and_summarise(...)` and `score_case(...)` must never raise; they fall back to rules.
- Use the profile `diggibyte-hackathon` only. Other Databricks profiles are invalid; do not touch them.
- Do not stop processes you did not start.
- Follow the project's file naming: `descriptive-name-YYYY-MM-DD` for new non-code files.
- State assumptions and unimplemented parts clearly.

## 9. Known open items (as of 2026-12-19)

- `requirements.txt` lacks scikit-learn, numpy, scipy (blocks a correct deploy).
- No UC grants or `ai_query` access set up for a Databricks Apps service principal.
- The demo header has no `DEMO_MODE` gate; the API returns AI score and GPA band to students (the UI hides them).
- Case id uses max+1 (race); writes in `POST /cases` are not atomic; no compare-and-set on transitions.
- Prompt-injection guard is narrow.
- README is stale.
- Submit takes about 18 s; the student form needs a clear "Reviewing your request..." message.

## 10. Done means

A student can submit, the AI suggests, a caseworker reviews, an approver decides, the case closes with a full audit trail, and the dashboard reflects it, all on synthetic data and reproducible from the README.
