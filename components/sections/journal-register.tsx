"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ActionResult, AppUser } from "@/components/workbench-client";

type JournalLine = {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  debit: number;
  credit: number;
  description: string;
};

type JournalEntryRow = {
  id: string;
  ticketId?: string | null;
  evidenceItemId?: string | null;
  date: string;
  narration: string;
  status: string;
  postedAt?: string | null;
  ticketTitle?: string | null;
  evidenceFileName?: string | null;
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
};

type JournalCandidate = {
  id: string;
  date: string;
  title: string;
  category: string;
  amount: number;
  currency: string;
  source: string;
};

export function JournalRegister({
  currentUser,
  onActionResult,
  onGlobalRefresh,
  onOpenTransaction,
  refreshKey = 0
}: {
  currentUser: AppUser;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  onOpenTransaction: (transactionId: string) => void;
  refreshKey?: number;
}) {
  const [entries, setEntries] = useState<JournalEntryRow[]>([]);
  const [candidates, setCandidates] = useState<JournalCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState("All");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [actionState, setActionState] = useState<"idle" | "working" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");

  const loadJournal = useCallback(async () => {
    try {
      const response = await fetch("/api/journal", { cache: "no-store" });
      if (!response.ok) throw new Error(`Journal API returned ${response.status}`);

      const data = await response.json();
      const nextEntries = (data.entries ?? []) as JournalEntryRow[];
      setEntries(nextEntries);
      setCandidates((data.candidates ?? []) as JournalCandidate[]);
      setSelectedId((current) => (current && nextEntries.some((entry) => entry.id === current) ? current : nextEntries[0]?.id ?? null));
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    loadJournal();
  }, [loadJournal, refreshKey]);

  const filteredEntries = useMemo(
    () => entries.filter((entry) => status === "All" || entry.status === status),
    [entries, status]
  );
  const selectedEntry = filteredEntries.find((entry) => entry.id === selectedId) ?? filteredEntries[0] ?? null;
  const statuses = ["All", ...Array.from(new Set(entries.map((entry) => entry.status)))];
  const totalDraft = entries.filter((entry) => entry.status === "DRAFT").reduce((sum, entry) => sum + entry.totalDebit, 0);
  const totalPosted = entries.filter((entry) => entry.status === "POSTED").reduce((sum, entry) => sum + entry.totalDebit, 0);

  async function generateDrafts() {
    setActionState("working");
    setMessage("");

    try {
      const response = await fetch("/api/journal", {
        method: "POST"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Journal generation returned ${response.status}`);

      setMessage(data.message ?? `Created ${data.createdCount ?? 0} draft journal entr${data.createdCount === 1 ? "y" : "ies"}.`);
      setActionState("saved");
      await loadJournal();
      await onGlobalRefresh({
        message: data.message ?? `Created ${data.createdCount ?? 0} draft journal entries.`,
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not generate journal entries.";
      setMessage(message);
      onActionResult({ message, state: "error" });
      setActionState("error");
    }
  }

  async function decideJournal(entryId: string, action: "post" | "void") {
    setActionState("working");
    setMessage("");

    try {
      const response = await fetch(`/api/journal/${entryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Journal action returned ${response.status}`);

      const message = data.message ?? (action === "post" ? "Journal entry posted." : "Draft journal entry voided.");
      setMessage(message);
      setActionState("saved");
      await loadJournal();
      const transactionId = action === "post" ? `journal:${entryId}` : undefined;
      await onGlobalRefresh({
        message,
        state: "success",
        affected: data.affected,
        nextActions:
          action === "post"
            ? [
                { label: "Open transaction", target: "transaction", id: transactionId },
                { label: "Open financial statements", target: "financialStatements" }
              ]
            : data.nextActions
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update journal entry.";
      setMessage(message);
      onActionResult({ message, state: "error" });
      setActionState("error");
    }
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">Accounting ledger</p>
          <h2>Journal entries</h2>
        </div>
        <span className="statusPill">
          Posted <strong>HKD {totalPosted.toLocaleString()}</strong>
        </span>
      </div>
      <div className="cardBody journalLayout">
        <div className="journalControlPanel">
          <div>
            <p className="eyebrow">Approved transactions waiting for journal</p>
            <h3>{candidates.length} candidate{candidates.length === 1 ? "" : "s"}</h3>
            <p className="muted">
              Generate draft entries after MIC approval. Drafts can be reviewed here before they affect the future financial statements.
            </p>
          </div>
          <div className="queueActions">
            <button className="primaryButton" disabled={currentUser.role !== "MIC_FINANCE" || actionState === "working"} onClick={generateDrafts} type="button">
              Generate drafts
            </button>
            <select aria-label="Filter journal status" onChange={(event) => setStatus(event.target.value)} value={status}>
              {statuses.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
          {currentUser.role !== "MIC_FINANCE" ? (
            <div className="notice idle">Logged in as {currentUser.name}. Only MIC Finance can generate, post, or void journal entries.</div>
          ) : null}
          {message ? <div className={`notice ${actionState === "error" ? "error" : "success"}`}>{message}</div> : null}
          <div className="journalCandidateList">
            {candidates.slice(0, 5).map((candidate) => (
              <div className="queueItem" key={candidate.id}>
                <strong>{candidate.title}</strong>
                <span className="muted">
                  {candidate.date} / {candidate.category} / {candidate.currency} {candidate.amount.toLocaleString()}
                </span>
              </div>
            ))}
            {candidates.length === 0 ? <div className="notice success">No approved transactions are waiting for journal generation.</div> : null}
          </div>
        </div>

        <div className="journalSummaryStrip">
          <span>
            Draft <strong>HKD {totalDraft.toLocaleString()}</strong>
          </span>
          <span>
            Entries <strong>{entries.length}</strong>
          </span>
          <span>
            Balance check <strong>{entries.every((entry) => Math.abs(entry.totalDebit - entry.totalCredit) < 0.005) ? "OK" : "Review"}</strong>
          </span>
        </div>

        {loadState === "loading" ? <div className="notice loading">Loading journal entries from database</div> : null}
        {loadState === "error" ? <div className="notice error">Could not load journal entries from database</div> : null}

        <div className="journalTable" role="table" aria-label="Journal entries">
          <div className="journalHeader" role="row">
            <span>Date</span>
            <span>Narration</span>
            <span>Status</span>
            <span>Debit</span>
            <span>Credit</span>
          </div>
          {filteredEntries.map((entry) => (
            <button
              className={entry.id === selectedEntry?.id ? "journalRow activeTicketRow" : "journalRow"}
              key={entry.id}
              onClick={() => setSelectedId(entry.id)}
              type="button"
            >
              <span>{entry.date}</span>
              <strong>{entry.narration}</strong>
              <span>{entry.status}</span>
              <strong>HKD {entry.totalDebit.toLocaleString()}</strong>
              <strong>HKD {entry.totalCredit.toLocaleString()}</strong>
            </button>
          ))}
        </div>

        <JournalDetail currentUser={currentUser} entry={selectedEntry} onDecision={decideJournal} onOpenTransaction={onOpenTransaction} />
      </div>
    </section>
  );
}

function JournalDetail({
  currentUser,
  entry,
  onDecision,
  onOpenTransaction
}: {
  currentUser: AppUser;
  entry: JournalEntryRow | null;
  onDecision: (entryId: string, action: "post" | "void") => void;
  onOpenTransaction: (transactionId: string) => void;
}) {
  if (!entry) {
    return (
      <section className="transactionDetailPanel">
        <p className="eyebrow">Journal detail</p>
        <h3>No journal entry selected</h3>
      </section>
    );
  }

  const isBalanced = Math.abs(entry.totalDebit - entry.totalCredit) < 0.005;

  return (
    <section className="transactionDetailPanel">
      <div className="cardHeader flushHeader">
        <div>
          <p className="eyebrow">Journal detail</p>
          <h3>{entry.narration}</h3>
        </div>
        <span className="statusPill">{entry.status}</span>
      </div>
      <div className="dataList">
        <div className="dataRow">
          <span>Date</span>
          <strong>{entry.date}</strong>
        </div>
        <div className="dataRow">
          <span>Balance</span>
          <strong className={isBalanced ? "ok" : "risk"}>{isBalanced ? "Balanced" : "Not balanced"}</strong>
        </div>
        <div className="dataRow">
          <span>Source ticket</span>
          <strong>{entry.ticketTitle ?? entry.ticketId ?? "No ticket"}</strong>
        </div>
        <div className="dataRow">
          <span>Evidence</span>
          <strong>{entry.evidenceFileName ?? "No evidence file"}</strong>
        </div>
      </div>
      <div className="journalLinesTable" role="table" aria-label="Journal lines">
        <div className="journalLineHeader" role="row">
          <span>Account</span>
          <span>Description</span>
          <span>Debit</span>
          <span>Credit</span>
        </div>
        {entry.lines.map((line) => (
          <div className="journalLineRow" key={line.id} role="row">
            <strong>
              {line.accountCode} {line.accountName}
            </strong>
            <span>{line.description}</span>
            <span>{line.debit ? `HKD ${line.debit.toLocaleString()}` : "-"}</span>
            <span>{line.credit ? `HKD ${line.credit.toLocaleString()}` : "-"}</span>
          </div>
        ))}
      </div>
      <div className="queueActions transactionDetailActions">
        <button
          className="primaryButton"
          disabled={currentUser.role !== "MIC_FINANCE" || entry.status !== "DRAFT" || !isBalanced}
          onClick={() => onDecision(entry.id, "post")}
          type="button"
        >
          Post journal
        </button>
        {entry.status === "POSTED" ? (
          <button className="secondaryButton" onClick={() => onOpenTransaction(`journal:${entry.id}`)} type="button">
            Open transaction
          </button>
        ) : null}
        <button
          className="secondaryButton"
          disabled={currentUser.role !== "MIC_FINANCE" || entry.status !== "DRAFT"}
          onClick={() => onDecision(entry.id, "void")}
          type="button"
        >
          Void draft
        </button>
      </div>
    </section>
  );
}
