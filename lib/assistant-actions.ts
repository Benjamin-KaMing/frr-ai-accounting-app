import { UserRole, type User } from "@prisma/client";
import { decideApproval } from "@/lib/approval-service";

type AssistantAction =
  | { type: "approve"; approvalId: string }
  | { type: "reject"; approvalId: string }
  | { type: "clarification"; approvalId: string }
  | null;

export function parseAssistantAction(message: string): AssistantAction {
  const trimmed = message.trim();
  const match = trimmed.match(/^\/(approve|reject|clarify)\s+([0-9a-f-]{36})$/i);
  if (!match) return null;

  const command = match[1].toLowerCase();
  const approvalId = match[2];

  if (command === "approve") return { type: "approve", approvalId };
  if (command === "reject") return { type: "reject", approvalId };
  return { type: "clarification", approvalId };
}

export async function executeAssistantAction(action: Exclude<AssistantAction, null>, user: Pick<User, "id" | "role">) {
  if (user.role !== UserRole.MIC_FINANCE) {
    return { ok: false, message: "Only MIC Finance can run approval actions from AI chat." };
  }

  const result = await decideApproval({
    action: action.type,
    approvalId: action.approvalId,
    comments: `Updated by AI chat command: /${action.type}`,
    micFinanceId: user.id
  });

  return result.ok
    ? { ok: true, message: `Action completed. ${result.message}` }
    : { ok: false, message: result.message };
}
