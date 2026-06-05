import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { UserRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser(request);
  if (!user) return NextResponse.json({ error: "Login required." }, { status: 401 });

  const file = await prisma.uploadedFile.findUnique({
    where: { id: params.id },
    include: { ticket: true }
  });

  if (!file) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  if (user.role === UserRole.TECHNOLOGY_ADMIN) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  if (user.role === UserRole.ORDINARY_USER && file.uploadedById !== user.id && file.ticket?.requesterId !== user.id) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  try {
    const bytes = await readFile(file.storagePath);
    const safeName = path.basename(file.originalName).replace(/"/g, "");

    return new NextResponse(bytes, {
      headers: {
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Content-Length": String(bytes.byteLength),
        "Content-Type": file.mimeType || "application/octet-stream",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return NextResponse.json({ error: "Stored file is missing." }, { status: 404 });
  }
}
