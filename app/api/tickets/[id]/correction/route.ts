import { AgentJobStatus, ApprovalStatus, EvidenceStatus, TicketStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { ensureUserCanReadTicket, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { mapTicketStatusFromEvidence } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });
  if (!(await ensureUserCanReadTicket(user, params.id))) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

  const body = await request.json();
  const field = normalizeText(body.field, "Other");
  const correctValue = normalizeText(body.correctValue, "");
  const reason = normalizeText(body.reason, "");

  if (!correctValue || !reason) {
    return NextResponse.json({ error: "Correct value and reason are required." }, { status: 400 });
  }

  const ticket = await prisma.ticket.findUnique({
    where: { id: params.id },
    include: {
      approvals: true,
      evidenceItems: {
        orderBy: { createdAt: "asc" },
        take: 1
      },
      journalEntries: true
    }
  });

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  }

  if (ticket.status === TicketStatus.APPROVED || ticket.status === TicketStatus.POSTED || ticket.journalEntries.length > 0) {
    return NextResponse.json({ error: "Approved, posted, or journaled tickets cannot be corrected by the requester. Ask MIC Finance to reject, void, or create an adjustment." }, { status: 409 });
  }

  const evidence = ticket.evidenceItems[0];
  if (!evidence) {
    return NextResponse.json({ error: "This ticket has no evidence item to re-check yet." }, { status: 409 });
  }

  const correction = {
    type: "USER_CORRECTION",
    field,
    correctValue,
    reason,
    submittedAt: new Date().toISOString()
  };

  const previousContext = normalizeClarificationContext(evidence.clarificationQuestions);
  const { updatedEvidence, job } = await prisma.$transaction(async (tx) => {
    const updatedEvidence = await tx.evidenceItem.update({
      where: { id: evidence.id },
      data: {
        status: EvidenceStatus.UPLOADED,
        clarificationQuestions: {
          ...previousContext,
          corrections: [...previousContext.corrections, correction]
        }
      }
    });

    await tx.approvalRequest.updateMany({
      where: {
        ticketId: ticket.id,
        status: ApprovalStatus.PENDING
      },
      data: {
        status: ApprovalStatus.CLARIFICATION_REQUESTED,
        comments: "User submitted a correction; previous pending MIC review was superseded.",
        decidedAt: new Date()
      }
    });

    await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        status: mapTicketStatusFromEvidence(EvidenceStatus.UPLOADED)
      }
    });

    const job = await tx.agentJob.create({
      data: {
        type: "evidence.extract",
        status: AgentJobStatus.PENDING,
        payload: {
          evidenceItemId: evidence.id,
          ticketId: ticket.id,
          userCorrection: correction
        }
      }
    });

    return { updatedEvidence, job };
  });

  return NextResponse.json({
    ok: true,
    message: "Correction saved. AI re-check job queued.",
    affected: {
      ticketId: ticket.id,
      evidenceId: updatedEvidence.id,
      agentJobId: job.id
    },
    nextActions: [
      { label: "Open ticket", target: "ticket", id: ticket.id },
      { label: "Open Dashboard", target: "dashboard" }
    ],
    evidence: updatedEvidence,
    job
  });
}

function normalizeClarificationContext(value: unknown) {
  const record = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const corrections = Array.isArray(record.corrections) ? record.corrections : [];
  return { ...record, corrections };
}

function normalizeText(value: unknown, fallback: string) {
  const text = String(value ?? "").trim();
  return text || fallback;
}
