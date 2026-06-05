import {
  ApprovalStatus,
  EvidenceStatus,
  PrismaClient,
  TicketStatus,
  TicketType,
  UserRole
} from "@prisma/client";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const prisma = new PrismaClient();

async function main() {
  await resetDatabase();

  const entity = await prisma.entity.create({
    data: {
      id: "demo-entity",
      name: "Licensed Corporation Demo",
      sfcCeNo: "ABC123",
      baseCcy: "HKD"
    }
  });

  const ordinaryUser = await prisma.user.create({
    data: {
      email: "ordinary.user@example.local",
      name: "Ordinary User",
      role: UserRole.ORDINARY_USER,
      passwordHash: hashPassword("ordinary123")
    }
  });

  const micFinance = await prisma.user.create({
    data: {
      email: "mic.finance@example.local",
      name: "MIC Finance",
      role: UserRole.MIC_FINANCE,
      passwordHash: hashPassword("mic123")
    }
  });

  await prisma.user.create({
    data: {
      email: "admin@example.local",
      name: "Technology Admin",
      role: UserRole.TECHNOLOGY_ADMIN,
      passwordHash: hashPassword("admin123")
    }
  });

  await seedAccounts(entity.id);
  await seedDemoFiles();

  for (let index = 0; index < 5; index += 1) {
    await createDraftTicket(entity.id, ordinaryUser.id, index);
    await createNeedsClarificationTicket(entity.id, ordinaryUser.id, index);
    await createPendingApprovalTicket(entity.id, ordinaryUser.id, index);
    await createApprovedTransaction(entity.id, ordinaryUser.id, index);
    await createManagerDirectEntry(entity.id, micFinance.id, index);
  }

  await seedRuleAndSnapshots(entity.id, micFinance.id);

  console.log("Seeded clean test data: 5 draft, 5 clarification, 5 pending MIC, 5 approved, 5 manager direct.");
}

function hashPassword(password: string) {
  return createHash("sha256").update(`frr-demo:${password}`).digest("hex");
}

async function resetDatabase() {
  await prisma.journalEntryLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.approvalRequest.deleteMany();
  await prisma.llmRun.deleteMany();
  await prisma.agentJob.deleteMany();
  await prisma.evidenceItem.deleteMany();
  await prisma.uploadedFile.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.frrSnapshot.deleteMany();
  await prisma.frrRuleVersion.deleteMany();
  await prisma.marketPrice.deleteMany();
  await prisma.chartOfAccount.deleteMany();
  await prisma.entity.deleteMany();
  await prisma.user.deleteMany();
}

async function seedAccounts(entityId: string) {
  const accounts = [
    ["1000", "Bank", "ASSET"],
    ["1100", "Client receivables", "ASSET"],
    ["1200", "Listed securities", "ASSET"],
    ["2000", "Accounts payable", "LIABILITY"],
    ["3000", "Share capital", "EQUITY"],
    ["4000", "Revenue", "INCOME"],
    ["5000", "Professional fees expense", "EXPENSE"],
    ["5100", "Travel expense", "EXPENSE"],
    ["5200", "Software expense", "EXPENSE"],
    ["5300", "Bank charges", "EXPENSE"]
  ];

  for (const [code, name, type] of accounts) {
    await prisma.chartOfAccount.create({
      data: { entityId, code, name, type }
    });
  }
}

async function createDraftTicket(entityId: string, ordinaryUserId: string, index: number) {
  const examples = [
    ["taxi reimbursement", "Travel", 96, "Personal card"],
    ["courier delivery fee", "Courier", 145, "Cash"],
    ["client coffee claim", "Entertainment", 88, "Personal card"],
    ["office stationery claim", "Office supplies", 230, "Personal card"],
    ["MTR travel claim", "Travel", 42, "Octopus"]
  ];
  const [name, category, amount, paymentMethod] = examples[index];

  await prisma.ticket.create({
    data: {
      id: `demo-ticket-draft-${index + 1}`,
      entityId,
      requesterId: ordinaryUserId,
      type: TicketType.EXPENSE_CLAIM,
      status: TicketStatus.DRAFT,
      title: `Draft ${name}`,
      description: "Ordinary user started a claim but has not uploaded evidence yet.",
      transactionDate: new Date(`2026-05-${String(index + 1).padStart(2, "0")}`),
      amount: Number(amount),
      currency: "HKD",
      paymentMethod: String(paymentMethod),
      paidBy: "Ordinary User",
      category: String(category)
    }
  });
}

