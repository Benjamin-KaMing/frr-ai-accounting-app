import { ApprovalStatus, EvidenceStatus, JournalStatus, TicketStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });
  if (user.role === "TECHNOLOGY_ADMIN") return NextResponse.json({ error: "Technology Admin cannot view accounting transactions." }, { status: 403 });

  const ownTicketWhere = user.role === "ORDINARY_USER" ? { ticket: { requesterId: user.id } } : {};
  const ownEvidenceWhere = user.role === "ORDINARY_USER" ? { ticket: { requesterId: user.id } } : {};
  const ownTicketListWhere = user.role === "ORDINARY_USER" ? { requesterId: user.id } : {};

  const postedJournals = await prisma.journalEntry.findMany({
    where: { status: JournalStatus.POSTED, ...ownTicketWhere },
    include: {
      ticket: {
        include: {
          uploadedFiles: true,
          approvals: {
            orderBy: { createdAt: "desc" },
            take: 1
          }
        }
      },
      evidenceItem: {
        include: {
          uploadedFile: true,
          approvals: {
            orderBy: { createdAt: "desc" },
            take: 1
          }
        }
      },
      lines: {
        include: { account: true },
        orderBy: [{ debit: "desc" }, { credit: "asc" }]
      }
    },
    orderBy: { postedAt: "desc" },
    take: 100
  });

  const evidenceItems = await prisma.evidenceItem.findMany({
    where: {
      ...ownEvidenceWhere,
      OR: [
        { status: { in: [EvidenceStatus.APPROVED, EvidenceStatus.POSTED] } },
        { ticket: { status: { in: [TicketStatus.APPROVED, TicketStatus.POSTED] } } },
        { approvals: { some: { status: ApprovalStatus.APPROVED } } }
      ]
    },
    include: {
      ticket: true,
      uploadedFile: true,
      approvals: {
        orderBy: { createdAt: "desc" },
        take: 1
      },
      journalEntry: true
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });

  const tickets = await prisma.ticket.findMany({
    where: {
      ...ownTicketListWhere,
      OR: [{ status: { in: [TicketStatus.APPROVED, TicketStatus.POSTED] } }, { approvals: { some: { status: ApprovalStatus.APPROVED } } }]
    },
    include: {
      uploadedFiles: true,
      evidenceItems: true,
      approvals: {
        orderBy: { createdAt: "desc" },
        take: 1
      },
      journalEntries: {
        orderBy: { createdAt: "desc" },
        take: 1
      }
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });

  const jobs = await prisma.agentJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 250
  });

  const jobByEvidenceId = new Map<string, (typeof jobs)[number]>();
  for (const job of jobs) {
    const payload = job.payload as { evidenceItemId?: string };
    if (payload.evidenceItemId && !jobByEvidenceId.has(payload.evidenceItemId)) {
      jobByEvidenceId.set(payload.evidenceItemId, job);
    }
  }

  const journaledEvidenceIds = new Set(postedJournals.map((journal) => journal.evidenceItemId).filter(Boolean));
  const journaledTicketIds = new Set(postedJournals.map((journal) => journal.ticketId).filter(Boolean));

  const transactionsFromPostedJournals = postedJournals.map((journal) => {
    const debitLine = journal.lines.find((line) => Number(line.debit) > 0);
    const amount = journal.lines.reduce((sum, line) => sum + Number(line.debit), 0);
    const ticket = journal.ticket;
    const evidence = journal.evidenceItem;
    const approval = ticket?.approvals[0] ?? evidence?.approvals[0] ?? null;
    const file = evidence?.uploadedFile ?? ticket?.uploadedFiles[0] ?? null;

    return {
      id: `journal:${journal.id}`,
      journalEntryId: journal.id,
      ticketId: journal.ticketId,
      evidenceItemId: journal.evidenceItemId,
      uploadedFileId: file?.id ?? null,
      fileName: file?.originalName ?? "No evidence file",
      date: journal.entryDate.toISOString().slice(0, 10),
      counterparty: ticket?.paidBy ?? evidence?.counterparty ?? "Posted journal",
      description: journal.narration,
      category: debitLine?.account.name ?? ticket?.category ?? "Posted journal",
      amount,
      currency: ticket?.currency ?? evidence?.currency ?? "HKD",
      status: TicketStatus.POSTED,
      approvalStatus: approval?.status ?? null,
      journalStatus: journal.status,
      jobStatus: null,
      documentType: evidence?.documentType ?? (file ? "Uploaded evidence" : "Journal entry"),
      source: "Posted journal",
      canEdit: false,
      createdAt: journal.postedAt ?? journal.createdAt
    };
  });

  const transactionsFromEvidence = evidenceItems.filter((evidence) => !journaledEvidenceIds.has(evidence.id)).map((evidence) => {
    const job = jobByEvidenceId.get(evidence.id);
    const maker = extractMakerJson(job?.result);
    const approval = evidence.approvals[0];

    const description = String(maker.description ?? maker.raw_text_summary ?? evidence.uploadedFile.originalName);

    return {
      id: evidence.id,
      ticketId: evidence.ticketId,
      uploadedFileId: evidence.uploadedFileId,
      fileName: evidence.uploadedFile.originalName,
      date:
        evidence.ticket?.transactionDate?.toISOString().slice(0, 10) ??
        maker.date ??
        evidence.documentDate?.toISOString().slice(0, 10) ??
        evidence.createdAt.toISOString().slice(0, 10),
      counterparty: maker.counterparty ?? evidence.counterparty ?? "Pending classification",
      description: evidence.ticket?.description ?? description,
      category: evidence.ticket?.category ?? maker.category ?? "Unclassified",
      amount: Number(evidence.ticket?.amount ?? maker.amount ?? evidence.amount ?? 0),
      currency: evidence.ticket?.currency ?? maker.currency ?? evidence.currency ?? "HKD",
      status: evidence.ticket?.status ?? evidence.status,
      approvalStatus: approval?.status ?? null,
      journalStatus: evidence.journalEntry?.status ?? null,
      jobStatus: job?.status ?? null,
      documentType: maker.document_type ?? evidence.documentType ?? "Unclassified",
      source: evidence.ticket?.type ?? "Uploaded evidence",
      canEdit: false,
      createdAt: evidence.createdAt
    };
  });

  const evidenceTicketIds = new Set(evidenceItems.map((evidence) => evidence.ticketId).filter(Boolean));
  const transactionsFromTickets = tickets
    .filter((ticket) => !evidenceTicketIds.has(ticket.id) && !journaledTicketIds.has(ticket.id))
    .map((ticket) => {
      const approval = ticket.approvals[0];
      const journalEntry = ticket.journalEntries[0];

      return {
        id: ticket.id,
        ticketId: ticket.id,
        uploadedFileId: ticket.uploadedFiles[0]?.id ?? null,
        fileName: ticket.uploadedFiles[0]?.originalName ?? "No file uploaded",
        date: ticket.transactionDate?.toISOString().slice(0, 10) ?? ticket.createdAt.toISOString().slice(0, 10),
        counterparty: ticket.paidBy ?? "Pending classification",
        description: ticket.description ?? ticket.title,
        category: ticket.category ?? "Unclassified",
        amount: Number(ticket.amount ?? 0),
        currency: ticket.currency,
        status: ticket.status,
        approvalStatus: approval?.status ?? null,
        journalStatus: journalEntry?.status ?? null,
        jobStatus: null,
        documentType: ticket.uploadedFiles[0] ? "Uploaded evidence" : "Ticket only",
        source: ticket.paymentMethod === "MANAGER_DIRECT_ENTRY" ? "Manager direct entry" : ticket.type,
        canEdit: ticket.paymentMethod === "MANAGER_DIRECT_ENTRY" && !journalEntry,
        createdAt: ticket.createdAt
      };
    });

  const transactions = [...transactionsFromPostedJournals, ...transactionsFromEvidence, ...transactionsFromTickets].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );

  return NextResponse.json({ transactions });
}

function extractMakerJson(result: unknown) {
  const content =
    result && typeof result === "object"
      ? (((result as Record<string, unknown>).maker as { message?: { content?: unknown } } | undefined)?.message?.content as
          | string
          | undefined)
      : undefined;

  if (!content) return {};

  try {
    return JSON.parse(stripMarkdownFence(content)) as Record<string, string | number | null | undefined>;
  } catch {
    return {};
  }
}

function stripMarkdownFence(content: string) {
  return content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}
