import { AgentJobStatus } from "@prisma/client";
import { prisma } from "./db";

export type AgentJobType =
  | "evidence.extract"
  | "evidence.validate"
  | "journal.propose"
  | "frr.generate"
  | "law.check_cap571n"
  | "market_price.update";

export async function enqueueAgentJob(type: AgentJobType, payload: unknown) {
  return prisma.agentJob.create({
    data: {
      type,
      status: AgentJobStatus.PENDING,
      payload: payload as object
    }
  });
}

export async function claimNextPendingJob() {
  const job = await prisma.agentJob.findFirst({
    where: { status: AgentJobStatus.PENDING },
    orderBy: { createdAt: "asc" }
  });

  if (!job) return null;

  const claimed = await prisma.agentJob.updateMany({
    where: { id: job.id, status: AgentJobStatus.PENDING },
    data: {
      status: AgentJobStatus.RUNNING,
      attempts: { increment: 1 },
      startedAt: new Date(),
      error: null
    }
  });

  if (claimed.count === 0) return null;

  return prisma.agentJob.findUnique({ where: { id: job.id } });
}
