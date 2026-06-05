import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) return NextResponse.json({ error: "Only MIC Finance can view approvals." }, { status: 403 });

  const approval = await prisma.approvalRequest.findUnique({
    where: { id: params.id },
    include: {
      requester: true,
      micFinance: true,
      ticket: {
        include: {
          uploadedFiles: true
        }
      },
      evidenceItem: {
        include: {
          uploadedFile: true,
          agentRuns: {
            orderBy: { createdAt: "desc" }
          },
          journalEntry: true
        }
      }
    }
  });

  if (!approval) {
    return NextResponse.json({ error: "Approval not found" }, { status: 404 });
  }

  return NextResponse.json({ approval });
}
