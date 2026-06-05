import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { postJournalEntry, voidDraftJournalEntry } from "@/lib/journal";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(request, ["MIC_FINANCE"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only MIC Finance can post or void journal entries." }, { status: 403 });
  }

  const body = await request.json();
  const action = String(body.action ?? "").toLowerCase();

  if (!["post", "void"].includes(action)) {
    return NextResponse.json({ error: "Action must be post or void." }, { status: 400 });
  }

  const result = await prisma.$transaction((tx) =>
    action === "post" ? postJournalEntry(tx, params.id) : voidDraftJournalEntry(tx, params.id)
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 409 });
  }

  return NextResponse.json({
    ok: true,
    message: action === "post" ? "Journal entry posted. Transactions and financial statements now include it." : "Draft journal entry voided.",
    affected: {
      journalEntryId: result.journal.id,
      transactionId: action === "post" ? `journal:${result.journal.id}` : null
    },
    nextActions:
      action === "post"
        ? [
            { label: "Open transaction", target: "transaction", id: `journal:${result.journal.id}` },
            { label: "Open financial statements", target: "financialStatements" }
          ]
        : [{ label: "Open Journal", target: "journal" }],
    journal: result.journal
  });
}