async function createNeedsClarificationTicket(entityId: string, ordinaryUserId: string, index: number) {
  const examples = [
    {
      title: "Client lunch receipt needs purpose",
      counterparty: "Central Bistro",
      amount: 680.5,
      category: "Entertainment",
      question: "Who attended the lunch?",
      item: "Lunch set"
    },
    {
      title: "Hotel deposit needs business reason",
      counterparty: "Harbour Hotel",
      amount: 1200,
      category: "Travel",
      question: "Which business trip does this relate to?",
      item: "Room deposit"
    },
    {
      title: "Card receipt missing vendor name",
      counterparty: "Unknown merchant",
      amount: 350,
      category: "Unclassified",
      question: "What is the vendor name?",
      item: "Card payment"
    },
    {
      title: "Training receipt needs attendee confirmation",
      counterparty: "Finance Training Centre",
      amount: 1800,
      category: "Training",
      question: "Who attended the training?",
      item: "Training fee"
    },
    {
      title: "Meal receipt may be personal",
      counterparty: "Causeway Cafe",
      amount: 210,
      category: "Entertainment",
      question: "Was this meal business-related?",
      item: "Meal"
    }
  ];
  const example = examples[index];

  const ticket = await prisma.ticket.create({
    data: {
      id: `demo-ticket-needs-clarification-${index + 1}`,
      entityId,
      requesterId: ordinaryUserId,
      type: TicketType.EXPENSE_CLAIM,
      status: TicketStatus.NEEDS_CLARIFICATION,
      title: example.title,
      description: "Evidence is readable, but key business context is missing.",
      transactionDate: new Date(`2026-05-${String(index + 6).padStart(2, "0")}`),
      amount: example.amount,
      currency: "HKD",
      paymentMethod: "Personal card",
      paidBy: "Ordinary User",
      category: example.category
    }
  });

  const uploadedFile = await prisma.uploadedFile.create({
    data: {
      entityId,
      ticketId: ticket.id,
      uploadedById: ordinaryUserId,
      originalName: `clarification-evidence-${index + 1}.png`,
      mimeType: "image/png",
      sizeBytes: 248104 + index * 1000,
      storagePath: demoUploadPath(`clarification-evidence-${index + 1}.png`),
      sha256: `demo-clarification-evidence-${index + 1}`
    }
  });

  await prisma.evidenceItem.create({
    data: {
      entityId,
      ticketId: ticket.id,
      uploadedFileId: uploadedFile.id,
      status: EvidenceStatus.NEEDS_CLARIFICATION,
      documentType: "receipt",
      documentDate: new Date(`2026-05-${String(index + 6).padStart(2, "0")}`),
      counterparty: example.counterparty,
      currency: "HKD",
      amount: example.amount,
      extractedFacts: {
        maker: modelJson({
          document_type: "receipt",
          date: `2026-05-${String(index + 6).padStart(2, "0")}`,
          amount: example.amount,
          currency: "HKD",
          counterparty: example.counterparty,
          description: example.title,
          category: example.category,
          line_items: [
            { name: example.item, amount: example.amount, currency: "HKD" }
          ],
          raw_text_summary: `${example.counterparty} receipt for HKD ${example.amount}.`,
          structured_questions: buildMealQuestions(example.question),
          questions_for_user: buildMealQuestions(example.question)
        }),
        checkerOne: modelJson({ finding: "Business purpose is missing; request clarification before MIC review." }),
        checkerTwo: modelJson({ finding: "Evidence amount is readable, but accounting treatment needs user context." })
      },
      clarificationQuestions: {
        questions: buildMealQuestions(example.question)
      }
    }
  });
}

function buildMealQuestions(primaryQuestion: string) {
  return [
    {
      id: "business_purpose",
      question: "What was the business purpose of this expense?",
      type: "multiple_choice",
      required: true,
      options: ["Client meeting", "Staff welfare", "Internal team meeting", "Personal expense", "Other"]
    },
    {
      id: "primary_clarification",
      question: primaryQuestion,
      type: "open_text",
      required: true,
      placeholder: "Please provide the missing detail"
    },
    {
      id: "client_or_external_party",
      question: "Who was the client or external party involved?",
      type: "open_text",
      required: false,
      placeholder: "e.g. Mr. CHAN Tai Man"
    }
  ];
}

