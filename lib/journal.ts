import { EvidenceStatus, JournalStatus, Prisma, TicketStatus, TicketType } from "@prisma/client";

type JournalTx = Prisma.TransactionClient;

type TicketForJournal = Prisma.TicketGetPayload<{
  include: {
    evidenceItems: true;
    journalEntries: true;
  };
}>;

type AccountRecord = Prisma.ChartOfAccountGetPayload<Record<string, never>>;

export async function findJournalCandidates(tx: JournalTx) {
  return tx.ticket.findMany({
    where: {
      status: TicketStatus.APPROVED,
      journalEntries: { none: { status: { in: [JournalStatus.DRAFT, JournalStatus.POSTED] } } },
      amount: { not: null }
    },
    include: {
      evidenceItems: true,
      journalEntries: true
    },
    orderBy: { createdAt: "asc" },
    take: 100
  });
}

export async function createDraftJournalsForApprovedTickets(tx: JournalTx) {
  const candidates = await findJournalCandidates(tx);
  const created = [];

  for (const ticket of candidates) {
    if (Number(ticket.amount ?? 0) <= 0) continue;
    const draft = await createDraftJournalForTicket(tx, ticket);
    created.push(draft);
  }

  return created;
}

async function createDraftJournalForTicket(tx: JournalTx, ticket: TicketForJournal) {
  const accounts = await loadEntityAccounts(tx, ticket.entityId);
  const amount = Number(ticket.amount ?? 0);
  const evidenceItem = ticket.evidenceItems[0];
  const debitAccount = resolveDebitAccount(ticket, accounts);
  const creditAccount = resolveCreditAccount(ticket, accounts);

  if (!debitAccount || !creditAccount) {
    throw new Error("No suitable chart of account was found. MIC Finance should configure bank, payable, income, and expense accounts before generating journals.");
  }

  return tx.journalEntry.create({
    data: {
      entityId: ticket.entityId,
      ticketId: ticket.id,
      evidenceItemId: evidenceItem?.id,
      entryDate: ticket.transactionDate ?? ticket.createdAt,
      narration: buildNarration(ticket),
      status: JournalStatus.DRAFT,
      lines: {
        create: [
          {
            accountId: debitAccount.id,
            debit: amount,
            credit: 0,
            description: ticket.category ?? ticket.title
          },
          {
            accountId: creditAccount.id,
            debit: 0,
            credit: amount,
            description: resolveCreditDescription(ticket)
          }
        ]
      }
    },
    include: {
      ticket: true,
      evidenceItem: true,
      lines: { include: { account: true }, orderBy: [{ debit: "desc" }, { credit: "asc" }] }
    }
  });
}

export async function postJournalEntry(tx: JournalTx, journalEntryId: string) {
  const journal = await tx.journalEntry.findUnique({
    where: { id: journalEntryId },
    include: { ticket: true, evidenceItem: true }
  });

  if (!journal) {
    return { ok: false as const, message: "Journal entry was not found." };
  }

  if (journal.status !== JournalStatus.DRAFT) {
    return { ok: false as const, message: `Only DRAFT journal entries can be posted. Current status: ${journal.status}.` };
  }

  const updated = await tx.journalEntry.update({
    where: { id: journalEntryId },
    data: { status: JournalStatus.POSTED, postedAt: new Date() }
  });

  if (journal.ticketId) {
    await tx.ticket.update({
      where: { id: journal.ticketId },
      data: { status: TicketStatus.POSTED }
    });
  }

  if (journal.evidenceItemId) {
    await tx.evidenceItem.update({
      where: { id: journal.evidenceItemId },
      data: { status: EvidenceStatus.POSTED }
    });
  }

  return { ok: true as const, journal: updated };
}

export async function voidDraftJournalEntry(tx: JournalTx, journalEntryId: string) {
  const journal = await tx.journalEntry.findUnique({ where: { id: journalEntryId } });

  if (!journal) {
    return { ok: false as const, message: "Journal entry was not found." };
  }

  if (journal.status !== JournalStatus.DRAFT) {
    return { ok: false as const, message: `Only DRAFT journal entries can be voided. Current status: ${journal.status}.` };
  }

  const updated = await tx.journalEntry.update({
    where: { id: journalEntryId },
    data: { status: JournalStatus.VOID, evidenceItemId: null }
  });

  return { ok: true as const, journal: updated };
}

