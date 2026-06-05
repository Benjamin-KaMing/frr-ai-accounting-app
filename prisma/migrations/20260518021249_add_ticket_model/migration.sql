-- CreateEnum
CREATE TYPE "TicketType" AS ENUM ('EXPENSE_CLAIM', 'SUPPLIER_INVOICE', 'BANK_TRANSACTION', 'OTHER');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'AI_REVIEWING', 'NEEDS_CLARIFICATION', 'READY_FOR_MIC_REVIEW', 'APPROVED', 'REJECTED', 'POSTED');

-- AlterTable
ALTER TABLE "ApprovalRequest" ADD COLUMN     "ticketId" TEXT;

-- AlterTable
ALTER TABLE "EvidenceItem" ADD COLUMN     "ticketId" TEXT;

-- AlterTable
ALTER TABLE "JournalEntry" ADD COLUMN     "ticketId" TEXT;

-- AlterTable
ALTER TABLE "UploadedFile" ADD COLUMN     "ticketId" TEXT;

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "type" "TicketType" NOT NULL,
    "status" "TicketStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "transactionDate" TIMESTAMP(3),
    "amount" DECIMAL(18,2),
    "currency" TEXT NOT NULL DEFAULT 'HKD',
    "paymentMethod" TEXT,
    "paidBy" TEXT,
    "category" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadedFile" ADD CONSTRAINT "UploadedFile_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceItem" ADD CONSTRAINT "EvidenceItem_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;
