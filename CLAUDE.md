# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## State of the repo

Greenfield: no application code yet. The problem statement is delivered when the 3-hour Databricks hackathon starts. Before building, analyse the problem, propose the simplest architecture, data needs, main user journey and an implementation plan, and get approval. Update this file with real commands and structure once the app exists.

## Stack (fixed by the brief)

- Frontend: React + TypeScript + Vite, Tailwind CSS
- Backend: Python + FastAPI, a single service (no microservices), serving the built frontend as static files
- Data: Databricks, Unity Catalog + Delta Lake; generate realistic synthetic data if none is provided
- AI: Databricks Model Serving; Python tool calling (Agent Framework only when justified); AI Search for documents if needed; MLflow where practical
- Deploy: Databricks Apps (`app.yaml` + `requirements.txt`)

## Rules specific to this project

- Prioritise a working end-to-end app, kept working at all times; test each critical integration and fix errors before adding features.
- Auth via Databricks managed auth and environment variables only; model endpoint names, warehouse IDs, catalog/schema come from env vars.
- Add dependencies only with clear value.
- Pre-deploy sequence: tests + lint, check credentials/permissions, verify Databricks config, build frontend, validate `app.yaml`/dependencies, deploy, then verify the URL and app logs.
- Always state architectural decisions, assumptions and unimplemented functionality.

## Subagents (`.claude/agents/`)

`frontend-developer`, `databricks-backend-engineer`, `ai-engineer`, `qa-security-reviewer` (read-only; run before deploy).
