import { ApprovalStatus, EvidenceStatus, TicketStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

export type ApprovalDecisionAction = "approve" | "reject" | "clarification";

export async function decideApproval({
  action,
  approvalId,
  comments,
  micFinanceId
}: {
  action: ApprovalDecisionAction;
  approvalId: string;
  comments?: string | null;
  micFinanceId?: string;
}) {
  const nextApprovalStatus = mapApprovalStatus(action);

  return prisma.$transaction(async (tx) => {
    const approval = await tx.approvalRequest.findUnique({
      where: { id: approvalId },
      include: { evidenceItem: true }
    });

    if (!approval) {
      return { ok: false as const, message: `Approval ${approvalId} was not found.` };
    }

    if (approval.status !== ApprovalStatus.PENDING) {
      return {
        ok: false as const,
        message: `Approval ${approvalId} is already ${approval.status}; only pending approvals can be decided.`
      };
    }

    const updatedApproval = await tx.approvalRequest.update({
      where: { id: approvalId },
      data: {
        status: nextApprovalStatus,
        comments,
        micFinanceId,
        decidedAt: new Date()
      }
    });

    await tx.evidenceItem.update({
      where: { id: approval.evidenceItemId },
      data: { status: mapEvidenceStatus(nextApprovalStatus) }
    });

    const ticketId = approval.ticketId ?? approval.evidenceItem.ticketId;
    if (ticketId) {
      await tx.ticket.update({
        where: { id: ticketId },
        data: { status: mapTicketStatus(nextApprovalStatus) }
      });
    }

    return {
      ok: true as const,
      approval: updatedApproval,
      message: `Approval ${updatedApproval.id} is now ${updatedApproval.status}.`,
      affected: {
        approvalId: updatedApproval.id,
        evidenceId: approval.evidenceItemId,
        ticketId
      },
      nextActions:
        nextApprovalStatus === ApprovalStatus.APPROVED
          ? [
              ...(ticketId ? [{ label: "Open ticket", target: "ticket", id: ticketId }] : []),
              { label: "Generate journal", target: "journal" }
            ]
          : ticketId
            ? [{ label: "Open ticket", target: "ticket", id: ticketId }]
            : []
    };
  });
}

function mapApprovalStatus(action: ApprovalDecisionAction) {
  if (action === "approve") return ApprovalStatus.APPROVED;
  if (action === "reject") return ApprovalStatus.REJECTED;
  return ApprovalStatus.CLARIFICATION_REQUESTED;
}

function mapEvidenceStatus(status: ApprovalStatus) {
  if (status === ApprovalStatus.APPROVED) return EvidenceStatus.APPROVED;
  if (status === ApprovalStatus.REJECTED) return EvidenceStatus.REJECTED;
  return EvidenceStatus.NEEDS_CLARIFICATION;
}

function mapTicketStatus(status: ApprovalStatus) {
  if (status === ApprovalStatus.APPROVED) return TicketStatus.APPROVED;
  if (status === ApprovalStatus.REJECTED) return TicketStatus.REJECTED;
  return TicketStatus.NEEDS_CLARIFICATION;
}
