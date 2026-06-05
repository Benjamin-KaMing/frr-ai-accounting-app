import { NextResponse } from "next/server";
import { TicketStatus } from "@prisma/client";
import { getCurrentUser, ticketVisibilityWhere } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getDefaultTicketContext, normalizeTicketType } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const tickets = await prisma.ticket.findMany({
    where: ticketVisibilityWhere(user),
    include: {
      requester: true,
      uploadedFiles: true,
      evidenceItems: true,
      approvals: true,
      journalEntries: true
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });

  return NextResponse.json({
    tickets: tickets.map((ticket) => {
      const maker = extractMakerJson(ticket.evidenceItems[0]?.extractedFacts);

      return {
        id: ticket.id,
        type: ticket.type,
        status: ticket.status,
        title: ticket.title,
        description: ticket.description ?? maker.description ?? maker.raw_text_summary ?? null,
        transactionDate: ticket.transactionDate?.toISOString().slice(0, 10) ?? maker.date ?? null,
        amount: ticket.amount ? Number(ticket.amount) : Number(maker.amount ?? 0),
        currency: ticket.currency || String(maker.currency ?? "HKD"),
        category: ticket.category ?? maker.category ?? null,
        requester: ticket.requester.name,
        fileCount: ticket.uploadedFiles.length,
        evidenceCount: ticket.evidenceItems.length,
        approvalCount: ticket.approvals.length,
        journalCount: ticket.journalEntries.length,
        createdAt: ticket.createdAt
      };
    })
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const body = await request.json();
  const { entity, requester } = await getDefaultTicketContext(user);

  const ticket = await prisma.ticket.create({
    data: {
      entityId: entity.id,
      requesterId: requester.id,
      type: normalizeTicketType(body.type),
      status: TicketStatus.DRAFT,
      title: String(body.title ?? "Untitled ticket"),
      description: body.description ? String(body.description) : null,
      transactionDate: body.transactionDate ? new Date(String(body.transactionDate)) : null,
      amount: hasValue(body.amount) ? Number(body.amount) : null,
      currency: body.currency ? String(body.currency) : "HKD",
      paymentMethod: body.paymentMethod ? String(body.paymentMethod) : null,
      paidBy: body.paidBy ? String(body.paidBy) : null,
      category: body.category ? String(body.category) : null
    }
  });

  return NextResponse.json({
    ok: true,
    message: "Ticket created.",
    affected: { ticketId: ticket.id },
    nextActions: [{ label: "Open ticket", target: "ticket", id: ticket.id }],
    ticket
  });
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

function hasValue(value: unknown) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}
