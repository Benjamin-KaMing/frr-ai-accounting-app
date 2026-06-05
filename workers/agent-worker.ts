import "../lib/load-env";
import { readFile } from "node:fs/promises";
import { AgentJobStatus, EvidenceStatus } from "@prisma/client";
import { prisma } from "../lib/db";
import { extractDocumentText } from "../lib/document-text";
import { callOllamaChat } from "../lib/ollama";
import { claimNextPendingJob } from "../lib/jobs";
import { loadEnvFile } from "../lib/load-env";
import { mapTicketStatusFromEvidence } from "../lib/tickets";

loadEnvFile();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runEvidenceExtraction(payload: Record<string, unknown>) {
  const evidenceItemId = String(payload.evidenceItemId);
  const evidence = await prisma.evidenceItem.findUnique({
    where: { id: evidenceItemId },
    include: { ticket: true, uploadedFile: true }
  });

  if (!evidence) {
    throw new Error(`Evidence item not found: ${evidenceItemId}`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.evidenceItem.update({
      where: { id: evidence.id },
      data: { status: EvidenceStatus.EXTRACTING }
    });
    if (evidence.ticketId) {
      await tx.ticket.update({
        where: { id: evidence.ticketId },
        data: { status: mapTicketStatusFromEvidence(EvidenceStatus.EXTRACTING) }
      });
    }
  });

  const evidenceInterpreterModel = process.env.OLLAMA_EVIDENCE_INTERPRETER_MODEL ?? process.env.OLLAMA_MAKER_MODEL ?? "kimi-k2.5";
  const evidenceCheckerModel = process.env.OLLAMA_EVIDENCE_CHECKER_MODEL ?? process.env.OLLAMA_CHECKER_MODEL_1 ?? "qwen3-vl:235b";
  const accountingTreatmentModel = process.env.OLLAMA_ACCOUNTING_TREATMENT_MODEL ?? process.env.OLLAMA_MAKER_MODEL ?? "kimi-k2.5";
  const accountingCheckerModel = process.env.OLLAMA_ACCOUNTING_CHECKER_MODEL ?? process.env.OLLAMA_CHECKER_MODEL_2 ?? "qwen3.5:397b";
  const accountingOptions = await loadAccountingOptions(evidence.entityId);

  const evidencePrompt = [
    "You are the Evidence Interpreter Agent for an internal accounting workflow.",
    "Carefully examine the provided document(s) and extract the following information as JSON:",
    "- document_type: what kind of document this is (receipt, invoice, bank statement, etc.)",
    "- date: transaction or document date (ISO format if possible)",
    "- amount: total monetary amount",
    "- currency: currency code (e.g. HKD, USD)",
    "- counterparty: name of the other party (vendor, client, bank, etc.)",
    "- description: brief description of what this document represents",
    "- line_items: array of individual line items if present [{name, amount, currency}]",
    "- raw_text_summary: a concise summary of the document content",
    "- structured_questions: array of user questions required to complete evidence interpretation.",
    "Each structured question must be {id, question, type, required, options?, placeholder?}.",
    "Allowed question types: multiple_choice, open_text, number, date, boolean.",
    "Prefer multiple_choice when realistic; use open_text for names, client identities, business purpose details, or free-form explanations.",
    "- confidence: number from 0 to 1",
    "Return ONLY a valid JSON object. Do not include any explanation outside the JSON.",
    "Do not book entries. MIC Finance must approve final posting.",
    `Available accounting categories from the database chart of accounts: ${accountingOptions.categories.join(", ") || "none configured"}.`
  ].join("\n");

  const evidenceCheckerSystem = [
    "You are the Evidence Checker Agent for a Hong Kong SFC licensed corporation workflow.",
    "Validate only evidence interpretation: document type, date, amount, currency, counterparty, line items, and missing evidence context.",
    "Return concise JSON only with fields: result, findings, structured_questions.",
    "structured_questions must use {id, question, type, required, options?, placeholder?}.",
    "Prefer multiple_choice for controlled answers and open_text where exact names or explanations are needed."
  ].join(" ");

  const accountingTreatmentSystem = [
    "You are the Accounting Treatment Agent for a Hong Kong SFC licensed corporation workflow.",
    "Use the evidence interpretation and checker findings to propose accounting treatment.",
    `Choose categories/accounts only from this database chart of accounts where possible: ${accountingOptions.accounts.join(", ") || "none configured"}.`,
    "Return concise JSON only with fields: category, treatment, journal, financial_statement_effect, frr_effect, structured_questions.",
    "journal should include debit account, credit account, amount, currency, and narration.",
    "structured_questions must use {id, question, type, required, options?, placeholder?}.",
    "Do not post entries. MIC Finance must approve final posting."
  ].join(" ");

  const accountingCheckerSystem = [
    "You are the Accounting Checker Agent for a Hong Kong SFC licensed corporation workflow.",
    "Validate the proposed accounting treatment, journal direction, classification, financial statement effect, and FRR effect.",
    "Return concise JSON only with fields: result, findings, structured_questions.",
    "structured_questions must use {id, question, type, required, options?, placeholder?}.",
    "Prefer multiple_choice for controlled answers and open_text where exact names or explanations are needed."
  ].join(" ");

  const fileContext = await createFileContext(evidence.uploadedFile.storagePath, evidence.uploadedFile.mimeType);
  const user = JSON.stringify({
    task: "Interpret uploaded evidence and propose accounting checklist questions.",
    file: {
      originalName: evidence.uploadedFile.originalName,
      mimeType: evidence.uploadedFile.mimeType,
      storagePath: evidence.uploadedFile.storagePath,
      extractedText: fileContext.text
    },
    clarificationContext: evidence.clarificationQuestions,
    requiredOutput: "Use the JSON fields specified in the system prompt."
  });

  const evidenceInterpreter = await callOllamaChat({
    model: evidenceInterpreterModel,
    format: "json",
    messages: [
      { role: "system", content: evidencePrompt },
      {
        role: "user",
        content: user,
        images: fileContext.images
      }
    ]
  });

  const evidenceCheckerPrompt = JSON.stringify({
    task: "Check evidence interpretation. Identify missing facts, contradictions, invalid evidence, or questions for user.",
    evidenceInterpreterOutput: evidenceInterpreter,
    clarificationContext: evidence.clarificationQuestions
  });

  const evidenceChecker = await callOllamaChat({
    model: evidenceCheckerModel,
    format: "json",
    messages: [
      { role: "system", content: evidenceCheckerSystem },
      { role: "user", content: evidenceCheckerPrompt }
    ]
  });

  const accountingTreatmentPrompt = JSON.stringify({
    task: "Propose accounting treatment after evidence interpretation is complete.",
    evidenceInterpreterOutput: evidenceInterpreter,
    evidenceCheckerOutput: evidenceChecker,
    ticket: evidence.ticket,
    accountingOptions,
    clarificationContext: evidence.clarificationQuestions
  });

  const accountingTreatment = await callOllamaChat({
    model: accountingTreatmentModel,
    format: "json",
    messages: [
      { role: "system", content: accountingTreatmentSystem },
      { role: "user", content: accountingTreatmentPrompt }
    ]
  });

  const accountingCheckerPrompt = JSON.stringify({
    task: "Check accounting treatment and add targeted user questions if needed.",
    evidenceInterpreterOutput: evidenceInterpreter,
    evidenceCheckerOutput: evidenceChecker,
    accountingTreatmentOutput: accountingTreatment,
    clarificationContext: evidence.clarificationQuestions
  });

  const accountingChecker = await callOllamaChat({
    model: accountingCheckerModel,
    format: "json",
    messages: [
      { role: "system", content: accountingCheckerSystem },
      { role: "user", content: accountingCheckerPrompt }
    ]
  });

  const evidenceJson = parseModelJson(evidenceInterpreter);
  const evidenceCheckerJson = parseModelJson(evidenceChecker);
  const accountingTreatmentJson = parseModelJson(accountingTreatment);
  const accountingCheckerJson = parseModelJson(accountingChecker);
  const structuredQuestions = normalizeStructuredQuestions([
    ...extractQuestions(evidenceJson),
    ...extractQuestions(evidenceCheckerJson),
    ...extractQuestions(accountingTreatmentJson),
    ...extractQuestions(accountingCheckerJson)
  ], accountingOptions.categories);
  const checkerFlags = extractCheckerFlags(evidenceCheckerJson, accountingCheckerJson);
  const nextStatus = EvidenceStatus.NEEDS_CLARIFICATION;

  await prisma.llmRun.createMany({
    data: [
      {
        evidenceItemId: evidence.id,
        role: "evidence_interpreter",
        model: evidenceInterpreterModel,
        promptVersion: "evidence-interpreter-v2",
        input: { user },
        output: evidenceInterpreter as object
      },
      {
        evidenceItemId: evidence.id,
        role: "evidence_checker",
        model: evidenceCheckerModel,
        promptVersion: "evidence-checker-v2",
        input: { evidenceCheckerPrompt },
        output: evidenceChecker as object
      },
      {
        evidenceItemId: evidence.id,
        role: "accounting_treatment",
        model: accountingTreatmentModel,
        promptVersion: "accounting-treatment-v2",
        input: { accountingTreatmentPrompt },
        output: accountingTreatment as object
      },
      {
        evidenceItemId: evidence.id,
        role: "accounting_checker",
        model: accountingCheckerModel,
        promptVersion: "accounting-checker-v2",
        input: { accountingCheckerPrompt },
        output: accountingChecker as object
      }
    ]
  });

  await prisma.$transaction(async (tx) => {
    await tx.evidenceItem.update({
      where: { id: evidence.id },
      data: {
        status: nextStatus,
        documentType: stringOrNull(evidenceJson.document_type),
        documentDate: evidenceJson.date ? new Date(String(evidenceJson.date)) : null,
        counterparty: stringOrNull(evidenceJson.counterparty),
        currency: stringOrNull(evidenceJson.currency),
        amount: evidenceJson.amount ? Number(evidenceJson.amount) : null,
        extractedFacts: {
          evidenceInterpreter,
          evidenceChecker,
          accountingTreatment,
          accountingChecker,
          maker: evidenceInterpreter,
          checkerOne: evidenceChecker,
          checkerTwo: accountingChecker
        } as object,
        proposedTreatment: {
          source: "four_agent_staged_pipeline",
          accountingTreatment,
          accountingChecker
        } as object,
        clarificationQuestions: {
          previous: evidence.clarificationQuestions,
          questions: structuredQuestions,
          flags: checkerFlags,
          generatedAt: new Date().toISOString(),
          pipeline: "evidence_interpreter_evidence_checker_then_accounting_treatment_accounting_checker"
        }
      }
    });
    if (evidence.ticketId) {
      await tx.ticket.update({
        where: { id: evidence.ticketId },
        data: {
          status: mapTicketStatusFromEvidence(nextStatus),
          transactionDate: evidenceJson.date ? new Date(String(evidenceJson.date)) : undefined,
          amount: evidenceJson.amount ? Number(evidenceJson.amount) : undefined,
          currency: stringOrNull(evidenceJson.currency) ?? undefined,
          category: stringOrNull(accountingTreatmentJson.category ?? evidenceJson.category) ?? undefined,
          description: stringOrNull(evidenceJson.description ?? evidenceJson.raw_text_summary) ?? undefined,
          title: shouldReplaceFileTitle(evidence.ticket?.title, evidence.uploadedFile.originalName)
            ? buildBusinessTitle(evidenceJson, evidence.uploadedFile.originalName)
            : undefined
        }
      });
    }
  });

  return { evidenceInterpreter, evidenceChecker, accountingTreatment, accountingChecker };
}

