import { NextResponse } from "next/server";
import { executeAssistantAction, parseAssistantAction } from "@/lib/assistant-actions";
import { buildAssistantContext } from "@/lib/assistant-context";
import { getCurrentUser } from "@/lib/auth";
import { callOllamaChat } from "@/lib/ollama";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const body = await request.json();
  const message = String(body.message ?? "").trim();

  if (!message) {
    return NextResponse.json({ error: "Missing message" }, { status: 400 });
  }

  const context = await buildAssistantContext(user);
  const action = parseAssistantAction(message);

  if (action) {
    const result = await executeAssistantAction(action, user);
    const freshContext = await buildAssistantContext(user);
    return NextResponse.json({
      reply: result.message,
      action: result,
      context: freshContext
    });
  }

  const reply = await answerWithContext(message, context);
  return NextResponse.json({ reply, context });
}

async function answerWithContext(message: string, context: Awaited<ReturnType<typeof buildAssistantContext>>) {
  const system = [
    "You are the AI finance assistant inside an internal accounting workflow app.",
    "Answer using only the provided database context.",
    "Never reveal records outside the provided context.",
    "Be concise and practical.",
    context.currentUser.role === "MIC_FINANCE"
      ? "If the user wants to change approval data, explain the explicit commands available: /approve <approvalId>, /reject <approvalId>, /clarify <approvalId>."
      : "This user cannot approve, reject, clarify, post journals, or view company-wide finance data.",
    "Do not claim that financial statements are ready; this project is still before FS generation."
  ].join(" ");

  try {
    const response = await callOllamaChat({
      model: process.env.OLLAMA_CHAT_MODEL ?? process.env.OLLAMA_MAKER_MODEL ?? "ollama/kimi-k2.5:cloud",
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: JSON.stringify({
            userQuestion: message,
            databaseContext: context
          })
        }
      ]
    });

    const content =
      response && typeof response === "object"
        ? ((response as { message?: { content?: unknown } }).message?.content as string | undefined)
        : undefined;

    return content?.trim() || fallbackAnswer(message, context);
  } catch (error) {
    return `${fallbackAnswer(message, context)}\n\nLLM call failed, so I answered from the database snapshot only.`;
  }
}

function fallbackAnswer(message: string, context: Awaited<ReturnType<typeof buildAssistantContext>>) {
  const lower = message.toLowerCase();

  if (lower.includes("approval") || lower.includes("mic")) {
    if (context.pendingApprovals.length === 0) return "There are no pending MIC approvals.";
    return [
      `There are ${context.pendingApprovals.length} pending MIC approval(s).`,
      ...context.pendingApprovals.map((approval) => `- ${approval.title}: ${approval.status}, approvalId ${approval.id}`)
    ].join("\n");
  }

  if (lower.includes("ticket")) {
    return [
      `There are ${context.recentTickets.length} recent ticket(s) in the current view.`,
      ...context.recentTickets.map((ticket) => `- ${ticket.title}: ${ticket.status}, ${ticket.currency} ${ticket.amount ?? 0}`)
    ].join("\n");
  }

  if (lower.includes("transaction") || lower.includes("receipt")) {
    return [
      `I found ${context.recentTransactions.length} recent evidence-backed transaction(s).`,
      ...context.recentTransactions.map(
        (row) => `- ${row.title}: ${row.status}, ${row.currency} ${row.amount}, approval ${row.approvalStatus ?? "none"}`
      )
    ].join("\n");
  }

  return [
    "I can read the current database state for tickets, transactions, and MIC approvals.",
    `Ticket counts: ${context.ticketCounts.map((item) => `${item.status} ${item.count}`).join(", ") || "none"}.`,
    context.currentUser.role === "MIC_FINANCE"
      ? "For actions, use explicit commands: /approve <approvalId>, /reject <approvalId>, /clarify <approvalId>."
      : "For this login, I can only answer from the records visible to this user."
  ].join("\n");
}
