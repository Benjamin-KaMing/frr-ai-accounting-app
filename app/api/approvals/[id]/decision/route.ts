import { NextResponse } from "next/server";
import { decideApproval, type ApprovalDecisionAction } from "@/lib/approval-service";
import { requireRole } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can make approval decisions." }, { status: 403 });
  }

  const body = await request.json();
  const action = String(body.action ?? "");
  const comments = body.comments ? String(body.comments) : null;

  if (!isApprovalDecisionAction(action)) {
    return NextResponse.json({ error: "Invalid approval action" }, { status: 400 });
  }

  const result = await decideApproval({ action, approvalId: params.id, comments, micFinanceId: auth.user.id });
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 409 });
  return NextResponse.json({
    ok: true,
    message: result.message,
    affected: result.affected,
    nextActions: result.nextActions,
    approval: result.approval
  });
}

function isApprovalDecisionAction(action: string): action is ApprovalDecisionAction {
  return action === "approve" || action === "reject" || action === "clarification";
}
