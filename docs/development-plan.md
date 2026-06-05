# Development Plan

## Phase 1: Runnable Skeleton

- Create Next.js app shell.
- Add Docker Compose with PostgreSQL, web, and worker services.
- Add Prisma schema for users, evidence, jobs, LLM runs, approvals, journal entries, FRR rule versions, market prices, and snapshots.
- Add first dashboard workbench UI.
- Add upload API that creates an evidence item and agent job.
- Add worker that listens for pending jobs.

## Phase 2: Evidence Upload Workflow

- Build real upload form in the UI.
- Add document preview.
- Extract text from PDF and DOCX.
- Add OCR for images.
- Save extracted text separately from the original file.
- Show maker/checker results in the right AI panel.

## Phase 3: Maker/Checker Agents

- Improve prompts for evidence interpretation.
- Add structured JSON schema validation.
- Add checker comparison and disagreement detection.
- Add clarification chat records.
- Add checklist confirmation before MIC review.

## Phase 4: Accounting Ledger

- Build chart of accounts management.
- Convert approved evidence into draft journal entries.
- Add MIC approval buttons.
- Post balanced journal entries.
- Generate trial balance, income statement, balance sheet, and cash flow statement by date.

## Phase 5: FRR Forms

- Map ledger accounts to FRR categories.
- Implement Form 1 first.
- Add Form 2 and Form 7.
- Save snapshots by reporting date.
- Export FRR output to XLSX-compatible format.

## Phase 6: Regulatory and Market Data

- Add scheduled CAP 571N update checks.
- Store rule changes as draft rule versions.
- Require MIC Finance approval for active rule versions.
- Add market price lookup for listed securities.
- Recompute affected FRR snapshots when price or rule data changes.

## Phase 7: Production Hardening

- Add proper authentication.
- Add backups and restore test.
- Add audit log views.
- Add job retry policy.
- Add intranet deployment guide for Lubuntu 24.04.
- Add security review for uploaded files and API keys.
