import { NextResponse } from "next/server";
import { createSessionToken, sessionCookie, userSelect, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json();
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      ...userSelect,
      passwordHash: true
    }
  });

  if (!user || user.disabled || !verifyPassword(password, user.passwordHash)) {
    return NextResponse.json({ error: "Invalid login or disabled account." }, { status: 401 });
  }

  const { passwordHash: _passwordHash, ...safeUser } = user;
  const response = NextResponse.json({ ok: true, user: safeUser });
  response.headers.set("Set-Cookie", sessionCookie(createSessionToken(user.id)));
  return response;
}
