import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const tickets = await prisma.ticket.findMany({
    include: {
      uploadedFiles: true,
      evidenceItems: true
    }
  });

  let updated = 0;

  for (const ticket of tickets) {
    const firstFile = ticket.uploadedFiles[0];
    const firstEvidence = ticket.evidenceItems[0];
    if (!firstFile || !shouldReplaceFileTitle(ticket.title, firstFile.originalName)) continue;

    const maker = extractMakerJson(firstEvidence?.extractedFacts);
    const title = buildBusinessTitle(maker, firstFile.originalName);
    if (title === ticket.title) continue;

    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { title }
    });
    updated += 1;
  }

  console.log(`Backfilled ${updated} ticket title(s).`);
}

function shouldReplaceFileTitle(title: string | null | undefined, originalName: string) {
  if (!title) return true;
  return title === originalName || title.trim().toLowerCase() === originalName.trim().toLowerCase();
}

function buildBusinessTitle(makerJson: Record<string, unknown>, fallback: string) {
  const documentType = stringOrNull(makerJson.document_type) ?? "Evidence";
  const counterparty = stringOrNull(makerJson.counterparty);
  const description = stringOrNull(makerJson.description);
  const currency = stringOrNull(makerJson.currency) ?? "HKD";
  const amount = makerJson.amount ? Number(makerJson.amount).toLocaleString() : null;
  const date = stringOrNull(makerJson.date);
  const subject = counterparty && counterparty !== "Unnamed Restaurant" ? counterparty : description;

  if (subject && amount) return `${titleCase(documentType)} - ${subject} - ${currency} ${amount}`;
  if (subject) return `${titleCase(documentType)} - ${subject}`;
  if (amount) return `${titleCase(documentType)} - ${currency} ${amount}${date ? ` - ${date}` : ""}`;
  return fallback;
}

function extractMakerJson(extractedFacts: unknown) {
  if (!extractedFacts || typeof extractedFacts !== "object") return {};
  const maker = (extractedFacts as Record<string, unknown>).maker as { message?: { content?: unknown } } | undefined;
  const content = maker?.message?.content;

  if (typeof content !== "string") return {};

  try {
    return JSON.parse(stripMarkdownFence(content)) as Record<string, string | number | null | undefined>;
  } catch {
    return {};
  }
}

function stripMarkdownFence(content: string) {
  return content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function stringOrNull(value: unknown) {
  return value ? String(value) : null;
}

function titleCase(value: string) {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
