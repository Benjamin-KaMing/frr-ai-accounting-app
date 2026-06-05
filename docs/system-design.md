# System Design

## Goal

Build an intranet web application that helps non-accounting users upload business evidence, lets LLM agents interpret and validate the evidence, and prepares accounting records and SFC FRR Form 1, Form 2, and Form 7 for MIC Finance approval.

## Main Components

1. Next.js web app for dashboard, uploads, evidence review, approvals, journal, reports, FRR forms, and admin.
2. PostgreSQL database for users, evidence, LLM runs, approvals, accounting ledger, rule versions, market prices, and FRR snapshots.
3. Agent worker that listens to `AgentJob` records and runs maker/checker workflows.
4. Ollama Cloud integration for maker and checker models.
5. Rule engine for CAP 571N versioned FRR treatment.
6. Snapshot engine to save computed FRR packs by reporting date.

## User Roles

Ordinary User:

- Upload documents and images.
- Answer agent clarification questions.
- Submit completed checklist to MIC Finance.

MIC Finance:

- Review evidence interpretation.
- Review accounting treatment.
- Approve, reject, or request clarification.
- Generate financial statements and FRR snapshots.
- Approve CAP 571N rule updates before production use.

Technology Admin:

- Manage users and roles.
- Configure model names, API keys, and system settings.
- Monitor jobs and logs.
- Trigger CAP 571N update checks.
- Maintain Docker deployment and backups.

## Agent Quality Pattern

The system uses separate validation for:

- Evidence interpretation.
- Accounting treatment.

The default workflow is:

```text
Primary worker
-> Maker model proposes structured facts and treatment
-> Checker model 1 validates facts and treatment
-> Checker model 2 validates facts and treatment
-> Primary worker compares results
-> User or MIC Finance resolves disagreement
```

Every LLM run stores model name, role, prompt version, input, output, confidence, and timestamp.

## FRR and CAP 571N

FRR logic must not be hardcoded as informal common haircuts. CAP 571N rule versions are stored in `FrrRuleVersion`, reviewed by MIC Finance, and referenced by each `FrrSnapshot`.

For listed securities, the system stores market prices by symbol, market, and date. Snapshot generation should use the price for the requested reporting date or the approved fallback policy.

## Audit Control

LLM agents can propose, validate, and explain. They cannot approve or post final accounting entries. Posting requires MIC Finance approval.
