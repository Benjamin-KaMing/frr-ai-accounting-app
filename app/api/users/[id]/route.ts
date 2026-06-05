import { NextResponse } from "next/server";
import { Prisma, UserRole } from "@prisma/client";
import { hashPassword, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireRole(request, ["TECHNOLOGY_ADMIN"]);
  if (!auth.ok) {
    return NextResponse.json({ error: "Only Technology Admin can update user accounts." }, { status: 403 });
  }

  const body = await request.json();
  const data: {
    disabled?: boolean;
    email?: string;
    name?: string;
    passwordHash?: string;
    role?: UserRole;
  } = {};

  if ("disabled" in body) data.disabled = Boolean(body.disabled);
  if ("email" in body) data.email = String(body.email ?? "").trim().toLowerCase();
  if ("name" in body) data.name = String(body.name ?? "").trim();
  if ("role" in body) data.role = normalizeRole(body.role);
  if ("password" in body && String(body.password ?? "").trim()) data.passwordHash = hashPassword(String(body.password));

  if (data.email === "" || data.name === "") {
    return NextResponse.json({ error: "Name and email cannot be empty." }, { status: 400 });
  }

  try {
    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          role: true,
          disabled: true
        }
      });

      if (!existing) {
        return null;
      }

      const nextRole = data.role ?? existing.role;
      const nextDisabled = data.disabled ?? existing.disabled;
      const wouldRemoveActiveAdmin =
        existing.role === UserRole.TECHNOLOGY_ADMIN &&
        !existing.disabled &&
        (nextRole !== UserRole.TECHNOLOGY_ADMIN || nextDisabled);

      if (wouldRemoveActiveAdmin) {
        const otherActiveAdmins = await tx.user.count({
          where: {
            id: { not: existing.id },
            role: UserRole.TECHNOLOGY_ADMIN,
            disabled: false
          }
        });

        if (otherActiveAdmins === 0) {
          throw new LastAdminError();
        }
      }

      return tx.user.update({
        where: { id: params.id },
        data,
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
    });

    if (!user) {
      return NextResponse.json({ error: "User account not found." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      message: "User account updated.",
      affected: { userId: user.id },
      nextActions: [{ label: "Open Users", target: "users" }],
      user
    });
  } catch (error) {
    if (error instanceof LastAdminError) {
      return NextResponse.json({ error: "At least one active Technology Admin account must remain enabled." }, { status: 409 });
    }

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

class LastAdminError extends Error {}
