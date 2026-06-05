import { prisma } from "@/lib/db";

export type ManagerTransactionInput = {
  title: string;
  description: string | null;
  transactionDate: Date;
  amount: number;
  currency: string;
  category: string;
  counterparty: string | null;
};

export async function validateManagerTransactionInput(body: Record<string, unknown>, entityId: string, fallback?: Partial<ManagerTransactionInput>) {
  const title = normalizeText(body.title, fallback?.title ?? "");
  const amount = hasValue(body.amount) ? Number(body.amount) : fallback?.amount;
  const dateValue = hasValue(body.date) ? new Date(String(body.date)) : fallback?.transactionDate ?? new Date();
  const currency = normalizeText(body.currency, fallback?.currency ?? "HKD").toUpperCase();
  const category = normalizeText(body.category, fallback?.category ?? "");

  if (!title) return { ok: false as const, error: "Title is required." };
  if (!Number.isFinite(amount) || Number(amount) <= 0) return { ok: false as const, error: "Amount must be a positive number." };
  if (Number.isNaN(dateValue.getTime())) return { ok: false as const, error: "Transaction date is invalid." };
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false as const, error: "Currency must be a 3-letter code such as HKD or USD." };
  if (!category) return { ok: false as const, error: "Category is required." };

  const account = await prisma.chartOfAccount.findFirst({
    where: { entityId, name: category },
    select: { id: true }
  });
  if (!account) return { ok: false as const, error: "Category must match a configured chart of accounts item." };

  return {
    ok: true as const,
    value: {
      title,
      description: normalizeOptionalText(body.description) ?? fallback?.description ?? null,
      transactionDate: dateValue,
      amount: Number(amount),
      currency,
      category,
      counterparty: normalizeOptionalText(body.counterparty) ?? fallback?.counterparty ?? null
    }
  };
}

function normalizeText(value: unknown, fallback: string) {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizeOptionalText(value: unknown) {
  const text = String(value ?? "").trim();
  return text || null;
}

function hasValue(value: unknown) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}
