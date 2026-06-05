import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const files = await prisma.uploadedFile.findMany({
    where: { sha256: null }
  });

  let updated = 0;
  let skipped = 0;

  for (const file of files) {
    try {
      const bytes = await readFile(file.storagePath);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      await prisma.uploadedFile.update({
        where: { id: file.id },
        data: { sha256 }
      });
      updated += 1;
    } catch {
      skipped += 1;
    }
  }

  console.log(`Backfilled ${updated} file hash(es); skipped ${skipped}.`);
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