async function createPendingApprovalTicket(entityId: string, ordinaryUserId: string, index: number) {
  const examples = [
    ["Accounting software invoice", "Cloud Ledger Limited", "Software", 2400, "Accounting workflow subscription"],
    ["Legal consultation invoice", "Harbour Legal LLP", "Professional fees", 6000, "Regulatory consultation"],
    ["Audit preparation invoice", "Bright Audit Services", "Professional fees", 8500, "Audit preparation support"],
    ["Market data terminal invoice", "Market Data HK Limited", "Software", 3200, "Market data subscription"],
    ["Cybersecurity review invoice", "SecureWorks Advisory", "Professional fees", 4800, "Security review"]
  ];
  const [title, counterparty, category, amount, lineItem] = examples[index];

  const ticket = await prisma.ticket.create({
    data: {
      id: `demo-ticket-pending-mic-${index + 1}`,
      entityId,
      requesterId: ordinaryUserId,
      type: TicketType.SUPPLIER_INVOICE,
      status: TicketStatus.READY_FOR_MIC_REVIEW,
      title: String(title),
      description: "Supplier invoice ready for MIC Finance decision.",
      transactionDate: new Date(`2026-05-${String(index + 10).padStart(2, "0")}`),
      amount: Number(amount),
      currency: "HKD",
      paymentMethod: "Bank transfer",
      paidBy: "Company",
      category: String(category)
    }
  });

  const uploadedFile = await prisma.uploadedFile.create({
    data: {
      entityId,
      ticketId: ticket.id,
      uploadedById: ordinaryUserId,
      originalName: `pending-mic-invoice-${index + 1}.pdf`,
      mimeType: "application/pdf",
      sizeBytes: 181200 + index * 1200,
      storagePath: demoUploadPath(`pending-mic-invoice-${index + 1}.pdf`),
      sha256: `demo-pending-mic-invoice-${index + 1}`
    }
  });

  const evidence = await prisma.evidenceItem.create({
    data: {
      entityId,
      ticketId: ticket.id,
      uploadedFileId: uploadedFile.id,
      status: EvidenceStatus.READY_FOR_MIC_REVIEW,
      documentType: "invoice",
      documentDate: new Date(`2026-05-${String(index + 10).padStart(2, "0")}`),
      counterparty: String(counterparty),
      currency: "HKD",
      amount: Number(amount),
      extractedFacts: {
        maker: modelJson({
          document_type: "invoice",
          date: `2026-05-${String(index + 10).padStart(2, "0")}`,
          amount: Number(amount),
          currency: "HKD",
          counterparty: String(counterparty),
          description: String(title),
          category: String(category),
          line_items: [{ name: String(lineItem), amount: Number(amount), currency: "HKD" }],
          raw_text_summary: `Invoice from ${counterparty} for HKD ${Number(amount).toLocaleString()}.`
        }),
        checkerOne: modelJson({ finding: `Evidence supports ${category} classification.` }),
        checkerTwo: modelJson({ finding: "Ready for MIC Finance approval." })
      }
    }
  });

  await prisma.approvalRequest.create({
    data: {
      evidenceItemId: evidence.id,
      ticketId: ticket.id,
      requesterId: ordinaryUserId,
      status: ApprovalStatus.PENDING,
      checklist: {
        requiredChecks: ["Confirm evidence interpretation", `Confirm ${category} treatment`, "Confirm no duplicate invoice"],
        answers: ["Ordinary user submitted supporting context", "Service period May 2026"]
      }
    }
  });
}

