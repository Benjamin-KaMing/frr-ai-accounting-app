import { EvidenceStatus, JournalStatus, UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  if (user.role === UserRole.TECHNOLOGY_ADMIN) {
    const [entity, activeUsers, disabledUsers] = await Promise.all([
      prisma.entity.findFirst({ orderBy: { createdAt: "asc" } }),
      prisma.user.count({ where: { disabled: false } }),
      prisma.user.count({ where: { disabled: true } })
    ]);

    return NextResponse.json({
      entity: entity ? { id: entity.id, name: entity.name, sfcCeNo: entity.sfcCeNo, baseCcy: entity.baseCcy } : null,
      stats: [
        ["Active users", String(activeUsers)],
        ["Disabled users", String(disabledUsers)]
      ]
    });
  }

  const ownTicketFilter = user.role === UserRole.ORDINARY_USER ? { ticket: { requesterId: user.id } } : {};
  const ownApprovalFilter = user.role === UserRole.ORDINARY_USER ? { ticket: { requesterId: user.id } } : {};
  const ownJournalFilter = user.role === UserRole.ORDINARY_USER ? { ticket: { requesterId: user.id } } : {};

  const [entity, pendingUploads, needClarification, micApprovals, postedEntries] = await Promise.all([
    prisma.entity.findFirst({ orderBy: { createdAt: "asc" } }),
    prisma.evidenceItem.count({ where: { status: EvidenceStatus.UPLOADED, ...ownTicketFilter } }),
    prisma.evidenceItem.count({ where: { status: EvidenceStatus.NEEDS_CLARIFICATION, ...ownTicketFilter } }),
    prisma.approvalRequest.count({ where: { status: "PENDING", ...ownApprovalFilter } }),
    prisma.journalEntry.count({ where: { status: JournalStatus.POSTED, ...ownJournalFilter } })
  ]);

  return NextResponse.json({
    entity: entity ? { id: entity.id, name: entity.name, sfcCeNo: entity.sfcCeNo, baseCcy: entity.baseCcy } : null,
    stats:
      user.role === UserRole.ORDINARY_USER
        ? [
            ["My uploads waiting", String(pendingUploads)],
            ["My declarations needed", String(needClarification)],
            ["My tickets with MIC", String(micApprovals)],
            ["My posted tickets", String(postedEntries)]
          ]
        : [
            ["Pending uploads", String(pendingUploads)],
            ["Declarations needed", String(needClarification)],
            ["MIC approvals", String(micApprovals)],
            ["Posted entries", String(postedEntries)]
          ]
  });
}
