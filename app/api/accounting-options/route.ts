import { TicketType, UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireUser(request);
  if (!auth.ok) return NextResponse.json({ error: "Login required." }, { status: 401 });

  if (auth.user.role === UserRole.TECHNOLOGY_ADMIN) {
    return NextResponse.json({ ticketTypes: [], categories: [], currencies: [] });
  }

  const entity = await prisma.entity.findFirst({ orderBy: { createdAt: "asc" } });
  const accounts = entity
    ? await prisma.chartOfAccount.findMany({
        where: { entityId: entity.id, type: { in: ["EXPENSE", "INCOME", "ASSET", "LIABILITY"] } },
        orderBy: [{ type: "asc" }, { code: "asc" }]
      })
    : [];

  const ticketCurrencies = await prisma.ticket.findMany({
    distinct: ["currency"],
    select: { currency: true },
    orderBy: { currency: "asc" }
  });

  const currencies = Array.from(new Set([entity?.baseCcy, ...ticketCurrencies.map((ticket) => ticket.currency)].filter(Boolean)));

  return NextResponse.json({
    ticketTypes: Object.values(TicketType).map((value) => ({ value, label: formatEnumLabel(value) })),
    categories: accounts.map((account) => ({
      value: account.name,
      label: account.name,
      accountCode: account.code,
      accountType: account.type
    })),
    currencies
  });
}

function formatEnumLabel(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