function parseModelJson(response: unknown) {
  if (!response || typeof response !== "object") return {};
  const content = (response as { message?: { content?: unknown } }).message?.content;
  if (typeof content !== "string") return {};

  try {
    return JSON.parse(stripMarkdownFence(content)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function stripMarkdownFence(content: string) {
  return content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function stringOrNull(value: unknown) {
  return value ? String(value) : null;
}

function extractQuestions(value: Record<string, unknown>) {
  const direct = value.structured_questions ?? value.questions_for_user ?? value.questions;
  if (!Array.isArray(direct)) return [];
  return direct;
}

async function loadAccountingOptions(entityId: string) {
  const accounts = await prisma.chartOfAccount.findMany({
    where: { entityId },
    orderBy: [{ type: "asc" }, { code: "asc" }]
  });

  return {
    categories: accounts.filter((account) => ["EXPENSE", "INCOME", "ASSET", "LIABILITY"].includes(account.type)).map((account) => account.name),
    accounts: accounts.map((account) => `${account.code} ${account.name} (${account.type})`)
  };
}

function normalizeStructuredQuestions(values: unknown[], categoryOptions: string[]) {
  const seen = new Set<string>();
  const questions = values
    .map((value, index) => normalizeQuestion(value, index))
    .filter((question) => !isMicOnlyQuestion(question.question))
    .filter((question) => {
      const key = question.id || question.question;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const focusedQuestions = pickFocusedQuestions(questions);
  if (focusedQuestions.length > 0) return focusedQuestions;

  return [
    {
      id: "business_purpose",
      question: "What is the business purpose of this evidence?",
      type: "open_text",
      required: true,
      placeholder: "e.g. Client meeting, regulatory filing, supplier payment"
    },
    {
      id: "expense_category_confirmation",
      question: "Which accounting category best describes this item?",
      type: "multiple_choice",
      required: true,
      options: categoryOptions.length > 0 ? categoryOptions : ["Other"]
    },
    {
      id: "extracted_facts_confirmed",
      question: "Are the AI-filled date, amount, counterparty, and description correct?",
      type: "boolean",
      required: true
    }
  ];
}

function pickFocusedQuestions(questions: ReturnType<typeof normalizeQuestion>[]) {
  const selected: ReturnType<typeof normalizeQuestion>[] = [];
  const used = new Set<string>();
  const buckets: Array<{ match: (text: string) => boolean }> = [
    { match: (text) => text.includes("category") || text.includes("classification") },
    { match: (text) => text.includes("who paid") || text.includes("employee paid") || text.includes("paid for") },
    { match: (text) => text.includes("business purpose") || text.includes("purpose") },
    { match: (text) => text.includes("attended") || text.includes("attendees") || text.includes("client") },
    { match: (text) => text.includes("how many people") || text.includes("number of diners") || text.includes("dined") },
    { match: (text) => text.includes("policy") || text.includes("comply") || text.includes("allowable") }
  ];

  for (const bucket of buckets) {
    const found = questions.find((question) => bucket.match(question.question.toLowerCase()) && !used.has(question.id));
    if (found) {
      selected.push(found);
      used.add(found.id);
    }
  }

  for (const question of questions) {
    if (selected.length >= 6) break;
    if (!used.has(question.id)) {
      selected.push(question);
      used.add(question.id);
    }
  }

  return selected;
}

function isMicOnlyQuestion(question: string) {
  const text = question.toLowerCase();
  return (
    text.includes("sfc") ||
    text.includes("tax registration") ||
    text.includes("brn") ||
    text.includes("receipt number") ||
    text.includes("2015") ||
    text.includes("late discovery") ||
    text.includes("legal hold") ||
    text.includes("copy number") ||
    text.includes("individual items")
  );
}

function extractCheckerFlags(...values: Record<string, unknown>[]) {
  const flags: string[] = [];

  for (const value of values) {
    const result = String(value.result ?? value.status ?? "").toLowerCase();
    if (result && !["pass", "passed", "ok", "approved", "valid"].includes(result)) {
      flags.push(`Checker result: ${String(value.result ?? value.status)}`);
    }

    const findings = value.findings;
    if (Array.isArray(findings)) {
      for (const finding of findings) {
        const text = String(finding);
        if (isRiskFinding(text)) flags.push(text);
      }
    } else if (typeof findings === "string" && isRiskFinding(findings)) {
      flags.push(findings);
    }
  }

  return Array.from(new Set(flags)).slice(0, 8);
}

function isRiskFinding(value: string) {
  const text = value.toLowerCase();
  return ["invalid", "missing", "disagree", "conflict", "unclear", "risk", "cannot", "not enough", "duplicate"].some((keyword) =>
    text.includes(keyword)
  );
}

function normalizeQuestion(value: unknown, index: number) {
  if (typeof value === "string") {
    return {
      id: `question_${index + 1}`,
      question: value,
      type: "open_text",
      required: true
    };
  }

  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const question = String(record.question ?? record.label ?? record.text ?? `Question ${index + 1}`);
  const type = normalizeQuestionType(record.type);
  const rawOptions = Array.isArray(record.options) ? record.options : [];

  return {
    id: String(record.id ?? toQuestionId(question, index)),
    question,
    type,
    required: record.required === false ? false : true,
    options: type === "multiple_choice" ? rawOptions.map((option) => String(option)).filter(Boolean) : undefined,
    placeholder: record.placeholder ? String(record.placeholder) : undefined
  };
}

function normalizeQuestionType(value: unknown) {
  const type = String(value ?? "open_text");
  if (["multiple_choice", "open_text", "number", "date", "boolean"].includes(type)) return type;
  return "open_text";
}

function toQuestionId(question: string, index: number) {
  const id = question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return id || `question_${index + 1}`;
}

function shouldReplaceFileTitle(title: string | null | undefined, originalName: string) {
  if (!title) return true;
  return title === originalName || title.trim().toLowerCase() === originalName.trim().toLowerCase();
}

function buildBusinessTitle(makerJson: Record<string, unknown>, fallback: string) {
  const documentType = stringOrNull(makerJson.document_type) ?? "Evidence";
  const counterparty = stringOrNull(makerJson.counterparty);
  const description = stringOrNull(makerJson.description);
  const currency = stringOrNull(makerJson.currency) ?? "HKD";
  const amount = makerJson.amount ? Number(makerJson.amount).toLocaleString() : null;
  const date = stringOrNull(makerJson.date);
  const subject = counterparty && counterparty !== "Unnamed Restaurant" ? counterparty : description;

  if (subject && amount) return `${titleCase(documentType)} - ${subject} - ${currency} ${amount}`;
  if (subject) return `${titleCase(documentType)} - ${subject}`;
  if (amount) return `${titleCase(documentType)} - ${currency} ${amount}${date ? ` - ${date}` : ""}`;
  return fallback;
}

function titleCase(value: string) {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

async function createFileContext(storagePath: string, mimeType: string) {
  if (mimeType.startsWith("image/")) {
    const bytes = await readFile(storagePath);
    return {
      text: "Image evidence attached for visual interpretation.",
      images: [bytes.toString("base64")]
    };
  }

  if (mimeType.startsWith("text/") || storagePath.endsWith(".txt") || storagePath.endsWith(".csv")) {
    const text = await extractDocumentText(storagePath, mimeType);
    return {
      text,
      images: undefined
    };
  }

  if (mimeType === "application/pdf" || storagePath.endsWith(".pdf") || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || storagePath.endsWith(".docx")) {
    return {
      text: await extractDocumentText(storagePath, mimeType),
      images: undefined
    };
  }

  return {
    text: "Binary document uploaded. This file type is stored, but no text extractor is configured for it yet.",
    images: undefined
  };
}

async function handleJob(job: { id: string; type: string; payload: unknown }) {
  if (job.type === "evidence.extract") {
    return runEvidenceExtraction(job.payload as Record<string, unknown>);
  }

  return {
    skipped: true,
    reason: `No handler is implemented for job type ${job.type}`
  };
}

async function main() {
  console.log("Agent worker started");

  while (true) {
    const job = await claimNextPendingJob();

    if (!job) {
      await sleep(3000);
      continue;
    }

    try {
      const result = await handleJob(job);
      await prisma.agentJob.update({
        where: { id: job.id },
        data: {
          status: AgentJobStatus.COMPLETED,
          result: result as object,
          finishedAt: new Date()
        }
      });
    } catch (error) {
      const payload = job.payload as { evidenceItemId?: string };
      if (payload.evidenceItemId) {
        await prisma.$transaction(async (tx) => {
          const evidence = await tx.evidenceItem.update({
            where: { id: payload.evidenceItemId },
            data: { status: EvidenceStatus.NEEDS_CLARIFICATION },
            select: { ticketId: true }
          });

          if (evidence.ticketId) {
            await tx.ticket.update({
              where: { id: evidence.ticketId },
              data: { status: mapTicketStatusFromEvidence(EvidenceStatus.NEEDS_CLARIFICATION) }
            });
          }
        });
      }

      await prisma.agentJob.update({
        where: { id: job.id },
        data: {
          status: AgentJobStatus.FAILED,
          error: error instanceof Error ? error.message : String(error),
          finishedAt: new Date()
        }
      });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
