import { TicketStatus, TicketType } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { validateManagerTransactionInput } from "@/lib/manager-transactions";
import { getMicFinanceContext, normalizeTicketType } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view manager direct transactions." }, { status: 403 });

  const { requester } = await getMicFinanceContext(auth.user);
  const tickets = await prisma.ticket.findMany({
    where: {
      requesterId: requester.id,
      paymentMethod: "MANAGER_DIRECT_ENTRY"
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });

  return NextResponse.json({
    transactions: tickets.map((ticket) => ({
      id: ticket.id,
      date: ticket.transactionDate?.toISOString().slice(0, 10) ?? ticket.createdAt.toISOString().slice(0, 10),
      title: ticket.title,
      counterparty: ticket.paidBy ?? "",
      description: ticket.description ?? "",
      category: ticket.category ?? "Unclassified",
      amount: Number(ticket.amount ?? 0),
      currency: ticket.currency,
      type: ticket.type,
      status: ticket.status
    }))
  });
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can create manager direct transactions." }, { status: 403 });
  }

  const body = await request.json();
  const { entity, requester } = await getMicFinanceContext(auth.user);
  const validated = await validateManagerTransactionInput(body, entity.id);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const input = validated.value;

  const ticket = await prisma.ticket.create({
    data: {
      entityId: entity.id,
      requesterId: requester.id,
      type: normalizeTicketType(body.type) || TicketType.OTHER,
      status: TicketStatus.APPROVED,
      title: input.title,
      description: input.description,
      transactionDate: input.transactionDate,
      amount: input.amount,
      currency: input.currency,
      paymentMethod: "MANAGER_DIRECT_ENTRY",
      paidBy: input.counterparty,
      category: input.category
    }
  });

  return NextResponse.json({
    ok: true,
    message: "Manager direct transaction created. It is ready for journal generation.",
    affected: { ticketId: ticket.id, transactionId: ticket.id },
    nextActions: [
      { label: "Open transaction", target: "transaction", id: ticket.id },
      { label: "Generate journal", target: "journal" }
    ],
    transaction: ticket
  });
}
