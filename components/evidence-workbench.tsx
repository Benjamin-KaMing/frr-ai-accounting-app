"use client";

import { useState } from "react";
import type { RefObject } from "react";
import type { AccountingOptions, JobView, TicketDraft } from "@/components/workbench-client";

export type UploadStatus = {
  label: string;
  detail: string;
  state: "idle" | "loading" | "success" | "error";
};

type EvidenceWorkbenchProps = {
  accountingOptions: AccountingOptions;
  fileInputRef: RefObject<HTMLInputElement>;
  variant?: "full" | "dashboard";
  onCancelTicket: () => void;
  onFileSelected: (files: FileList | null | undefined) => void;
  onStartOver: () => void;
  onSubmitClarification: (answers: Array<Record<string, unknown>>) => void;
  onTicketDraftChange: (draft: TicketDraft) => void;
  onUploadClick: () => void;
  selectedFileName: string;
  jobView: JobView | null;
  ticketDraft: TicketDraft;
  uploadProgress: number | null;
  uploadStatus: UploadStatus;
};

export function EvidenceWorkbench({
  accountingOptions,
  fileInputRef,
  variant = "full",
  onCancelTicket,
  onFileSelected,
  onStartOver,
  onSubmitClarification,
  onTicketDraftChange,
  onUploadClick,
  selectedFileName,
  jobView,
  ticketDraft,
  uploadProgress,
  uploadStatus
}: EvidenceWorkbenchProps) {
  const updateTicketDraft = (field: keyof TicketDraft, value: string) => {
    onTicketDraftChange({ ...ticketDraft, [field]: value });
  };
  const evidenceSummary = buildEvidenceSummary(jobView);

  return (
    <section className={variant === "dashboard" ? "card dashboardTicketCard" : "card"}>
      <div className="cardHeader">
        <div>
          <p className="eyebrow">{variant === "dashboard" ? "New ticket" : "Upload and interpret"}</p>
          <h2>{variant === "dashboard" ? "Create claim or invoice ticket" : "Evidence workbench"}</h2>
        </div>
        <button className="primaryButton" onClick={onUploadClick}>
          Upload evidence
        </button>
      </div>

      <div className="cardBody">
        {jobView ? (
          <div className="ticketControlBar">
            <div>
              <strong>Current ticket draft</strong>
              <span className="muted">Uploaded evidence is saved. Confirm it for MIC review, cancel it, or start over with another file.</span>
            </div>
            <div className="queueActions">
              <button className="secondaryButton" onClick={onStartOver} type="button">
                Reupload
              </button>
              <button className="secondaryButton" onClick={onCancelTicket} type="button">
                Cancel ticket
              </button>
            </div>
          </div>
        ) : null}
        <div className="ticketForm">
          <label>
            Ticket type
            <select value={ticketDraft.type} onChange={(event) => updateTicketDraft("type", event.target.value)}>
              {accountingOptions.ticketTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input value={ticketDraft.title} onChange={(event) => updateTicketDraft("title", event.target.value)} placeholder="e.g. Client lunch claim" />
          </label>
          <label>
            Transaction date
            <input type="date" value={ticketDraft.transactionDate} onChange={(event) => updateTicketDraft("transactionDate", event.target.value)} />
          </label>
          <label>
            Amount
            <input inputMode="decimal" value={ticketDraft.amount} onChange={(event) => updateTicketDraft("amount", event.target.value)} placeholder="0.00" />
          </label>
          <label>
            Currency
            <select value={ticketDraft.currency} onChange={(event) => updateTicketDraft("currency", event.target.value)}>
              {accountingOptions.currencies.map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select value={ticketDraft.category} onChange={(event) => updateTicketDraft("category", event.target.value)}>
              <option value="">Let AI suggest</option>
              {accountingOptions.categories.map((category) => (
                <option key={`${category.accountCode ?? category.value}-${category.value}`} value={category.value}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <label className="wideField">
            Description
            <input value={ticketDraft.description} onChange={(event) => updateTicketDraft("description", event.target.value)} placeholder="What is this ticket for?" />
          </label>
          <label>
            Payment method
            <input value={ticketDraft.paymentMethod} onChange={(event) => updateTicketDraft("paymentMethod", event.target.value)} placeholder="Cash, card, bank transfer" />
          </label>
          <label>
            Paid by
            <input value={ticketDraft.paidBy} onChange={(event) => updateTicketDraft("paidBy", event.target.value)} placeholder="Staff or company" />
          </label>
        </div>

        <input
          accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.csv"
          hidden
          multiple
          onChange={(event) => onFileSelected(event.target.files)}
          ref={fileInputRef}
          type="file"
        />

        <button className="uploadDrop uploadDropButton" onClick={onUploadClick}>
          <div>
            <strong>Drop PDF, DOCX, PNG, JPG, WEBP, TXT, or CSV files here</strong>
            <p className="muted">The agent worker will extract facts, classify the document, and prepare a confirmation checklist.</p>
          </div>
        </button>

        <div className={`notice ${uploadStatus.state}`}>
          <strong>{uploadStatus.label}</strong>
          <span>{uploadStatus.detail}</span>
          {uploadProgress !== null ? <UploadProgressBar progress={uploadProgress} /> : null}
        </div>

        {jobView ? (
          <div className="jobPanel">
            <div className="jobPanelHeader">
              <strong>{jobView.status === "COMPLETED" ? "AI-filled review" : "AI document reading"}</strong>
              <span className="statusPill">
                <strong>{formatReviewStatus(jobView)}</strong>
              </span>
            </div>
            {jobView.error ? (
              <div className="dataRow">
                <span>Error</span>
                <strong className="risk">{jobView.error}</strong>
              </div>
            ) : null}
            {isProcessingJob(jobView) ? <ProcessingProgressBar status={formatReviewStatus(jobView)} /> : null}
            <AiFilledReview jobView={jobView} onSubmitClarification={onSubmitClarification} ticketDraft={ticketDraft} />
          </div>
        ) : null}

        {variant === "full" ? (
        <div className="dataList" style={{ marginTop: 16 }}>
          <div className="dataRow">
            <span>Document</span>
            <strong>{selectedFileName || "No document selected"}</strong>
          </div>
          <div className="dataRow">
            <span>Extracted amount</span>
            <strong>{evidenceSummary.amount}</strong>
          </div>
          <div className="dataRow">
            <span>Evidence summary</span>
            <strong>{evidenceSummary.description}</strong>
          </div>
          <div className="dataRow">
            <span>Next control</span>
            <strong>{evidenceSummary.nextControl}</strong>
          </div>
        </div>
        ) : null}
      </div>
    </section>
  );
}

function UploadProgressBar({ progress }: { progress: number }) {
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div className="uploadProgressWrap" aria-label={`Upload progress ${safeProgress}%`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={safeProgress}>
      <div className="uploadProgressMeta">
        <span>Uploading</span>
        <strong>{safeProgress}%</strong>
      </div>
      <div className="uploadProgressTrack">
        <span style={{ width: `${safeProgress}%` }} />
      </div>
    </div>
  );
}

function ProcessingProgressBar({ status }: { status: string }) {
  return (
    <div className="processingProgressWrap" aria-label={`AI processing status ${status}`} role="status">
      <div className="uploadProgressMeta">
        <span>AI processing</span>
        <strong>{status}</strong>
      </div>
      <div className="processingProgressTrack">
        <span />
      </div>
    </div>
  );
}

function isProcessingJob(jobView: JobView) {
  return jobView.status !== "COMPLETED" && jobView.status !== "FAILED";
}

function buildEvidenceSummary(jobView: JobView | null) {
  const maker = parseMakerOutput(jobView?.summary?.maker);
  const evidence = jobView?.evidence;
  const amount = maker?.amount ?? evidence?.amount ?? extractField(evidence?.extractedFacts, "amount");
  const currency = maker?.currency ?? evidence?.currency ?? extractField(evidence?.extractedFacts, "currency") ?? "HKD";
  const description =
    maker?.description ??
    maker?.raw_text_summary ??
    extractField(evidence?.extractedFacts, "description") ??
    extractField(evidence?.extractedFacts, "raw_text_summary");

  return {
    amount: amount ? `${currency} ${Number(amount).toLocaleString()}` : "Pending extraction",
    description: description ? String(description) : "Pending maker/checker output",
    nextControl: evidence?.status
      ? formatStatusControl(evidence.status)
      : jobView
        ? "Wait for the agent job to finish."
        : "Upload evidence to start AI review."
  };
}

function parseMakerOutput(content: string | null | undefined) {
  if (!content) return null;

  try {
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractField(value: unknown, field: string) {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const maker = record.maker as { message?: { content?: unknown } } | undefined;

  if (maker?.message?.content && typeof maker.message.content === "string") {
    const parsed = parseMakerOutput(maker.message.content);
    return parsed?.[field] ?? null;
  }

  return record[field] ?? null;
}

function formatStatusControl(status: string) {
  if (status === "EXTRACTING") return "Wait for maker/checker review.";
  if (status === "NEEDS_CLARIFICATION") return "Review AI-filled fields and answer required questions.";
  if (status === "READY_FOR_MIC_REVIEW") return "MIC Finance approval is required before booking.";
  if (status === "APPROVED") return "Ready for draft journal creation.";
  if (status === "POSTED") return "Already posted to the ledger.";
  if (status === "REJECTED") return "Rejected; do not book this item.";
  return "Upload evidence to start AI review.";
}

function AiFilledReview({
  jobView,
  onSubmitClarification,
  ticketDraft
}: {
  jobView: JobView;
  onSubmitClarification: (answers: Array<Record<string, unknown>>) => void;
  ticketDraft: TicketDraft;
}) {
  const maker = parseMakerOutput(jobView.summary?.maker) ?? parseMakerExtraction(jobView.evidence?.extractedFacts);
  const treatment = parseTreatmentOutput(jobView.summary?.accountingTreatment, jobView.evidence?.proposedTreatment);
  const questions = extractStructuredQuestions(jobView.evidence?.clarificationQuestions, maker);
  const flags = extractFlags(jobView.evidence?.clarificationQuestions);
  const canSubmit = jobView.status === "COMPLETED" && jobView.evidence?.status === "NEEDS_CLARIFICATION";

  if (jobView.status !== "COMPLETED") {
    return (
      <div className="aiReviewPanel">
        <div className="notice loading">
          <strong>AI is reading the document</strong>
          <span>The first agent is extracting document facts. The review form will appear here when it finishes.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="aiReviewPanel">
      <div className="extractedGrid">
        <ReviewField label="Document type" value={maker.document_type ?? jobView.evidence?.documentType} />
        <ReviewField label="Date" value={maker.date ?? formatDate(jobView.evidence?.documentDate) ?? ticketDraft.transactionDate} />
        <ReviewField label="Counterparty" value={maker.counterparty ?? jobView.evidence?.counterparty} />
        <ReviewField label="Amount" value={formatMoney(maker.amount ?? jobView.evidence?.amount, maker.currency ?? jobView.evidence?.currency ?? ticketDraft.currency)} />
        <ReviewField label="Suggested category" value={treatment.category ?? maker.category ?? ticketDraft.category} />
        <ReviewField label="Summary" value={maker.description ?? maker.raw_text_summary ?? ticketDraft.description} wide />
      </div>
      <LineItems lineItems={Array.isArray(maker.line_items) ? maker.line_items : []} />
      {flags.length > 0 ? (
        <div className="notice error">
          <strong>AI flagged this for MIC attention</strong>
          <span>{flags.slice(0, 2).join(" ")}</span>
        </div>
      ) : null}
      <UserReviewQuestionForm
        canSubmit={canSubmit}
        onSubmitClarification={onSubmitClarification}
        questions={questions}
      />
    </div>
  );
}

function ReviewField({ label, value, wide }: { label: string; value: unknown; wide?: boolean }) {
  return (
    <div className={wide ? "reviewField wideField" : "reviewField"}>
      <span>{label}</span>
      <strong>{value ? String(value) : "Not extracted"}</strong>
    </div>
  );
}

function LineItems({ lineItems }: { lineItems: unknown[] }) {
  if (lineItems.length === 0) return null;

  return (
    <div className="lineItemTable" role="table" aria-label="Extracted line items">
      <div className="lineItemHeader" role="row">
        <span>Item</span>
        <span>Amount</span>
      </div>
      {lineItems.map((item, index) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return (
          <div className="lineItemRow" key={`${String(row.name ?? "item")}-${index}`} role="row">
            <span>{String(row.name ?? "Unnamed item")}</span>
            <strong>{formatMoney(row.amount, row.currency)}</strong>
          </div>
        );
      })}
    </div>
  );
}

function UserReviewQuestionForm({
  canSubmit,
  onSubmitClarification,
  questions
}: {
  canSubmit: boolean;
  onSubmitClarification: (answers: Array<Record<string, unknown>>) => void;
  questions: StructuredQuestion[];
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "error">("idle");
  const requiredQuestions = questions.filter((question) => question.required);

  function updateAnswer(questionId: string, answer: string) {
    setAnswers((current) => ({ ...current, [questionId]: answer }));
  }

  function submitAnswers() {
    const missingRequired = requiredQuestions.some((question) => !String(answers[question.id] ?? "").trim());
    if (missingRequired) {
      setState("error");
      return;
    }

    onSubmitClarification(
      questions.map((question) => ({
        questionId: question.id,
        question: question.question,
        type: question.type,
        answer: answers[question.id] ?? ""
      }))
    );
  }

  return (
    <div className="clarificationForm">
      <strong>Confirm before submitting to MIC</strong>
      <p className="muted">Answer required questions and confirm the AI-filled fields. MIC Finance will only see this after submission.</p>
      {questions.map((question) => (
        <label key={question.id}>
          {question.question}
          <QuestionInput question={question} value={answers[question.id] ?? ""} onChange={(value) => updateAnswer(question.id, value)} />
        </label>
      ))}
      <button className="primaryButton" disabled={!canSubmit} onClick={submitAnswers} type="button">
        Confirm and submit to MIC
      </button>
      {!canSubmit ? <div className="notice idle">Wait for AI review to finish before submitting.</div> : null}
      {state === "error" ? <div className="notice error">Please answer all required questions before submitting.</div> : null}
    </div>
  );
}

type StructuredQuestion = {
  id: string;
  question: string;
  type: "multiple_choice" | "open_text" | "number" | "date" | "boolean";
  required: boolean;
  options?: string[];
  placeholder?: string;
};

function QuestionInput({
  onChange,
  question,
  value
}: {
  onChange: (value: string) => void;
  question: StructuredQuestion;
  value: string;
}) {
  if (question.type === "multiple_choice") {
    return (
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Select answer</option>
        {(question.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }

  if (question.type === "boolean") {
    return (
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Select answer</option>
        <option value="Yes">Yes</option>
        <option value="No">No</option>
      </select>
    );
  }

  return (
    <input
      inputMode={question.type === "number" ? "decimal" : undefined}
      onChange={(event) => onChange(event.target.value)}
      placeholder={question.placeholder ?? ""}
      type={question.type === "date" ? "date" : question.type === "number" ? "number" : "text"}
      value={value}
    />
  );
}

function formatReviewStatus(jobView: JobView) {
  if (jobView.status !== "COMPLETED") return jobView.status;
  if (jobView.evidence?.status === "NEEDS_CLARIFICATION") return "USER REVIEW REQUIRED";
  return jobView.evidence?.status ?? "READY";
}

function parseMakerExtraction(value: unknown) {
  return parseModelJson(extractNestedModel(value, "evidenceInterpreter") ?? extractNestedModel(value, "maker"));
}

function parseTreatmentOutput(summary: string | null | undefined, proposedTreatment: unknown) {
  return parseMakerOutput(summary) ?? parseModelJson(extractNestedModel(proposedTreatment, "accountingTreatment"));
}

function extractNestedModel(value: unknown, key: string) {
  if (!value || typeof value !== "object") return null;
  return (value as Record<string, unknown>)[key] ?? null;
}

function parseModelJson(value: unknown) {
  if (!value || typeof value !== "object") return {};
  const content = (value as { message?: { content?: unknown } }).message?.content;
  if (typeof content !== "string") return {};
  return parseMakerOutput(content) ?? {};
}

function extractStructuredQuestions(value: unknown, maker: Record<string, unknown>): StructuredQuestion[] {
  const questions = normalizeQuestionArray(extractQuestionArray(value));
  const fallback = normalizeQuestionArray(extractQuestionArray(maker));
  return pickUsefulUserQuestions(questions.length > 0 ? questions : fallback);
}

function extractQuestionArray(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  for (const key of ["questions", "structured_questions", "questions_for_user"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function normalizeQuestionArray(values: unknown[]): StructuredQuestion[] {
  return values.map((value, index) => normalizeQuestion(value, index));
}

function pickUsefulUserQuestions(questions: StructuredQuestion[]) {
  const buckets: Array<{ key: string; match: (text: string) => boolean }> = [
    { key: "category", match: (text) => text.includes("category") || text.includes("classification") },
    { key: "paid_by", match: (text) => text.includes("who paid") || text.includes("employee paid") || text.includes("paid for") },
    { key: "purpose", match: (text) => text.includes("business purpose") || text.includes("purpose") },
    { key: "attendees", match: (text) => text.includes("attended") || text.includes("attendees") || text.includes("client") },
    { key: "people_count", match: (text) => text.includes("how many people") || text.includes("number of diners") || text.includes("dined") },
    { key: "policy", match: (text) => text.includes("policy") || text.includes("comply") || text.includes("allowable") }
  ];
  const selected: StructuredQuestion[] = [];
  const used = new Set<string>();

  for (const bucket of buckets) {
    const found = questions.find((question) => bucket.match(question.question.toLowerCase()) && !used.has(question.id));
    if (found) {
      selected.push(found);
      used.add(found.id);
    }
  }

  for (const question of questions) {
    if (selected.length >= 6) break;
    const text = question.question.toLowerCase();
    if (used.has(question.id) || isMicReviewQuestion(text)) continue;
    selected.push(question);
    used.add(question.id);
  }

  if (selected.length > 0) return selected;
  return [
    {
      id: "extracted_facts_confirmed",
      question: "Are the AI-filled date, amount, counterparty, and description correct?",
      type: "boolean" as const,
      required: true
    }
  ];
}

function isMicReviewQuestion(text: string) {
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

function normalizeQuestion(value: unknown, index: number): StructuredQuestion {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  if (typeof value === "string") {
    return { id: `question_${index + 1}`, question: value, type: "open_text", required: true };
  }

  const question = String(record.question ?? record.label ?? record.text ?? `Question ${index + 1}`);
  const type = normalizeQuestionType(record.type);
  return {
    id: String(record.id ?? makeQuestionId(question, index)),
    question,
    type,
    required: record.required === false ? false : true,
    options: type === "multiple_choice" && Array.isArray(record.options) ? record.options.map((option) => String(option)).filter(Boolean) : undefined,
    placeholder: record.placeholder ? String(record.placeholder) : undefined
  };
}

function normalizeQuestionType(value: unknown): StructuredQuestion["type"] {
  const type = String(value ?? "open_text");
  if (type === "multiple_choice" || type === "open_text" || type === "number" || type === "date" || type === "boolean") return type;
  return "open_text";
}

function makeQuestionId(question: string, index: number) {
  const id = question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return id || `question_${index + 1}`;
}

function extractFlags(value: unknown) {
  if (!value || typeof value !== "object") return [];
  const flags = (value as Record<string, unknown>).flags;
  return Array.isArray(flags) ? flags.map((flag) => String(flag)).filter(Boolean) : [];
}

function formatMoney(amount: unknown, currency: unknown) {
  if (!amount) return "Not extracted";
  return `${String(currency ?? "HKD")} ${Number(amount).toLocaleString()}`;
}

function formatDate(value: unknown) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
}
