import { UserRole, type User } from "@prisma/client";
import { prisma } from "@/lib/db";

type AssistantUser = Pick<User, "id" | "name" | "role">;

export async function buildAssistantContext(user: AssistantUser) {
  const ordinaryFilter = user.role === UserRole.ORDINARY_USER ? { requesterId: user.id } : user.role === UserRole.MIC_FINANCE ? {} : { id: { in: [] } };
  const ordinaryTicketRelationFilter =
    user.role === UserRole.ORDINARY_USER ? { ticket: { requesterId: user.id } } : user.role === UserRole.MIC_FINANCE ? {} : { ticket: { id: { in: [] } } };
  const approvalFilter = user.role === UserRole.MIC_FINANCE ? { status: "PENDING" as const } : { status: "PENDING" as const, ticket: { requesterId: user.id } };

  const [ticketCounts, pendingApprovals, recentTickets, recentTransactions] = await Promise.all([
    prisma.ticket.groupBy({
      by: ["status"],
      where: ordinaryFilter,
      _count: true
    }),
    prisma.approvalRequest.findMany({
      where: approvalFilter,
      include: {
        ticket: true,
        evidenceItem: { include: { uploadedFile: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 8
    }),
    prisma.ticket.findMany({
      where: ordinaryFilter,
      include: {
        uploadedFiles: true,
        evidenceItems: true,
        approvals: true
      },
      orderBy: { createdAt: "desc" },
      take: 8
    }),
    prisma.evidenceItem.findMany({
      where: ordinaryTicketRelationFilter,
      include: {
        ticket: true,
        uploadedFile: true,
        approvals: {
          orderBy: { createdAt: "desc" },
          take: 1
        }
      },
      orderBy: { createdAt: "desc" },
      take: 8
    })
  ]);

  return {
    currentUser: {
      id: user.id,
      name: user.name,
      role: user.role
    },
    scope:
      user.role === UserRole.ORDINARY_USER
        ? "Only this ordinary user's own tickets/evidence/transactions are included."
        : user.role === UserRole.MIC_FINANCE
          ? "Company-wide finance data is included."
          : "Technology Admin has user-management access only; accounting data is excluded.",
    ticketCounts: ticketCounts.map((item) => ({ status: item.status, count: item._count })),
    pendingApprovals: pendingApprovals.map((approval) => ({
      id: approval.id,
      ticketId: approval.ticketId,
      title: approval.ticket?.title ?? approval.evidenceItem.uploadedFile.originalName,
      status: approval.status,
      fileName: approval.evidenceItem.uploadedFile.originalName
    })),
    recentTickets: recentTickets.map((ticket) => ({
      id: ticket.id,
      title: ticket.title,
      status: ticket.status,
      type: ticket.type,
      amount: ticket.amount ? Number(ticket.amount) : null,
      currency: ticket.currency,
      fileCount: ticket.uploadedFiles.length,
      evidenceCount: ticket.evidenceItems.length,
      approvalCount: ticket.approvals.length
    })),
    recentTransactions: recentTransactions.map((evidence) => {
      const maker = extractMakerJson(evidence.extractedFacts);

      return {
        evidenceId: evidence.id,
        ticketId: evidence.ticketId,
        title: evidence.ticket?.title ?? evidence.uploadedFile.originalName,
        fileName: evidence.uploadedFile.originalName,
        status: evidence.status,
        date: maker.date ?? evidence.documentDate?.toISOString().slice(0, 10) ?? null,
        amount: Number(maker.amount ?? evidence.amount ?? 0),
        currency: maker.currency ?? evidence.currency ?? "HKD",
        counterparty: maker.counterparty ?? evidence.counterparty ?? null,
        approvalStatus: evidence.approvals[0]?.status ?? null
      };
    })
  };
}

function extractMakerJson(extractedFacts: unknown) {
  if (!extractedFacts || typeof extractedFacts !== "object") return {};
  const maker = (extractedFacts as Record<string, unknown>).maker as { message?: { content?: unknown } } | undefined;
  const content = maker?.message?.content;

  if (typeof content !== "string") return {};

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
