"use client";

import { useEffect, useMemo, useState } from "react";
import type { ActionResult, AppUser } from "@/components/workbench-client";

type TicketRow = {
  id: string;
  type: string;
  status: string;
  title: string;
  description?: string | null;
  transactionDate?: string | null;
  amount?: number | null;
  currency: string;
  category?: string | null;
  requester: string;
  fileCount: number;
  evidenceCount: number;
  approvalCount: number;
  journalCount: number;
  createdAt: string;
};

type StructuredQuestion = {
  id: string;
  question: string;
  type: "multiple_choice" | "open_text" | "number" | "date" | "boolean";
  required: boolean;
  options?: string[];
  placeholder?: string;
};

export function TicketsList({
  currentUser,
  onActionResult,
  onGlobalRefresh,
  refreshKey = 0,
  selectedTicketId
}: {
  currentUser: AppUser;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  refreshKey?: number;
  selectedTicketId?: string | null;
}) {
  const [rows, setRows] = useState<TicketRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Record<string, any> | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);
  const [status, setStatus] = useState("All");
  const [query, setQuery] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;

    async function loadTickets() {
      try {
        const response = await fetch("/api/tickets", { cache: "no-store" });
        if (!response.ok) throw new Error(`Tickets API returned ${response.status}`);

        const data = await response.json();
        if (!cancelled) {
          setRows(data.tickets ?? []);
          setSelectedId((current) => selectedTicketId ?? current ?? data.tickets?.[0]?.id ?? null);
          setLoadState("ready");
        }
      } catch {
        if (!cancelled) setLoadState("error");
      }
    }

    loadTickets();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id, refreshKey, selectedTicketId]);

  useEffect(() => {
    if (!selectedTicketId) return;
    setSelectedId(selectedTicketId);
    setSelectedTicket(null);
  }, [selectedTicketId]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    async function loadTicketDetail() {
      const response = await fetch(`/api/tickets/${selectedId}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (!cancelled) setSelectedTicket(data.ticket ?? null);
    }

    loadTicketDetail();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id, detailVersion, selectedId]);

  const statuses = ["All", ...Array.from(new Set(rows.map((row) => row.status)))];
  const filteredRows = useMemo(
    () =>
      rows
        .filter((row) => status === "All" || row.status === status)
        .filter((row) => {
          const value = `${row.title} ${row.description ?? ""} ${row.category ?? ""} ${row.type}`.toLowerCase();
          return value.includes(query.toLowerCase());
        }),
    [query, rows, status]
  );

  function openTicket(row: TicketRow) {
    if (row.id === selectedId) return;
    setSelectedId(row.id);
    setSelectedTicket(null);
  }

  return (
    <section className="workGrid">
      <div className="card">
        <div className="cardHeader">
          <div>
            <p className="eyebrow">Work queue</p>
            <h2>Tickets</h2>
          </div>
          <span className="statusPill">
            Showing <strong>{filteredRows.length}</strong>
          </span>
        </div>
        <div className="cardBody">
          <div className="filterBar">
            <input aria-label="Search tickets" onChange={(event) => setQuery(event.target.value)} placeholder="Search tickets" value={query} />
            <select aria-label="Filter ticket status" onChange={(event) => setStatus(event.target.value)} value={status}>
              {statuses.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <select
              aria-label="Open ticket detail"
              onChange={(event) => {
                if (event.target.value === selectedId) return;
                setSelectedId(event.target.value);
                setSelectedTicket(null);
              }}
              value={selectedId ?? ""}
            >
              {rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title}
                </option>
              ))}
            </select>
          </div>

          {loadState === "loading" ? <div className="notice loading">Loading tickets from database</div> : null}
          {loadState === "error" ? <div className="notice error">Could not load tickets from database</div> : null}

          <div className="ticketTable" role="table" aria-label="Tickets">
            <div className="ticketHeader" role="row">
              <span>Date</span>
              <span>Ticket</span>
              <span>Type</span>
              <span>Status</span>
              <span>Amount</span>
            </div>
            {filteredRows.map((row) => (
              <button
                aria-label={`Open ticket ${row.title}`}
                className={row.id === selectedId ? "ticketRow activeTicketRow" : "ticketRow"}
                key={row.id}
                onClick={() => openTicket(row)}
                onMouseDown={() => openTicket(row)}
                type="button"
              >
                <span>{row.transactionDate ?? row.createdAt.slice(0, 10)}</span>
                <strong>{row.title}</strong>
                <span>{formatLabel(row.type)}</span>
                <span>{formatLabel(row.status)}</span>
                <strong>
                  {row.currency} {Number(row.amount ?? 0).toLocaleString()}
                </strong>
              </button>
            ))}
          </div>
        </div>
      </div>
      <TicketDetail currentUser={currentUser} onActionResult={onActionResult} onChanged={() => setDetailVersion((current) => current + 1)} onGlobalRefresh={onGlobalRefresh} ticket={selectedTicket} />
    </section>
  );
}

function TicketDetail({
  currentUser,
  onActionResult,
  onChanged,
  onGlobalRefresh,
  ticket
}: {
  currentUser: AppUser;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onChanged: () => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  ticket: Record<string, any> | null;
}) {
  if (!ticket) {
    return (
      <section className="card">
        <div className="cardHeader">
          <div>
            <p className="eyebrow">Ticket detail</p>
            <h2>Select a ticket</h2>
          </div>
        </div>
      </section>
    );
  }

  const evidenceItems = Array.isArray(ticket.evidenceItems) ? ticket.evidenceItems : [];
  const approvals = Array.isArray(ticket.approvals) ? ticket.approvals : [];
  const uploadedFiles = Array.isArray(ticket.uploadedFiles) ? ticket.uploadedFiles : [];
  const requester = typeof ticket.requester === "string" ? ticket.requester : ticket.requester?.name ?? "Unknown";
  const approvalCount = approvals.length || ticket.approvalCount || 0;
  const evidenceReviews = evidenceItems.map((evidence, index) => {
    const maker = parseMakerExtraction(evidence.extractedFacts);
    return {
      evidence,
      file: evidence.uploadedFile ?? uploadedFiles.find((file: Record<string, unknown>) => String(file.id) === String(evidence.uploadedFileId)) ?? uploadedFiles[index],
      maker,
      checkerFindings: extractCheckerFindings(evidence.extractedFacts),
      questions: extractStructuredQuestions(evidence.clarificationQuestions, maker)
    };
  });
  const primaryReview = evidenceReviews[0];
  const declarationReview = evidenceReviews.find((review) => String(review.evidence.status) === "NEEDS_CLARIFICATION") ?? primaryReview;
  const allEvidenceReviewed = evidenceReviews.length === 0 || evidenceReviews.every((review) => !["UPLOADED", "EXTRACTING"].includes(String(review.evidence.status)));
  const makerExtraction = primaryReview?.maker ?? {};
  const checkerFindings = evidenceReviews.flatMap((review) => review.checkerFindings).slice(0, 8);
  const structuredQuestions = dedupeStructuredQuestions(evidenceReviews.flatMap((review) => review.questions));
  const displayCurrency = String(ticket.currency ?? makerExtraction.currency ?? primaryReview?.evidence.currency ?? "HKD");
  const displayAmount = Number(ticket.amount ?? makerExtraction.amount ?? primaryReview?.evidence.amount ?? 0);
  const displayCategory = String(ticket.category ?? makerExtraction.category ?? "Unclassified");
  const ticketStatus = String(ticket.status);
  const primaryFile = uploadedFiles[0];

  return (
    <section className="card declareDetailCard">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">{ticketStatus === "NEEDS_CLARIFICATION" ? "Declare ticket" : "Ticket detail"}</p>
          <h2>{ticket.title}</h2>
        </div>
        <span className="statusPill">{formatLabel(String(ticket.status))}</span>
      </div>
      <div className="cardBody declareDetailBody">
        <div className="declarationStatusStrip">
          <span>
            Requester
            <strong>{requester}</strong>
          </span>
          <span>
            Amount
            <strong>
              {displayCurrency} {displayAmount.toLocaleString()}
            </strong>
          </span>
          <span>
            Category
            <strong>{displayCategory}</strong>
          </span>
        </div>

        <section className="declarationSection">
          <div className="sectionTitleRow">
            <div>
              <p className="eyebrow">Evidence</p>
              <h3>Uploaded document</h3>
            </div>
            {uploadedFiles.length > 0 ? <span className="statusPill">{uploadedFiles.length} file(s)</span> : null}
          </div>
          {primaryFile ? <EvidencePreview file={primaryFile} /> : <div className="notice idle">No uploaded evidence is linked to this ticket.</div>}
        </section>

        {evidenceReviews.length > 0 ? (
          <>
            <section className="declarationSection">
              <div className="sectionTitleRow">
                <div>
                  <p className="eyebrow">AI-filled review</p>
                  <h3>Check extracted facts for all evidence</h3>
                </div>
              </div>
              <div className="evidenceReviewStack">
                {evidenceReviews.map((review, index) => (
                  <article className="evidenceReviewCard" key={String(review.evidence.id ?? index)}>
                    <div className="sectionTitleRow">
                      <div>
                        <strong>{String(review.file?.originalName ?? `Evidence ${index + 1}`)}</strong>
                        <span className="muted">{formatLabel(String(review.evidence.status ?? "UPLOADED"))}</span>
                      </div>
                      {review.file ? <a className="secondaryButton compactButton fileOpenLink" href={`/api/files/${String(review.file.id)}`} target="_blank">Open</a> : null}
                    </div>
                    {review.file ? <EvidencePreview file={review.file} /> : null}
                    <div className="extractedGrid">
                      <ReviewFact label="Document type" value={review.maker.document_type ?? review.evidence.documentType} />
                      <ReviewFact label="Document date" value={review.maker.date ?? review.evidence.documentDate} />
                      <ReviewFact label="Counterparty" value={review.maker.counterparty ?? review.evidence.counterparty} />
                      <ReviewFact
                        label="AI amount"
                        value={`${String(review.maker.currency ?? review.evidence.currency ?? ticket.currency)} ${Number(
                          review.maker.amount ?? review.evidence.amount ?? 0
                        ).toLocaleString()}`}
                      />
                      <ReviewFact label="Summary" value={review.maker.raw_text_summary ?? review.maker.description} wide />
                    </div>
                    <LineItemsTable lineItems={Array.isArray(review.maker.line_items) ? review.maker.line_items : []} />
                  </article>
                ))}
              </div>
              {checkerFindings.length > 0 ? (
                <div className="notice error">
                  <strong>MIC attention flags</strong>
                  <span>{checkerFindings.slice(0, 2).join(" ")}</span>
                </div>
              ) : null}
              {!allEvidenceReviewed ? (
                <div className="notice loading">
                  <strong>Waiting for all evidence jobs</strong>
                  <span>Declaration is locked until every uploaded file has finished AI review.</span>
                </div>
              ) : null}
            </section>

            {declarationReview && allEvidenceReviewed ? (
              <StructuredClarificationForm
                currentUser={currentUser}
                approvalCount={approvalCount}
                evidenceId={String(declarationReview.evidence.id)}
                onActionResult={onActionResult}
                onChanged={onChanged}
                onGlobalRefresh={onGlobalRefresh}
                questions={structuredQuestions}
                ticketStatus={ticketStatus}
              />
            ) : null}
            {evidenceReviews.map((review) => (
              <DeclarationAnswers key={`answers-${String(review.evidence.id)}`} value={review.evidence.clarificationQuestions} />
            ))}
            {evidenceReviews.map((review) => (
              <CorrectionHistory key={`corrections-${String(review.evidence.id)}`} value={review.evidence.clarificationQuestions} />
            ))}
            <CorrectionForm currentUser={currentUser} onActionResult={onActionResult} onChanged={onChanged} onGlobalRefresh={onGlobalRefresh} ticketId={String(ticket.id)} />
          </>
        ) : null}
      </div>
    </section>
  );
}

function DeclarationAnswers({ value }: { value: unknown }) {
  const answers = extractDeclarationAnswers(value);
  if (answers.length === 0) return null;

  return (
    <section className="declarationSection">
      <div>
        <p className="eyebrow">User declaration</p>
        <h3>Submitted answers</h3>
      </div>
      <div className="answerList">
        {answers.map((answer, index) => (
          <div className="answerItem" key={`${answer.question}-${index}`}>
            <span>{answer.question}</span>
            <strong>{answer.answer}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function CorrectionForm({
  currentUser,
  onActionResult,
  onChanged,
  onGlobalRefresh,
  ticketId
}: {
  currentUser: AppUser;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onChanged: () => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  ticketId: string;
}) {
  const [field, setField] = useState("Category");
  const [correctValue, setCorrectValue] = useState("");
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function submitCorrection() {
    if (!correctValue.trim() || !reason.trim()) {
      setState("error");
      return;
    }

    setState("saving");
    try {
      const response = await fetch(`/api/tickets/${ticketId}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field, correctValue, reason })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Correction API returned ${response.status}`);

      setCorrectValue("");
      setReason("");
      setState("saved");
      onChanged();
      await onGlobalRefresh({
        message: data.message ?? "Correction saved. AI re-check queued.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch {
      onActionResult({ message: "Could not save correction. Please check the value and reason.", state: "error" });
      setState("error");
    }
  }

  return (
    <div className="correctionPanel">
      <div>
        <strong>Request correction</strong>
        <p className="muted">Use this when the AI extraction or accounting treatment looks wrong. The answer is saved to this ticket only.</p>
      </div>
      <div className="ticketForm managerCrudForm">
        <label>
          Field
          <select value={field} onChange={(event) => setField(event.target.value)}>
            <option>Category</option>
            <option>Amount</option>
            <option>Date</option>
            <option>Counterparty</option>
            <option>Description</option>
            <option>Accounting treatment</option>
            <option>Other</option>
          </select>
        </label>
        <label>
          Correct value
          <input value={correctValue} onChange={(event) => setCorrectValue(event.target.value)} placeholder="What should it be?" />
        </label>
        <label className="wideField">
          Reason
          <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why is the AI result wrong?" />
        </label>
      </div>
      <div className="queueActions">
        <button className="primaryButton" disabled={state === "saving"} onClick={submitCorrection} type="button">
          Submit for AI re-check
        </button>
      </div>
      {state === "saved" ? <div className="notice success">Correction saved. AI re-check has been queued for this ticket.</div> : null}
      {state === "error" ? <div className="notice error">Please enter a correct value and reason.</div> : null}
    </div>
  );
}

function CorrectionHistory({ value }: { value: unknown }) {
  const corrections = extractCorrections(value);
  if (corrections.length === 0) return null;

  return (
    <div className="detailBlock">
      <strong>User corrections</strong>
      <ul className="detailList">
        {corrections.map((correction, index) => (
          <li key={`${correction.field}-${index}`}>
            {correction.field}: {correction.correctValue} - {correction.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

function EvidencePreview({ file }: { file: Record<string, unknown> }) {
  const fileId = String(file.id);
  const fileName = String(file.originalName ?? "Evidence file");
  const mimeType = String(file.mimeType ?? "");
  const sizeBytes = Number(file.sizeBytes ?? 0);
  const fileUrl = `/api/files/${fileId}`;

  return (
    <div className="evidencePreview">
      {mimeType.startsWith("image/") ? (
        <a className="evidenceImageLink" href={fileUrl} target="_blank">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={fileName} src={fileUrl} />
        </a>
      ) : (
        <div className="evidenceFileTile">
          <strong>{fileName.split(".").pop()?.toUpperCase() || "FILE"}</strong>
        </div>
      )}
      <div className="evidencePreviewMeta">
        <strong>{fileName}</strong>
        <span className="muted">
          {mimeType || "Unknown file type"} {sizeBytes ? `/ ${formatBytes(sizeBytes)}` : ""}
        </span>
        <a className="secondaryButton compactButton fileOpenLink" href={fileUrl} target="_blank">
          Open evidence
        </a>
      </div>
    </div>
  );
}

function ReviewFact({ label, value, wide }: { label: string; value: unknown; wide?: boolean }) {
  return (
    <div className={wide ? "reviewField wideField" : "reviewField"}>
      <span>{label}</span>
      <strong>{value ? String(value) : "Not extracted"}</strong>
    </div>
  );
}

function StructuredClarificationForm({
  approvalCount,
  currentUser,
  evidenceId,
  onActionResult,
  onChanged,
  onGlobalRefresh,
  questions,
  ticketStatus
}: {
  approvalCount: number;
  currentUser: AppUser;
  evidenceId: string;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onChanged: () => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  questions: StructuredQuestion[];
  ticketStatus: string;
}) {
  const requiredQuestions = questions.filter((question) => question.required);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  if (ticketStatus !== "NEEDS_CLARIFICATION") {
    return (
      <section className="declarationSection">
        <div className="notice success">
          <strong>{ticketStatus === "READY_FOR_MIC_REVIEW" ? "Submitted to MIC" : "Declaration is not required"}</strong>
          <span>
            {ticketStatus === "READY_FOR_MIC_REVIEW"
              ? `This ticket has been sent for MIC approval${approvalCount ? ` (${approvalCount} approval request).` : "."}`
              : "This ticket is no longer waiting for user declaration."}
          </span>
        </div>
      </section>
    );
  }

  function updateAnswer(questionId: string, answer: string) {
    setAnswers((current) => ({ ...current, [questionId]: answer }));
  }

  async function submitAnswers() {
    const missingRequired = requiredQuestions.some((question) => !String(answers[question.id] ?? "").trim());
    if (missingRequired) {
      setState("error");
      return;
    }

    const payload = questions.map((question) => ({
      questionId: question.id,
      question: question.question,
      type: question.type,
      answer: answers[question.id] ?? ""
    }));

    setState("saving");
    try {
      const response = await fetch(`/api/evidence/${evidenceId}/clarification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: payload })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Clarification API returned ${response.status}`);

      setState("saved");
      onChanged();
      await onGlobalRefresh({
        message: data.message ?? "Declaration submitted. MIC approval request created.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch (error) {
      onActionResult({ message: error instanceof Error ? error.message : "Could not submit declaration.", state: "error" });
      setState("error");
    }
  }

  return (
    <section className="declarationSection clarificationQuestionPanel">
      <div>
        <p className="eyebrow">User declaration</p>
        <h3>Confirm before MIC review</h3>
        <p className="muted">
          {questions.length > 0
            ? "Answer the required questions, then submit this ticket to MIC Finance."
            : "No extra questions are required. Confirm the AI-filled facts and submit this ticket to MIC Finance."}
        </p>
      </div>
      {questions.length > 0 ? (
        <div className="structuredQuestionList">
          {questions.map((question) => (
            <label className="structuredQuestion" key={question.id}>
              <span>
                {question.question}
                {question.required ? <strong> Required</strong> : null}
              </span>
              <QuestionInput question={question} value={answers[question.id] ?? ""} onChange={(value) => updateAnswer(question.id, value)} />
            </label>
          ))}
        </div>
      ) : null}
      <div className="queueActions">
        <button className="primaryButton" disabled={state === "saving"} onClick={submitAnswers} type="button">
          Submit to MIC
        </button>
      </div>
      {state === "saved" ? <div className="notice success">Answers saved and sent to MIC review.</div> : null}
      {state === "error" ? <div className="notice error">Please answer all required questions.</div> : null}
    </section>
  );
}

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

function LineItemsTable({ lineItems }: { lineItems: unknown[] }) {
  if (lineItems.length === 0) {
    return (
      <div className="dataRow">
        <span>Receipt items</span>
        <strong>No line items extracted yet</strong>
      </div>
    );
  }

  return (
    <div className="detailBlock">
      <strong>Receipt items</strong>
      <div className="lineItemTable" role="table" aria-label="Receipt items">
        <div className="lineItemHeader" role="row">
          <span>Item</span>
          <span>Amount</span>
        </div>
        {lineItems.map((item, index) => {
          const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return (
            <div className="lineItemRow" role="row" key={`${String(row.name ?? "item")}-${index}`}>
              <span>{String(row.name ?? "Unnamed item")}</span>
              <strong>
                {String(row.currency ?? "")} {Number(row.amount ?? 0).toLocaleString()}
              </strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function parseMakerExtraction(extractedFacts: unknown) {
  if (!extractedFacts || typeof extractedFacts !== "object") return {};
  const record = extractedFacts as Record<string, unknown>;
  const maker = record.evidenceInterpreter ?? record.maker;
  return parseModelJson(maker);
}

function extractCheckerFindings(extractedFacts: unknown) {
  if (!extractedFacts || typeof extractedFacts !== "object") return [];
  const record = extractedFacts as Record<string, unknown>;
  const findings: string[] = [];

  for (const key of ["evidenceChecker", "accountingTreatment", "accountingChecker", "checkerOne", "checkerTwo"]) {
    const parsed = parseModelJson(record[key]);
    collectStrings(parsed, findings, 8);
  }

  return findings.slice(0, 8);
}

function parseModelJson(value: unknown) {
  if (!value || typeof value !== "object") return {};
  const content = (value as { message?: { content?: unknown } }).message?.content;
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

function collectStrings(value: unknown, findings: string[], limit: number) {
  if (findings.length >= limit) return;
  if (typeof value === "string") {
    findings.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, findings, limit);
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectStrings(item, findings, limit);
  }
}

function extractStructuredQuestions(value: unknown, makerExtraction: Record<string, unknown>) {
  const questionsFromContext = normalizeQuestionArray(extractQuestionArray(value));
  if (questionsFromContext.length > 0) return questionsFromContext;
  return normalizeQuestionArray(extractQuestionArray(makerExtraction));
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

function dedupeStructuredQuestions(questions: StructuredQuestion[]) {
  const seen = new Set<string>();
  return questions.filter((question) => {
    const key = `${question.id}:${question.question}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeQuestion(value: unknown, index: number): StructuredQuestion {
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
  const options = Array.isArray(record.options) ? record.options.map((option) => String(option)).filter(Boolean) : undefined;
  return {
    id: String(record.id ?? makeQuestionId(question, index)),
    question,
    type,
    required: record.required === false ? false : true,
    options: type === "multiple_choice" ? options : undefined,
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

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function extractDeclarationAnswers(value: unknown) {
  const answers = findAnswersArray(value);
  return answers
    .map((item, index) => {
      if (!item || typeof item !== "object") {
        return {
          question: `Answer ${index + 1}`,
          answer: String(item ?? "")
        };
      }

      const record = item as Record<string, unknown>;
      return {
        question: String(record.question ?? record.label ?? record.questionId ?? `Answer ${index + 1}`),
        answer: String(record.answer ?? record.value ?? "")
      };
    })
    .filter((item) => item.answer.trim());
}

function findAnswersArray(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "object") return [];

  const record = value as Record<string, unknown>;
  if (Array.isArray(record.answers)) return record.answers;
  if (record.previous) return findAnswersArray(record.previous);
  return [];
}

function extractCorrections(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const corrections = (value as Record<string, unknown>).corrections;
  if (!Array.isArray(corrections)) return [];

  return corrections
    .map((item) => {
      const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      return {
        field: String(record.field ?? "Other"),
        correctValue: String(record.correctValue ?? ""),
        reason: String(record.reason ?? "")
      };
    })
    .filter((item) => item.correctValue || item.reason);
}

function formatLabel(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