async function loadEntityAccounts(tx: JournalTx, entityId: string) {
  return tx.chartOfAccount.findMany({
    where: { entityId },
    orderBy: { code: "asc" }
  });
}

function resolveDebitAccount(ticket: TicketForJournal, accounts: AccountRecord[]) {
  if (isIncomeTicket(ticket)) {
    return selectCashAccount(accounts) ?? selectFirstAccountByType(accounts, "ASSET");
  }

  return selectAccountByTicket(accounts, ticket, "EXPENSE") ?? selectFirstAccountByType(accounts, "EXPENSE");
}

function resolveCreditAccount(ticket: TicketForJournal, accounts: AccountRecord[]) {
  if (isIncomeTicket(ticket)) {
    return selectAccountByTicket(accounts, ticket, "INCOME") ?? selectFirstAccountByType(accounts, "INCOME");
  }

  if (shouldCreditBank(ticket)) {
    return selectCashAccount(accounts) ?? selectFirstAccountByType(accounts, "ASSET");
  }

  return selectAccountByTicket(accounts, ticket, "LIABILITY") ?? selectFirstAccountByType(accounts, "LIABILITY");
}

function selectAccountByTicket(accounts: AccountRecord[], ticket: TicketForJournal, accountType: string) {
  const candidates = accounts.filter((account) => account.type === accountType);
  const query = normalizeCategory(`${ticket.category ?? ""} ${ticket.title} ${ticket.description ?? ""}`);
  const queryTokens = tokenize(query);

  return candidates
    .map((account) => ({ account, score: scoreAccount(account, queryTokens) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.account.code.localeCompare(b.account.code))[0]?.account;
}

function selectCashAccount(accounts: AccountRecord[]) {
  const assetAccounts = accounts.filter((account) => account.type === "ASSET");
  return (
    assetAccounts.find((account) => /bank|cash/i.test(account.name)) ??
    assetAccounts.find((account) => /bank|cash/i.test(account.code)) ??
    assetAccounts[0]
  );
}

function selectFirstAccountByType(accounts: AccountRecord[], accountType: string) {
  return accounts.find((account) => account.type === accountType);
}

function scoreAccount(account: AccountRecord, queryTokens: Set<string>) {
  const accountTokens = tokenize(`${account.name} ${account.code}`);
  let score = 0;

  for (const token of queryTokens) {
    if (accountTokens.has(token)) score += 2;
    if (Array.from(accountTokens).some((accountToken) => accountToken.includes(token) || token.includes(accountToken))) score += 1;
  }

  return score;
}

function isIncomeTicket(ticket: TicketForJournal) {
  const category = normalizeCategory(ticket.category);
  return category.includes("revenue") || category.includes("income") || ticket.type === TicketType.BANK_TRANSACTION && category.includes("interest");
}

function shouldCreditBank(ticket: TicketForJournal) {
  const paymentMethod = String(ticket.paymentMethod ?? "").toLowerCase();
  const paidBy = String(ticket.paidBy ?? "").toLowerCase();

  return (
    ticket.paymentMethod === "MANAGER_DIRECT_ENTRY" ||
    ticket.type === TicketType.BANK_TRANSACTION ||
    paymentMethod.includes("bank") ||
    paymentMethod.includes("cash") ||
    paidBy.includes("company")
  );
}

function buildNarration(ticket: TicketForJournal) {
  const counterparty = ticket.paidBy ? ` - ${ticket.paidBy}` : "";
  return `${ticket.title}${counterparty}`;
}

function resolveCreditDescription(ticket: TicketForJournal) {
  if (isIncomeTicket(ticket)) return ticket.category ?? "Income";
  if (shouldCreditBank(ticket)) return "Paid from bank/cash";
  return "Payable or reimbursement due";
}

function normalizeCategory(category: string | null) {
  return String(category ?? "").trim().toLowerCase();
}

function tokenize(value: string) {
  return new Set(
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 3 && !["the", "and", "for", "with", "from"].includes(token))
  );
}
