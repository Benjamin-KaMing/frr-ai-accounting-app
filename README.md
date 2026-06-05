# FRR AI Accounting App

Internal Next.js prototype for evidence upload, AI maker/checker review, MIC Finance approval, accounting entries, and SFC Financial Resources Return snapshots.

## Stack

- Next.js App Router
- PostgreSQL
- Prisma
- Docker Compose
- Ollama Cloud API
- Background agent worker using a PostgreSQL job table

## First Run

Docker path:

```bash
cd "/Users/kaming/Documents/Codex/lightcone project/frr-ai-accounting-app"
cp .env.example .env
docker compose up --build
```

Local PostgreSQL path used during development:

```bash
cd "/Users/kaming/Documents/Codex/lightcone project/frr-ai-accounting-app"
initdb -D .local-postgres-data
postgres -D .local-postgres-data -p 55432
psql -h 127.0.0.1 -p 55432 -d postgres -c "CREATE ROLE frr_app LOGIN PASSWORD 'frr_app_password';"
psql -h 127.0.0.1 -p 55432 -d postgres -c "ALTER ROLE frr_app CREATEDB;"
psql -h 127.0.0.1 -p 55432 -d postgres -c "CREATE DATABASE frr_ai_accounting OWNER frr_app;"
```

Then run the web app:

```bash
cd "/Users/kaming/Documents/Codex/lightcone project/frr-ai-accounting-app"
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
npm run dev
```

In another terminal:

```bash
npm run worker
```

Then open:

```text
http://localhost:3000
```

## Role Summary

- Ordinary User uploads evidence and answers clarification questions.
- MIC Finance reviews AI output, approves accounting treatment, and generates reports.
- Technology Admin manages users, models, system settings, rule updates, and infrastructure.

## Agent Workflow

```text
file uploaded
-> evidence.extract job
-> maker model interprets evidence
-> checker models validate evidence and accounting treatment
-> system asks clarification questions
-> MIC Finance approval
-> journal entry posting
-> financial statements and FRR snapshots
```

The worker deliberately does not post journal entries by itself. Human approval remains the control point.

## Default Model Setup

The local prototype uses `kimi-k2.5` as the maker model because it can handle multimodal evidence review. The checker defaults are `qwen3-vl:235b` and `qwen3.5:397b`.
