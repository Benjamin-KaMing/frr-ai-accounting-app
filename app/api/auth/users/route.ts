import { NextResponse } from "next/server";
import { canManageUsers, requireUser, userSelect } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: 401 });
  if (!canManageUsers(auth.user)) {
    return NextResponse.json({ error: "Only Technology Admin can list user accounts." }, { status: 403 });
  }

  const users = await prisma.user.findMany({
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: userSelect
  });

  return NextResponse.json({ users });
}
