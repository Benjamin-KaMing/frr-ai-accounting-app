import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { createDraftJournalsForApprovedTickets, findJournalCandidates } from "@/lib/journal";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view journal entries." }, { status: 403 });

  const [entries, candidates] = await prisma.$transaction(async (tx) => {
    const journalEntries = await tx.journalEntry.findMany({
      include: {
        ticket: true,
        evidenceItem: { include: { uploadedFile: true } },
        lines: { include: { account: true }, orderBy: [{ debit: "desc" }, { credit: "asc" }] }
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });

    return [journalEntries, await findJournalCandidates(tx)];
  });

  return NextResponse.json({
    candidates: candidates.map((ticket) => ({
      id: ticket.id,
      date: ticket.transactionDate?.toISOString().slice(0, 10) ?? ticket.createdAt.toISOString().slice(0, 10),
      title: ticket.title,
      category: ticket.category ?? "Unclassified",
      amount: Number(ticket.amount ?? 0),
      currency: ticket.currency,
      source: ticket.paymentMethod === "MANAGER_DIRECT_ENTRY" ? "Manager direct entry" : ticket.type
    })),
    entries: entries.map((entry) => ({
      id: entry.id,
      ticketId: entry.ticketId,
      evidenceItemId: entry.evidenceItemId,
      date: entry.entryDate.toISOString().slice(0, 10),
      narration: entry.narration,
      status: entry.status,
      postedAt: entry.postedAt?.toISOString() ?? null,
      ticketTitle: entry.ticket?.title ?? null,
      evidenceFileName: entry.evidenceItem?.uploadedFile.originalName ?? null,
      totalDebit: entry.lines.reduce((sum, line) => sum + Number(line.debit), 0),
      totalCredit: entry.lines.reduce((sum, line) => sum + Number(line.credit), 0),
      lines: entry.lines.map((line) => ({
        id: line.id,
        accountCode: line.account.code,
        accountName: line.account.name,
        accountType: line.account.type,
        debit: Number(line.debit),
        credit: Number(line.credit),
        description: line.description ?? ""
      }))
    }))
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can generate draft journal entries." }, { status: 403 });
  }

  const created = await prisma.$transaction((tx) => createDraftJournalsForApprovedTickets(tx));

  return NextResponse.json({
    ok: true,
    message: `Created ${created.length} draft journal entr${created.length === 1 ? "y" : "ies"}.`,
    affected: {
      journalEntryId: created[0]?.id ?? null,
      ticketId: created[0]?.ticketId ?? null
    },
    nextActions: created[0] ? [{ label: "Review draft journal", target: "journal", id: created[0].id }] : [],
    createdCount: created.length,
    journals: created.map((entry) => ({ id: entry.id, narration: entry.narration, status: entry.status }))
  });
}