async function createApprovedTransaction(entityId: string, ordinaryUserId: string, index: number) {
  const examples = [
    ["May bank service charge", "Company bank account", "Bank charges", 120, TicketType.BANK_TRANSACTION],
    ["Approved courier expense", "FastShip Courier", "Courier", 260, TicketType.EXPENSE_CLAIM],
    ["Approved exchange fee", "Company bank account", "Bank charges", 75, TicketType.BANK_TRANSACTION],
    ["Approved printer supplies", "Office Supply HK", "Office supplies", 540, TicketType.SUPPLIER_INVOICE],
    ["Approved software renewal", "Productivity Apps Limited", "Software", 990, TicketType.SUPPLIER_INVOICE]
  ];
  const [title, counterparty, category, amount, type] = examples[index];

  await prisma.ticket.create({
    data: {
      id: `demo-ticket-approved-${index + 1}`,
      entityId,
      requesterId: ordinaryUserId,
      type: type as TicketType,
      status: TicketStatus.APPROVED,
      title: String(title),
      description: "Approved locked record for accounting source data.",
      transactionDate: new Date(`2026-05-${String(index + 15).padStart(2, "0")}`),
      amount: Number(amount),
      currency: "HKD",
      paymentMethod: "Approved normal process",
      paidBy: String(counterparty),
      category: String(category)
    }
  });
}

async function createManagerDirectEntry(entityId: string, micFinanceId: string, index: number) {
  const examples = [
    ["Manager opening adjustment", "MIC Finance", "Adjustment", 300],
    ["Manager bank interest entry", "Bank of Demo", "Interest income", 45],
    ["Manager rounding correction", "MIC Finance", "Adjustment", 8],
    ["Manager petty cash correction", "Petty cash", "Office supplies", 150],
    ["Manager manual client receipt", "Demo Client Limited", "Revenue", 5000]
  ];
  const [title, counterparty, category, amount] = examples[index];

  await prisma.ticket.create({
    data: {
      id: `demo-ticket-manager-direct-${index + 1}`,
      entityId,
      requesterId: micFinanceId,
      type: TicketType.OTHER,
      status: TicketStatus.APPROVED,
      title: String(title),
      description: "MIC Finance direct approved record for testing manual CRUD.",
      transactionDate: new Date(`2026-05-${String(index + 18).padStart(2, "0")}`),
      amount: Number(amount),
      currency: "HKD",
      paymentMethod: "MANAGER_DIRECT_ENTRY",
      paidBy: String(counterparty),
      category: String(category)
    }
  });
}

async function seedRuleAndSnapshots(entityId: string, micFinanceId: string) {
  const ruleVersion = await prisma.frrRuleVersion.create({
    data: {
      sourceUrl: "https://www.elegislation.gov.hk/hk/cap571N",
      cap571nVersion: "Demo seed rule version",
      effectiveDate: new Date("2026-01-01"),
      summary: "Seeded FRR rule version for UI testing only.",
      rulesJson: {
        note: "Demo data only. MIC Finance must approve real CAP 571N rules."
      },
      approvedBy: micFinanceId,
      approvedAt: new Date()
    }
  });

  for (const [date, status] of [
    ["2026-03-31", "APPROVED"],
    ["2026-04-15", "DRAFT"]
  ]) {
    await prisma.frrSnapshot.create({
      data: {
        entityId,
        ruleVersionId: ruleVersion.id,
        reportingDate: new Date(date),
        status,
        form1Json: { seeded: true },
        form2Json: { seeded: true },
        form7Json: { seeded: true }
      }
    });
  }
}

async function seedDemoFiles() {
  const uploadDir = demoUploadPath("");
  await mkdir(uploadDir, { recursive: true });

  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAlgAAAGQCAIAAAB4X3NRAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAABhJREFUeNrswTEBAAAAwqD1T20JT6AAAAAAAAAAAID3AABWAAE3g3BfAAAAAElFTkSuQmCC",
    "base64"
  );
  const pdfBytes = Buffer.from(
    "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n4 0 obj << /Length 74 >> stream\nBT /Helvetica 18 Tf 72 720 Td (Demo evidence PDF for FRR AI Accounting) Tj ET\nendstream endobj\nxref\n0 5\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000204 00000 n \ntrailer << /Root 1 0 R /Size 5 >>\nstartxref\n328\n%%EOF\n"
  );

  for (let index = 1; index <= 5; index += 1) {
    await writeFile(demoUploadPath(`clarification-evidence-${index}.png`), pngBytes);
    await writeFile(demoUploadPath(`pending-mic-invoice-${index}.pdf`), pdfBytes);
  }
}

function demoUploadPath(fileName: string) {
  return path.join(process.env.UPLOAD_DIR ?? "./storage/uploads", "demo", fileName);
}

function modelJson(content: Record<string, unknown>) {
  return {
    message: {
      content: JSON.stringify(content)
    }
  };
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  });
