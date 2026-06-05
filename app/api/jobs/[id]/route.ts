import { NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const job = await prisma.agentJob.findUnique({
    where: { id: params.id }
  });

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const payload = job.payload as { evidenceItemId?: string };
  const evidence = payload.evidenceItemId
    ? await prisma.evidenceItem.findUnique({
        where: { id: payload.evidenceItemId },
        include: {
          uploadedFile: true,
          ticket: true,
          agentRuns: {
            orderBy: { createdAt: "desc" }
          }
        }
      })
    : null;

  if (user.role === UserRole.TECHNOLOGY_ADMIN) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (user.role === UserRole.ORDINARY_USER && evidence?.ticket?.requesterId !== user.id) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json({
    job,
    evidence,
    summary: createJobSummary(job.result)
  });
}

function createJobSummary(result: unknown) {
  if (!result || typeof result !== "object") return null;

  const data = result as Record<string, unknown>;

  return {
    maker: extractMessageContent(data.evidenceInterpreter ?? data.maker),
    checkerOne: extractMessageContent(data.evidenceChecker ?? data.checkerOne),
    checkerTwo: extractMessageContent(data.accountingChecker ?? data.checkerTwo),
    accountingTreatment: extractMessageContent(data.accountingTreatment)
  };
}

function extractMessageContent(value: unknown) {
  if (!value || typeof value !== "object") return null;

  const data = value as { message?: { content?: unknown } };
  const content = data.message?.content;

  if (typeof content !== "string") return null;
  return stripMarkdownFence(content);
}

function stripMarkdownFence(content: string) {
  return content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}
