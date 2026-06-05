import { JournalStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type AccountBucket = {
  accountCode: string;
  accountName: string;
  accountType: string;
  balance: number;
};

export async function GET(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view financial statements." }, { status: 403 });

  const url = new URL(request.url);
  const today = new Date().toISOString().slice(0, 10);
  const startDate = parseDateParam(url.searchParams.get("startDate")) ?? `${today.slice(0, 4)}-01-01`;
  const endDate = parseDateParam(url.searchParams.get("endDate")) ?? today;
  const endExclusive = new Date(`${endDate}T00:00:00.000Z`);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const entity = await prisma.entity.findFirst({ orderBy: { createdAt: "asc" } });
  if (!entity) {
    return NextResponse.json({ error: "No entity configured." }, { status: 404 });
  }

  const [periodLines, cumulativeLines] = await Promise.all([
    prisma.journalEntryLine.findMany({
      where: {
        journalEntry: {
          entityId: entity.id,
          status: JournalStatus.POSTED,
          entryDate: {
            gte: new Date(`${startDate}T00:00:00.000Z`),
            lt: endExclusive
          }
        }
      },
      include: { account: true, journalEntry: true }
    }),
    prisma.journalEntryLine.findMany({
      where: {
        journalEntry: {
          entityId: entity.id,
          status: JournalStatus.POSTED,
          entryDate: { lt: endExclusive }
        }
      },
      include: { account: true, journalEntry: true }
    })
  ]);

  const periodBuckets = bucketLines(periodLines);
  const cumulativeBuckets = bucketLines(cumulativeLines);
  const income = periodBuckets.filter((item) => item.accountType === "INCOME");
  const expenses = periodBuckets.filter((item) => item.accountType === "EXPENSE");
  const assets = cumulativeBuckets.filter((item) => item.accountType === "ASSET");
  const liabilities = cumulativeBuckets.filter((item) => item.accountType === "LIABILITY");
  const equityAccounts = cumulativeBuckets.filter((item) => item.accountType === "EQUITY");
  const cashLines = cumulativeBuckets.filter(isCashOrBankBucket);
  const periodCashLines = periodBuckets.filter(isCashOrBankBucket);

  const totalIncome = sumBalances(income);
  const totalExpenses = sumBalances(expenses);
  const profitOrLoss = totalIncome - totalExpenses;
  const totalAssets = sumBalances(assets);
  const totalLiabilities = sumBalances(liabilities);
  const equityFromAccounts = sumBalances(equityAccounts);
  const retainedEarnings = totalAssets - totalLiabilities - equityFromAccounts;
  const totalEquity = equityFromAccounts + retainedEarnings;
  const netCashMovement = sumBalances(periodCashLines);
  const closingCash = sumBalances(cashLines);
  const openingCash = closingCash - netCashMovement;

  return NextResponse.json({
    entity: {
      id: entity.id,
      name: entity.name,
      baseCcy: entity.baseCcy
    },
    period: {
      startDate,
      endDate
    },
    source: {
      postedJournalCount: new Set(cumulativeLines.map((line) => line.journalEntryId)).size,
      periodPostedJournalCount: new Set(periodLines.map((line) => line.journalEntryId)).size,
      basis: "Posted journal entries only",
      openingBalancePolicy: "Opening balances are derived from posted journals before the selected period. If no opening journal exists, opening balances are treated as zero.",
      fxPolicy: "No foreign exchange remeasurement is applied yet. Journal lines are assumed to be recorded in the entity base currency.",
      cashFlowPolicy: "Cash flow is a direct bank/cash movement summary from posted journals, not a full HKAS 7 classification.",
      limitations: [
        "Not a final HKFRS/HKAS financial statement package.",
        "Opening balances must be represented by posted opening journals until a dedicated opening-balance module is added.",
        "No multi-currency translation, FX gain/loss, or period-end remeasurement is calculated.",
        "Cash flow is simplified and does not classify operating, investing, and financing movements."
      ]
    },
    incomeStatement: {
      income,
      expenses,
      totalIncome,
      totalExpenses,
      profitOrLoss
    },
    balanceSheet: {
      assets,
      liabilities,
      equity: [...equityAccounts, { accountCode: "RE", accountName: "Retained earnings / accumulated result", accountType: "EQUITY", balance: retainedEarnings }],
      totalAssets,
      totalLiabilities,
      totalEquity,
      check: totalAssets - totalLiabilities - totalEquity
    },
    cashFlow: {
      operating: [
        {
          label: "Net bank/cash movement from posted journals",
          amount: netCashMovement
        }
      ],
      openingCash,
      netCashMovement,
      closingCash
    }
  });
}

function bucketLines(lines: Array<{ account: { code: string; name: string; type: string }; debit: unknown; credit: unknown }>) {
  const buckets = new Map<string, AccountBucket>();

  for (const line of lines) {
    const key = line.account.code;
    const debit = Number(line.debit);
    const credit = Number(line.credit);
    const current =
      buckets.get(key) ??
      ({
        accountCode: line.account.code,
        accountName: line.account.name,
        accountType: line.account.type,
        balance: 0
      } satisfies AccountBucket);

    current.balance += normalBalance(line.account.type, debit, credit);
    buckets.set(key, current);
  }

  return Array.from(buckets.values())
    .filter((item) => Math.abs(item.balance) >= 0.005)
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

function normalBalance(accountType: string, debit: number, credit: number) {
  if (accountType === "ASSET" || accountType === "EXPENSE") return debit - credit;
  return credit - debit;
}

function sumBalances(items: Array<{ balance: number }>) {
  return roundMoney(items.reduce((sum, item) => sum + item.balance, 0));
}

function isCashOrBankBucket(item: AccountBucket) {
  return item.accountType === "ASSET" && /cash|bank/i.test(`${item.accountCode} ${item.accountName}`);
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function parseDateParam(value: string | null) {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}
