import { TicketStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { validateManagerTransactionInput } from "@/lib/manager-transactions";
import { getMicFinanceContext, normalizeTicketType } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can edit manager direct transactions." }, { status: 403 });
  }

  const body = await request.json();
  const { entity, requester } = await getMicFinanceContext(auth.user);
  const existing = await prisma.ticket.findFirst({
    where: {
      id: params.id,
      requesterId: requester.id,
      paymentMethod: "MANAGER_DIRECT_ENTRY"
    },
    include: { journalEntries: true }
  });

  if (!existing) {
    return NextResponse.json({ error: "Manager direct transaction was not found." }, { status: 404 });
  }

  if (existing.journalEntries.length > 0) {
    return NextResponse.json({ error: "Journaled manager direct transactions cannot be edited. Void the draft/posted journal first or create an adjustment." }, { status: 409 });
  }

  const validated = await validateManagerTransactionInput(body, entity.id, {
    title: existing.title,
    description: existing.description,
    transactionDate: existing.transactionDate ?? existing.createdAt,
    amount: Number(existing.amount ?? 0),
    currency: existing.currency,
    category: existing.category ?? "",
    counterparty: existing.paidBy
  });
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
  const input = validated.value;

  const ticket = await prisma.ticket.update({
    where: { id: params.id },
    data: {
      type: normalizeTicketType(body.type),
      status: TicketStatus.APPROVED,
      title: input.title,
      description: input.description,
      transactionDate: input.transactionDate,
      amount: input.amount,
      currency: input.currency,
      paidBy: input.counterparty,
      category: input.category
    }
  });

  return NextResponse.json({
    ok: true,
    message: "Manager direct transaction updated.",
    affected: { ticketId: ticket.id, transactionId: ticket.id },
    nextActions: [
      { label: "Open transaction", target: "transaction", id: ticket.id },
      { label: "Generate journal", target: "journal" }
    ],
    transaction: ticket
  });
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(_request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can delete manager direct transactions." }, { status: 403 });
  }

  const { requester } = await getMicFinanceContext(auth.user);
  const existing = await prisma.ticket.findFirst({
    where: {
      id: params.id,
      requesterId: requester.id,
      paymentMethod: "MANAGER_DIRECT_ENTRY"
    },
    include: {
      uploadedFiles: true,
      evidenceItems: true,
      approvals: true,
      journalEntries: true
    }
  });

  if (!existing) {
    return NextResponse.json({ error: "Manager direct transaction was not found." }, { status: 404 });
  }

  if (existing.uploadedFiles.length || existing.evidenceItems.length || existing.approvals.length || existing.journalEntries.length) {
    return NextResponse.json({ error: "Only standalone manager direct transactions can be deleted." }, { status: 409 });
  }

  await prisma.ticket.delete({ where: { id: params.id } });
  return NextResponse.json({
    ok: true,
    message: "Standalone manager direct transaction deleted.",
    affected: { ticketId: params.id, transactionId: params.id },
    nextActions: [{ label: "Open Transactions", target: "transaction" }]
  });
}
