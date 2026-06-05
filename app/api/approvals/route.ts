import { NextResponse } from "next/server";
import { ApprovalStatus } from "@prisma/client";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view approvals." }, { status: 403 });

  const approvals = await prisma.approvalRequest.findMany({
    where: {
      status: ApprovalStatus.PENDING
    },
    include: {
      evidenceItem: {
        include: { uploadedFile: true, ticket: true }
      }
    },
    orderBy: { createdAt: "desc" },
    take: 50
  });

  return NextResponse.json({
    approvals: approvals.map((approval) => ({
      id: approval.id,
      ticketId: approval.ticketId,
      title: approval.evidenceItem.ticket?.title ?? approval.evidenceItem.uploadedFile.originalName,
      status: approval.status,
      risk: summarizeChecklist(approval.checklist),
      tone: hasFlags(approval.checklist) ? "risk" : approval.status === "APPROVED" ? "ok" : approval.status === "REJECTED" ? "risk" : "warn"
    }))
  });
}

function summarizeChecklist(checklist: unknown) {
  if (!checklist || typeof checklist !== "object") return "MIC Finance review required";

  const data = checklist as { requiredChecks?: unknown; answers?: unknown; flags?: unknown };
  if (Array.isArray(data.flags) && data.flags.length > 0) {
    return `AI flagged: ${data.flags.slice(0, 2).join("; ")}`;
  }

  if (Array.isArray(data.answers) && data.answers.length > 0) {
    return "User confirmed extracted facts; review before booking";
  }

  if (Array.isArray(data.requiredChecks)) {
    return data.requiredChecks.slice(0, 2).join("; ");
  }

  return "MIC Finance review required";
}

function hasFlags(checklist: unknown) {
  return Boolean(
    checklist &&
      typeof checklist === "object" &&
      Array.isArray((checklist as { flags?: unknown }).flags) &&
      ((checklist as { flags?: unknown[] }).flags ?? []).length > 0
  );
}
