import { NextResponse } from "next/server";
import { Prisma, UserRole } from "@prisma/client";
import { hashPassword, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireRole(request, ["TECHNOLOGY_ADMIN"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only Technology Admin can view user accounts." }, { status: 403 });
  }

  const users = await prisma.user.findMany({
    orderBy: [{ disabled: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      disabled: true,
      createdAt: true,
      updatedAt: true
    }
  });

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const auth = await requireRole(request, ["TECHNOLOGY_ADMIN"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only Technology Admin can create user accounts." }, { status: 403 });
  }

  const body = await request.json();
  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  const password = String(body.password ?? "").trim();
  const role = normalizeRole(body.role);

  if (!email || !name || !password) {
    return NextResponse.json({ error: "Name, email, and password are required." }, { status: 400 });
  }

  try {
    const user = await prisma.user.create({
      data: {
        email,
        name,
        role,
        disabled: false,
        passwordHash: hashPassword(password)
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        disabled: true,
        createdAt: true,
        updatedAt: true
      }
    });

    return NextResponse.json({
      ok: true,
      message: "User account created.",
      affected: { userId: user.id },
      nextActions: [{ label: "Open Users", target: "users" }],
      user
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "A user with this email already exists." }, { status: 409 });
    }
    throw error;
  }
}

function normalizeRole(value: unknown) {
  const role = String(value ?? "ORDINARY_USER");
  if (role in UserRole) return role as UserRole;
  return UserRole.ORDINARY_USER;
}
