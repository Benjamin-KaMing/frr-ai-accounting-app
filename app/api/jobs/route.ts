import { NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });
  if (user.role === UserRole.TECHNOLOGY_ADMIN) return NextResponse.json({ jobs: [] });

  const jobs = await prisma.agentJob.findMany({
    orderBy: { createdAt: "desc" },
    take: user.role === UserRole.MIC_FINANCE ? 25 : 100
  });

  if (user.role === UserRole.MIC_FINANCE) {
    return NextResponse.json({ jobs });
  }

  const evidenceIds = jobs.map((job) => (job.payload as { evidenceItemId?: string }).evidenceItemId).filter((id): id is string => Boolean(id));
  const ownedEvidence = await prisma.evidenceItem.findMany({
    where: {
      id: { in: evidenceIds },
      ticket: { requesterId: user.id }
    },
    select: { id: true }
  });
  const ownedEvidenceIds = new Set(ownedEvidence.map((evidence) => evidence.id));

  return NextResponse.json({
    jobs: jobs.filter((job) => {
      const evidenceItemId = (job.payload as { evidenceItemId?: string }).evidenceItemId;
      return evidenceItemId ? ownedEvidenceIds.has(evidenceItemId) : false;
    }).slice(0, 25)
  });
}
