"use client";

import { useEffect, useMemo, useState } from "react";
import type { AppUser } from "@/components/workbench-client";

type StatementLine = {
  accountCode: string;
  accountName: string;
  accountType: string;
  balance: number;
};

type FinancialStatementData = {
  entity: {
    name: string;
    baseCcy: string;
  };
  period: {
    startDate: string;
    endDate: string;
  };
  source: {
    postedJournalCount: number;
    periodPostedJournalCount: number;
    basis: string;
    openingBalancePolicy?: string;
    fxPolicy?: string;
    cashFlowPolicy?: string;
    limitations?: string[];
  };
  incomeStatement: {
    income: StatementLine[];
    expenses: StatementLine[];
    totalIncome: number;
    totalExpenses: number;
    profitOrLoss: number;
  };
  balanceSheet: {
    assets: StatementLine[];
    liabilities: StatementLine[];
    equity: StatementLine[];
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    check: number;
  };
  cashFlow: {
    operating: Array<{ label: string; amount: number }>;
    openingCash: number;
    netCashMovement: number;
    closingCash: number;
  };
};

export function FinancialStatements({ currentUser, refreshKey = 0 }: { currentUser: AppUser; refreshKey?: number }) {
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(`${today.slice(0, 4)}-01-01`);
  const [endDate, setEndDate] = useState(today);
  const [data, setData] = useState<FinancialStatementData | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;

    async function loadStatements() {
      setLoadState("loading");
      try {
        const params = new URLSearchParams({ startDate, endDate });
        const response = await fetch(`/api/financial-statements?${params.toString()}`, { cache: "no-store", headers: { "X-User-Id": currentUser.id } });
        if (!response.ok) throw new Error(`Financial statements API returned ${response.status}`);
        const nextData = await response.json();
        if (!cancelled) {
          setData(nextData);
          setLoadState("ready");
        }
      } catch {
        if (!cancelled) setLoadState("error");
      }
    }

    loadStatements();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id, endDate, refreshKey, startDate]);

  const ccy = data?.entity.baseCcy ?? "HKD";
  const balanceOk = Math.abs(data?.balanceSheet.check ?? 0) < 0.005;
  const summary = useMemo(
    () => [
      ["Revenue", formatMoney(ccy, data?.incomeStatement.totalIncome ?? 0)],
      ["Expenses", formatMoney(ccy, data?.incomeStatement.totalExpenses ?? 0)],
      ["Profit / loss", formatMoney(ccy, data?.incomeStatement.profitOrLoss ?? 0)],
      ["Balance check", balanceOk ? "OK" : formatMoney(ccy, data?.balanceSheet.check ?? 0)]
    ],
    [balanceOk, ccy, data]
  );

  return (
    <section className="card financialStatementsCard">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">Accounting reports</p>
          <h2>Financial statements</h2>
        </div>
        <span className="statusPill">
          Basis <strong>Posted journals</strong>
        </span>
      </div>
      <div className="cardBody statementLayout">
        <div className="statementControlBar">
          <label>
            From
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </label>
          <label>
            To / as at
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
          </label>
          <span className="statusPill">
            Entity <strong>{data?.entity.name ?? "Loading"}</strong>
          </span>
        </div>

        {loadState === "loading" ? <div className="notice loading">Loading posted journal balances</div> : null}
        {loadState === "error" ? <div className="notice error">Could not load financial statements.</div> : null}

        {data ? (
          <>
            <div className="statementSummaryStrip">
              {summary.map(([label, value]) => (
                <span key={label}>
                  {label} <strong>{value}</strong>
                </span>
              ))}
            </div>

            <div className="notice idle">
              <strong>{data.source.basis}</strong>
              <span>
                Period journals: {data.source.periodPostedJournalCount}. Cumulative journals through as-at date: {data.source.postedJournalCount}.
              </span>
            </div>
            <div className="notice idle">
              <strong>Report scope</strong>
              <span>{data.source.openingBalancePolicy}</span>
              <span>{data.source.fxPolicy}</span>
              <span>{data.source.cashFlowPolicy}</span>
            </div>
            {data.source.limitations?.length ? (
              <div className="notice warning">
                <strong>Not final statutory statements yet</strong>
                <span>{data.source.limitations.join(" ")}</span>
              </div>
            ) : null}

            <div className="statementGrid">
              <StatementPanel
                ccy={ccy}
                sections={[
                  { title: "Income", lines: data.incomeStatement.income, totalLabel: "Total income", total: data.incomeStatement.totalIncome },
                  { title: "Expenses", lines: data.incomeStatement.expenses, totalLabel: "Total expenses", total: data.incomeStatement.totalExpenses }
                ]}
                finalLabel="Profit / loss"
                finalValue={data.incomeStatement.profitOrLoss}
                title="Income statement"
              />
              <StatementPanel
                ccy={ccy}
                sections={[
                  { title: "Assets", lines: data.balanceSheet.assets, totalLabel: "Total assets", total: data.balanceSheet.totalAssets },
                  { title: "Liabilities", lines: data.balanceSheet.liabilities, totalLabel: "Total liabilities", total: data.balanceSheet.totalLiabilities },
                  { title: "Equity", lines: data.balanceSheet.equity, totalLabel: "Total equity", total: data.balanceSheet.totalEquity }
                ]}
                finalLabel="Balance check"
                finalValue={data.balanceSheet.check}
                title="Balance sheet"
              />
              <CashFlowPanel ccy={ccy} data={data.cashFlow} />
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

function StatementPanel({
  ccy,
  finalLabel,
  finalValue,
  sections,
  title
}: {
  ccy: string;
  finalLabel: string;
  finalValue: number;
  sections: Array<{ title: string; lines: StatementLine[]; totalLabel: string; total: number }>;
  title: string;
}) {
  return (
    <section className="statementPanel">
      <h3>{title}</h3>
      {sections.map((section) => (
        <div className="statementSection" key={section.title}>
          <strong>{section.title}</strong>
          <StatementLines ccy={ccy} lines={section.lines} />
          <StatementTotal ccy={ccy} label={section.totalLabel} value={section.total} />
        </div>
      ))}
      <StatementTotal ccy={ccy} emphasis label={finalLabel} value={finalValue} />
    </section>
  );
}

function CashFlowPanel({ ccy, data }: { ccy: string; data: FinancialStatementData["cashFlow"] }) {
  return (
    <section className="statementPanel">
      <h3>Cash flow statement</h3>
      <div className="statementSection">
        <strong>Operating cash flow</strong>
        {data.operating.map((line) => (
          <div className="statementLine" key={line.label}>
            <span>{line.label}</span>
            <strong>{formatMoney(ccy, line.amount)}</strong>
          </div>
        ))}
      </div>
      <StatementTotal ccy={ccy} label="Opening cash" value={data.openingCash} />
      <StatementTotal ccy={ccy} label="Net cash movement" value={data.netCashMovement} />
      <StatementTotal ccy={ccy} emphasis label="Closing cash" value={data.closingCash} />
    </section>
  );
}

function StatementLines({ ccy, lines }: { ccy: string; lines: StatementLine[] }) {
  if (lines.length === 0) {
    return <div className="statementEmpty">No posted journal lines</div>;
  }

  return (
    <>
      {lines.map((line) => (
        <div className="statementLine" key={line.accountCode}>
          <span>
            {line.accountCode} {line.accountName}
          </span>
          <strong>{formatMoney(ccy, line.balance)}</strong>
        </div>
      ))}
    </>
  );
}

function StatementTotal({ ccy, emphasis, label, value }: { ccy: string; emphasis?: boolean; label: string; value: number }) {
  return (
    <div className={emphasis ? "statementTotal emphasis" : "statementTotal"}>
      <span>{label}</span>
      <strong>{formatMoney(ccy, value)}</strong>
    </div>
  );
}

function formatMoney(ccy: string, value: number) {
  const sign = value < 0 ? "-" : "";
  return `${sign}${ccy} ${Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
}
