"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AccountingOptions, ActionResult, AppUser } from "@/components/workbench-client";

type TransactionRow = {
  id: string;
  fileName: string;
  date: string;
  counterparty: string;
  description: string;
  category: string;
  amount: number;
  currency: string;
  status: string;
  approvalStatus?: string | null;
  journalStatus?: string | null;
  jobStatus?: string | null;
  createdAt: string;
  documentType: string;
  source: string;
  canEdit?: boolean;
};

type ManagerDraft = {
  id?: string;
  type: string;
  title: string;
  date: string;
  counterparty: string;
  description: string;
  category: string;
  amount: string;
  currency: string;
};

type TransactionsRegisterProps = {
  accountingOptions: AccountingOptions;
  currentUser: AppUser;
  currentFileName: string;
  currentStatus?: string;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  refreshKey?: number;
  selectedTransactionId?: string | null;
};

export function TransactionsRegister({ accountingOptions, currentFileName, currentStatus, currentUser, onActionResult, onGlobalRefresh, refreshKey = 0, selectedTransactionId }: TransactionsRegisterProps) {
  const [category, setCategory] = useState("All");
  const [status, setStatus] = useState("All");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<"createdAt" | "date" | "amount" | "counterparty">("createdAt");
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [managerDraft, setManagerDraft] = useState<ManagerDraft>(createEmptyManagerDraft());
  const [managerState, setManagerState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const loadTransactions = useCallback(async () => {
    try {
      const response = await fetch("/api/transactions", { cache: "no-store" });
      if (!response.ok) throw new Error(`Transactions API returned ${response.status}`);

      const data = await response.json();
      const nextRows = (data.transactions ?? []) as TransactionRow[];
      setRows(nextRows);
      setSelectedId((current) => (current && nextRows.some((row) => row.id === current) ? current : nextRows[0]?.id ?? null));
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions, refreshKey]);

  useEffect(() => {
    if (!selectedTransactionId) return;
    setSelectedId(selectedTransactionId);
  }, [selectedTransactionId]);

  const allRows = useMemo(() => rows, [rows]);

  const categories = ["All", ...Array.from(new Set(allRows.map((row) => row.category)))];
  const statuses = ["All", ...Array.from(new Set(allRows.map((row) => row.status)))];

  const filteredRows = allRows
    .filter((row) => category === "All" || row.category === category)
    .filter((row) => status === "All" || row.status === status)
    .filter((row) => {
      const value = `${row.counterparty} ${row.description} ${row.source} ${row.documentType}`.toLowerCase();
      return value.includes(query.toLowerCase());
    })
    .sort((a, b) => {
      if (sortKey === "amount") return b.amount - a.amount;
      return String(b[sortKey]).localeCompare(String(a[sortKey]));
    });

  const total = filteredRows.reduce((sum, row) => sum + row.amount, 0);
  const selectedTransaction = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0] ?? null;

  function updateManagerDraft(field: keyof ManagerDraft, value: string) {
    setManagerDraft((current) => ({ ...current, [field]: value }));
  }

  function editManagerRow(row: TransactionRow) {
    setManagerDraft({
      id: row.id,
      type: normalizeSourceType(row.source),
      title: row.description || row.counterparty || "Manager direct transaction",
      date: row.date,
      counterparty: row.counterparty,
      description: row.description,
      category: row.category,
      amount: String(row.amount),
      currency: row.currency
    });
    setManagerState("idle");
  }

  async function saveManagerTransaction() {
    setManagerState("saving");
    const method = managerDraft.id ? "PUT" : "POST";
    const url = managerDraft.id ? `/api/manager-transactions/${managerDraft.id}` : "/api/manager-transactions";

    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(managerDraft)
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Manager transaction returned ${response.status}`);

      setManagerDraft(createEmptyManagerDraft());
      setManagerState("saved");
      await loadTransactions();
      await onGlobalRefresh({
        message: data.message ?? "Manager direct transaction saved.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch (error) {
      onActionResult({ message: error instanceof Error ? error.message : "Could not save manager direct transaction.", state: "error" });
      setManagerState("error");
    }
  }

  async function deleteManagerTransaction(id: string) {
    setManagerState("saving");

    try {
      const response = await fetch(`/api/manager-transactions/${id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Manager transaction delete returned ${response.status}`);

      if (managerDraft.id === id) setManagerDraft(createEmptyManagerDraft());
      setManagerState("saved");
      await loadTransactions();
      await onGlobalRefresh({
        message: data.message ?? "Manager direct transaction deleted.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch (error) {
      onActionResult({ message: error instanceof Error ? error.message : "Could not delete manager direct transaction.", state: "error" });
      setManagerState("error");
    }
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">Accounting source data</p>
          <h2>Transactions</h2>
        </div>
        <span className="statusPill">
          Total <strong>HKD {total.toLocaleString()}</strong>
        </span>
      </div>
      <div className="cardBody">
        <div className="managerCrudPanel">
          <div>
            <p className="eyebrow">MIC Finance direct entry</p>
            <h3>{managerDraft.id ? "Edit approved transaction" : "Create approved transaction"}</h3>
            <p className="muted">
              Only MIC Finance can use this. It skips upload, AI maker/checker review, ordinary user clarification, and the normal approval queue.
            </p>
          </div>
          {currentUser.role !== "MIC_FINANCE" ? (
            <div className="notice idle">Logged in as {currentUser.name}. Switch to MIC Finance to create, edit, or delete manager direct entries.</div>
          ) : null}
          <div className="ticketForm managerCrudForm" aria-disabled={currentUser.role !== "MIC_FINANCE"}>
            <label>
              Type
              <select disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.type} onChange={(event) => updateManagerDraft("type", event.target.value)}>
                <option value="EXPENSE_CLAIM">Expense claim</option>
                <option value="SUPPLIER_INVOICE">Supplier invoice</option>
                <option value="BANK_TRANSACTION">Bank transaction</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label>
              Date
              <input disabled={currentUser.role !== "MIC_FINANCE"} type="date" value={managerDraft.date} onChange={(event) => updateManagerDraft("date", event.target.value)} />
            </label>
            <label>
              Amount
              <input disabled={currentUser.role !== "MIC_FINANCE"} inputMode="decimal" value={managerDraft.amount} onChange={(event) => updateManagerDraft("amount", event.target.value)} placeholder="0.00" />
            </label>
            <label>
              Currency
              <select disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.currency} onChange={(event) => updateManagerDraft("currency", event.target.value)}>
                <option>HKD</option>
                <option>USD</option>
                <option>CNY</option>
                <option>EUR</option>
                <option>GBP</option>
              </select>
            </label>
            <label>
              Title
              <input disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.title} onChange={(event) => updateManagerDraft("title", event.target.value)} placeholder="e.g. Bank charge adjustment" />
            </label>
            <label>
              Counterparty
              <input disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.counterparty} onChange={(event) => updateManagerDraft("counterparty", event.target.value)} placeholder="Vendor, bank, staff, or client" />
            </label>
            <label>
              Category
              <select disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.category} onChange={(event) => updateManagerDraft("category", event.target.value)}>
                <option value="">Select category</option>
                {accountingOptions.categories.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="wideField">
              Description
              <input disabled={currentUser.role !== "MIC_FINANCE"} value={managerDraft.description} onChange={(event) => updateManagerDraft("description", event.target.value)} placeholder="Reason this manager entry is needed" />
            </label>
          </div>
          <div className="queueActions">
            <button className="primaryButton" disabled={currentUser.role !== "MIC_FINANCE" || managerState === "saving"} onClick={saveManagerTransaction} type="button">
              {managerDraft.id ? "Save edit" : "Create approved record"}
            </button>
            {managerDraft.id ? (
              <button className="secondaryButton" disabled={currentUser.role !== "MIC_FINANCE"} onClick={() => setManagerDraft(createEmptyManagerDraft())} type="button">
                Cancel edit
              </button>
            ) : null}
          </div>
          {managerState === "saved" ? <div className="notice success">Manager direct transaction saved.</div> : null}
          {managerState === "error" ? <div className="notice error">Could not save manager direct transaction.</div> : null}
        </div>

        <div className="filterBar">
          <input
            aria-label="Search transactions"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search counterparty or description"
            value={query}
          />
          <select aria-label="Filter category" onChange={(event) => setCategory(event.target.value)} value={category}>
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <select aria-label="Filter status" onChange={(event) => setStatus(event.target.value)} value={status}>
            {statuses.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <select aria-label="Sort transactions" onChange={(event) => setSortKey(event.target.value as typeof sortKey)} value={sortKey}>
            <option value="createdAt">Recently added</option>
            <option value="date">Newest date</option>
            <option value="amount">Highest amount</option>
            <option value="counterparty">Counterparty</option>
          </select>
        </div>

        {loadState === "loading" ? <div className="notice loading">Loading transactions from database</div> : null}
        {loadState === "error" ? <div className="notice error">Could not load transactions from database</div> : null}

        <div className="spendingTable" role="table" aria-label="Transactions">
          <div className="spendingHeader" role="row">
            <span>Date</span>
            <span>Counterparty</span>
            <span>Description</span>
            <span>Category</span>
            <span>Status</span>
            <span>Amount</span>
            <span>Actions</span>
          </div>
          {filteredRows.map((row) => (
            <div
              aria-label={`View transaction ${row.description}`}
              className={row.id === selectedTransaction?.id ? "spendingRow activeTicketRow" : "spendingRow"}
              key={row.id}
              onClick={() => setSelectedId(row.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setSelectedId(row.id);
                }
              }}
              role="button"
              tabIndex={0}
            >
              <span>{row.date}</span>
              <strong>{row.counterparty}</strong>
              <span>{row.description}</span>
              <span>{row.category}</span>
              <span>{formatStatus(row)}</span>
              <strong>
                {row.currency} {row.amount.toLocaleString()}
              </strong>
              <span className="rowActions">
                {row.canEdit ? (
                  <>
                    <button
                      className="secondaryButton compactButton"
                      disabled={currentUser.role !== "MIC_FINANCE"}
                      onClick={(event) => {
                        event.stopPropagation();
                        editManagerRow(row);
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="secondaryButton compactButton"
                      disabled={currentUser.role !== "MIC_FINANCE"}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteManagerTransaction(row.id);
                      }}
                      type="button"
                    >
                      Delete
                    </button>
                  </>
                ) : (
                  "Locked"
                )}
              </span>
            </div>
          ))}
          <div className="spendingFooter" role="row">
            <span>Total</span>
            <span />
            <span />
            <span />
            <span />
            <strong>HKD {total.toLocaleString()}</strong>
            <span />
          </div>
        </div>

        <TransactionDetail
          onDelete={deleteManagerTransaction}
          onEdit={editManagerRow}
          currentUser={currentUser}
          transaction={selectedTransaction}
        />
      </div>
    </section>
  );
}

function TransactionDetail({
  currentUser,
  onDelete,
  onEdit,
  transaction
}: {
  currentUser: AppUser;
  onDelete: (id: string) => void;
  onEdit: (row: TransactionRow) => void;
  transaction: TransactionRow | null;
}) {
  if (!transaction) {
    return (
      <section className="transactionDetailPanel">
        <p className="eyebrow">Transaction detail</p>
        <h3>No transaction selected</h3>
      </section>
    );
  }

  return (
    <section className="transactionDetailPanel">
      <div className="cardHeader flushHeader">
        <div>
          <p className="eyebrow">Transaction detail</p>
          <h3>{transaction.description || transaction.counterparty}</h3>
        </div>
        <span className="statusPill">{transaction.canEdit ? "Manager editable" : "Locked"}</span>
      </div>
      <div className="dataList">
        <div className="dataRow">
          <span>Date</span>
          <strong>{transaction.date}</strong>
        </div>
        <div className="dataRow">
          <span>Added</span>
          <strong>{formatDateTime(transaction.createdAt)}</strong>
        </div>
        <div className="dataRow">
          <span>Counterparty</span>
          <strong>{transaction.counterparty}</strong>
        </div>
        <div className="dataRow">
          <span>Amount</span>
          <strong>
            {transaction.currency} {transaction.amount.toLocaleString()}
          </strong>
        </div>
        <div className="dataRow">
          <span>Category</span>
          <strong>{transaction.category}</strong>
        </div>
        <div className="dataRow">
          <span>Status</span>
          <strong>{formatStatus(transaction)}</strong>
        </div>
        <div className="dataRow">
          <span>Source</span>
          <strong>{transaction.source}</strong>
        </div>
        <div className="dataRow">
          <span>Document type</span>
          <strong>{transaction.documentType}</strong>
        </div>
        <div className="dataRow">
          <span>Evidence file</span>
          <strong>{transaction.fileName}</strong>
        </div>
      </div>
      {transaction.canEdit ? (
        <div className="queueActions transactionDetailActions">
          <button className="primaryButton" disabled={currentUser.role !== "MIC_FINANCE"} onClick={() => onEdit(transaction)} type="button">
            Edit this manager entry
          </button>
          <button className="secondaryButton" disabled={currentUser.role !== "MIC_FINANCE"} onClick={() => onDelete(transaction.id)} type="button">
            Delete
          </button>
          {currentUser.role !== "MIC_FINANCE" ? <div className="notice idle">Only MIC Finance can edit or delete manager direct entries.</div> : null}
        </div>
      ) : (
        <div className="notice idle">This record came from the normal approved workflow, so it is locked in the transaction register.</div>
      )}
    </section>
  );
}

function formatStatus(row: TransactionRow) {
  return [row.status, row.approvalStatus, row.journalStatus, row.jobStatus].filter(Boolean).join(" / ");
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function createEmptyManagerDraft(): ManagerDraft {
  return {
    type: "OTHER",
    title: "",
    date: new Date().toISOString().slice(0, 10),
    counterparty: "",
    description: "",
    category: "",
    amount: "",
    currency: "HKD"
  };
}

function normalizeSourceType(source: string) {
  if (["EXPENSE_CLAIM", "SUPPLIER_INVOICE", "BANK_TRANSACTION", "OTHER"].includes(source)) return source;
  return "OTHER";
}
