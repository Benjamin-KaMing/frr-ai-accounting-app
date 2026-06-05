import { NextResponse } from "next/server";
import { ApprovalStatus, EvidenceStatus, TicketStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { mapTicketStatusFromEvidence } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const requester = await getCurrentUser(request);
  if (!requester) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const body = await request.json();
  const answers = normalizeAnswers(body.answers);

  const evidence = await prisma.evidenceItem.findUnique({
    where: { id: params.id },
    include: { uploadedFile: true, ticket: true, journalEntry: true }
  });

  if (!evidence) {
    return NextResponse.json({ error: "Evidence item not found" }, { status: 404 });
  }

  if (requester.role === "ORDINARY_USER" && evidence.ticket?.requesterId !== requester.id) {
    return NextResponse.json({ error: "Evidence item not found" }, { status: 404 });
  }

  if (evidence.journalEntry || evidence.status === EvidenceStatus.POSTED || evidence.ticket?.status === TicketStatus.POSTED) {
    return NextResponse.json({ error: "Posted or journaled evidence cannot be submitted again." }, { status: 409 });
  }

  if (evidence.ticket?.status === TicketStatus.APPROVED || evidence.ticket?.status === TicketStatus.REJECTED) {
    return NextResponse.json({ error: `This ticket is already ${evidence.ticket.status}. Create a correction or ask MIC Finance before resubmitting.` }, { status: 409 });
  }

  const relatedEvidence = evidence.ticketId
    ? await prisma.evidenceItem.findMany({
        where: { ticketId: evidence.ticketId },
        include: { uploadedFile: true, journalEntry: true },
        orderBy: { createdAt: "asc" }
      })
    : [evidence];

  const waitingEvidence = relatedEvidence.filter((item) => item.status === EvidenceStatus.UPLOADED || item.status === EvidenceStatus.EXTRACTING);
  if (waitingEvidence.length > 0) {
    return NextResponse.json({ error: "All evidence files must finish AI review before submitting to MIC." }, { status: 409 });
  }

  if (relatedEvidence.some((item) => item.journalEntry || item.status === EvidenceStatus.POSTED)) {
    return NextResponse.json({ error: "Posted or journaled evidence cannot be submitted again." }, { status: 409 });
  }

  const { updatedEvidence, approval } = await prisma.$transaction(async (tx) => {
    const submittedAt = new Date().toISOString();
    let updatedEvidence: unknown = evidence;
    for (const item of relatedEvidence) {
      const updated = await tx.evidenceItem.update({
        where: { id: item.id },
        data: {
          status: EvidenceStatus.READY_FOR_MIC_REVIEW,
          clarificationQuestions: {
            previous: item.clarificationQuestions,
            answers,
            submittedAt
          }
        }
      });
      if (item.id === evidence.id) updatedEvidence = updated;
    }

    if (evidence.ticketId) {
      await tx.ticket.update({
        where: { id: evidence.ticketId },
        data: { status: mapTicketStatusFromEvidence(EvidenceStatus.READY_FOR_MIC_REVIEW) }
      });
    }

    const checklist = {
      evidenceFile: evidence.uploadedFile.originalName,
      evidenceFiles: relatedEvidence.map((item) => item.uploadedFile.originalName),
      answers,
      flags: extractFlags(evidence.clarificationQuestions, evidence.extractedFacts),
      requiredChecks: [
        "Confirm evidence interpretation",
        "Confirm accounting treatment",
        "Confirm FRR impact",
        "Approve, reject, or request clarification"
      ]
    };

    const existingPendingApproval = await tx.approvalRequest.findFirst({
      where: {
        evidenceItemId: evidence.id,
        status: ApprovalStatus.PENDING
      },
      orderBy: { createdAt: "desc" }
    });

    const approval = existingPendingApproval
      ? await tx.approvalRequest.update({
          where: { id: existingPendingApproval.id },
          data: {
            requesterId: requester.id,
            ticketId: evidence.ticketId,
            checklist,
            comments: null,
            decidedAt: null,
            micFinanceId: null
          }
        })
      : await tx.approvalRequest.create({
          data: {
            evidenceItemId: evidence.id,
            ticketId: evidence.ticketId,
            requesterId: requester.id,
            status: ApprovalStatus.PENDING,
            checklist
          }
        });

    return { updatedEvidence, approval };
  });

  return NextResponse.json({
    ok: true,
    message: "Declaration submitted. MIC approval request created.",
    affected: {
      ticketId: evidence.ticketId,
      evidenceId: evidence.id,
      approvalId: approval.id
    },
    nextActions: [
      { label: "Open Approvals", target: "approvals", id: approval.id },
      ...(evidence.ticketId ? [{ label: "Open ticket", target: "ticket", id: evidence.ticketId }] : [])
    ],
    evidence: updatedEvidence,
    approval
  });
}

function extractFlags(...values: unknown[]) {
  const flags: string[] = [];

  for (const value of values) {
    collectFlags(value, flags);
  }

  return Array.from(new Set(flags)).slice(0, 8);
}

function collectFlags(value: unknown, flags: string[]) {
  if (flags.length >= 8 || !value) return;

  if (typeof value === "string") {
    if (isRiskText(value)) flags.push(value);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) collectFlags(item, flags);
    return;
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.flags)) collectFlags(record.flags, flags);

    const result = String(record.result ?? record.status ?? "").toLowerCase();
    if (result && !["pass", "passed", "ok", "approved", "valid"].includes(result)) {
      flags.push(`Checker result: ${String(record.result ?? record.status)}`);
    }

    if (record.findings) collectFlags(record.findings, flags);
    if (record.evidenceChecker) collectFlags(parseModelJson(record.evidenceChecker), flags);
    if (record.accountingChecker) collectFlags(parseModelJson(record.accountingChecker), flags);
  }
}

function parseModelJson(value: unknown) {
  if (!value || typeof value !== "object") return {};
  const content = (value as { message?: { content?: unknown } }).message?.content;
  if (typeof content !== "string") return {};

  try {
    return JSON.parse(
      content
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim()
    ) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isRiskText(value: string) {
  const text = value.toLowerCase();
  return ["invalid", "missing", "disagree", "conflict", "unclear", "risk", "cannot", "not enough", "duplicate"].some((keyword) =>
    text.includes(keyword)
  );
}

function normalizeAnswers(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((answer, index) =>
      answer && typeof answer === "object"
        ? answer
        : {
            questionId: `legacy_answer_${index + 1}`,
            answer
          }
    );
  }

  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([questionId, answer]) => ({ questionId, answer }));
  }

  return [];
}
