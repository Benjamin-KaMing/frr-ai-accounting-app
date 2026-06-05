import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const evidenceItems = await prisma.evidenceItem.findMany({
    where: { extractedFacts: { not: undefined } }
  });

  let updated = 0;

  for (const evidence of evidenceItems) {
    const maker = extractMakerJson(evidence.extractedFacts);
    if (Object.keys(maker).length === 0) continue;

    await prisma.evidenceItem.update({
      where: { id: evidence.id },
      data: {
        documentType: evidence.documentType ?? stringOrNull(maker.document_type),
        documentDate: evidence.documentDate ?? (maker.date ? new Date(String(maker.date)) : null),
        counterparty: evidence.counterparty ?? stringOrNull(maker.counterparty),
        currency: evidence.currency ?? stringOrNull(maker.currency),
        amount: evidence.amount ?? (maker.amount ? Number(maker.amount) : null)
      }
    });

    if (evidence.ticketId) {
      await prisma.ticket.update({
        where: { id: evidence.ticketId },
        data: {
          transactionDate: maker.date ? new Date(String(maker.date)) : undefined,
          amount: maker.amount ? Number(maker.amount) : undefined,
          currency: stringOrNull(maker.currency) ?? undefined,
          category: stringOrNull(maker.category) ?? undefined,
          description: stringOrNull(maker.description ?? maker.raw_text_summary) ?? undefined
        }
      });
    }

    updated += 1;
  }

  console.log(`Backfilled extracted fields for ${updated} evidence item(s).`);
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

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
