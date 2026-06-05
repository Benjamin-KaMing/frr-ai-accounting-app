import { TicketStatus, TicketType, type User } from "@prisma/client";
import { prisma } from "./db";

export function normalizeTicketType(value: FormDataEntryValue | string | null | undefined): TicketType {
  const type = String(value ?? "OTHER").toUpperCase();
  if (type in TicketType) return type as TicketType;
  return TicketType.OTHER;
}

type RequesterInput = Pick<User, "id" | "email" | "name" | "role">;

export async function getEntityContext() {
  const entity =
    (await prisma.entity.findFirst({ orderBy: { createdAt: "asc" } })) ??
    (await prisma.entity.create({
      data: {
        name: process.env.DEFAULT_ENTITY_NAME ?? "Licensed Corporation",
        sfcCeNo: process.env.DEFAULT_ENTITY_SFC_CE_NO ?? null,
        baseCcy: process.env.DEFAULT_ENTITY_BASE_CCY ?? "HKD"
      }
    }));

  return { entity };
}

export async function getDefaultTicketContext(requesterInput: RequesterInput) {
  const requester = await prisma.user.findUniqueOrThrow({
    where: { id: requesterInput.id }
  });

  const { entity } = await getEntityContext();

  return { entity, requester };
}

export async function getMicFinanceContext(requesterInput: RequesterInput) {
  const requester = await prisma.user.findUniqueOrThrow({
    where: { id: requesterInput.id }
  });

  const { entity } = await getEntityContext();

  return { entity, requester };
}

export function mapTicketStatusFromEvidence(status: string): TicketStatus {
  if (status === "UPLOADED") return TicketStatus.DRAFT;
  if (status === "EXTRACTING") return TicketStatus.AI_REVIEWING;
  if (status === "NEEDS_CLARIFICATION") return TicketStatus.NEEDS_CLARIFICATION;
  if (status === "READY_FOR_MIC_REVIEW") return TicketStatus.READY_FOR_MIC_REVIEW;
  if (status === "APPROVED") return TicketStatus.APPROVED;
  if (status === "REJECTED") return TicketStatus.REJECTED;
  if (status === "POSTED") return TicketStatus.POSTED;
  return TicketStatus.SUBMITTED;
}
