import { NextResponse } from "next/server";
import { ApprovalStatus, EvidenceStatus, TicketStatus } from "@prisma/client";
import { ensureUserCanReadTicket, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });
  if (!(await ensureUserCanReadTicket(user, params.id))) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

  const ticket = await prisma.ticket.findUnique({
    where: { id: params.id },
    include: {
      requester: true,
      uploadedFiles: true,
      evidenceItems: {
        include: {
          uploadedFile: true,
          agentRuns: {
            orderBy: { createdAt: "desc" }
          },
          approvals: true,
          journalEntry: true
        }
      },
      approvals: true,
      journalEntries: {
        include: { lines: { include: { account: true } } }
      }
    }
  });

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  return NextResponse.json({ ticket });
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });
  if (!(await ensureUserCanReadTicket(user, params.id))) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

  const body = await request.json();
  const action = String(body.action ?? "").toLowerCase();

  if (action !== "cancel") {
    return NextResponse.json({ error: "Unsupported ticket action" }, { status: 400 });
  }

  const ticket = await prisma.ticket.findUnique({
    where: { id: params.id },
    include: {
      approvals: true,
      journalEntries: true
    }
  });

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const hasApprovedApproval = ticket.approvals.some((approval) => approval.status === ApprovalStatus.APPROVED);
  if (ticket.status === TicketStatus.APPROVED || ticket.status === TicketStatus.POSTED || hasApprovedApproval || ticket.journalEntries.length > 0) {
    return NextResponse.json({ error: "Approved, posted, or journaled tickets cannot be cancelled. MIC Finance should reject, void, or adjust them instead." }, { status: 409 });
  }

  await prisma.$transaction([
    prisma.approvalRequest.updateMany({
      where: { ticketId: ticket.id, status: { in: [ApprovalStatus.PENDING, ApprovalStatus.CLARIFICATION_REQUESTED] } },
      data: { status: ApprovalStatus.REJECTED, comments: "Cancelled by user before MIC approval.", decidedAt: new Date() }
    }),
    prisma.evidenceItem.updateMany({
      where: { ticketId: ticket.id },
      data: { status: EvidenceStatus.REJECTED }
    }),
    prisma.ticket.update({
      where: { id: ticket.id },
      data: { status: TicketStatus.REJECTED }
    })
  ]);

  return NextResponse.json({
    ok: true,
    message: "Ticket cancelled. Pending approvals and evidence were rejected.",
    affected: { ticketId: ticket.id },
    nextActions: [{ label: "Open Tickets", target: "ticket", id: ticket.id }]
  });
}
