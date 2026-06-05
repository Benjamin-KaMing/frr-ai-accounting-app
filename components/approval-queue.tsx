"use client";

import { useEffect, useState } from "react";
import type { ActionResult, AppUser } from "@/components/workbench-client";

export type ApprovalItem = {
  id?: string;
  ticketId?: string | null;
  title: string;
  status: string;
  risk: string;
  tone: string;
};

export type ApprovalAction = "review" | "openTicket" | "changed";

type ApprovalQueueProps = {
  currentUser: AppUser;
  items: ApprovalItem[];
  onAction: (item: ApprovalItem, action: ApprovalAction) => void;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
};

export function ApprovalQueue({ currentUser, items, onAction, onActionResult, onGlobalRefresh }: ApprovalQueueProps) {
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [detail, setDetail] = useState<Record<string, any> | null>(null);
  const [comments, setComments] = useState("");
  const [decisionState, setDecisionState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    setSelectedId((current) => {
      if (current && items.some((item) => item.id === current)) return current;
      return items[0]?.id ?? null;
    });
    if (items.length === 0) {
      setDetail(null);
      setComments("");
    }
  }, [items]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    async function loadDetail() {
      const response = await fetch(`/api/approvals/${selectedId}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (!cancelled) {
        setDetail(data.approval ?? null);
        setComments(data.approval?.comments ?? "");
        setDecisionState("idle");
      }
    }

    loadDetail();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id, selectedId]);

  async function decide(action: "approve" | "reject" | "clarification") {
    if (!selectedId) return;
    setDecisionState("saving");

    try {
      const response = await fetch(`/api/approvals/${selectedId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, comments })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Approval decision returned ${response.status}`);

      setDecisionState("saved");
      await onGlobalRefresh({
        message: data.message ?? `Approval ${action} saved.`,
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
      onActionResult({
        message: action === "approve" ? "Approved. You can generate a journal draft next." : data.message ?? "MIC decision saved.",
        state: "success",
        affected: data.affected,
        nextActions: [
          ...(data.affected?.ticketId ? [{ label: "Open ticket", target: "ticket" as const, id: data.affected.ticketId }] : []),
          ...(action === "approve" ? [{ label: "Generate journal", target: "journal" as const }] : [])
        ]
      });
    } catch {
      onActionResult({ message: "Could not save MIC decision.", state: "error" });
      setDecisionState("error");
    }
  }

  return (
    <section className="workGrid">
      <div className="card">
        <div className="cardHeader">
          <div>
            <p className="eyebrow">MIC Finance only</p>
            <h2>Approval queue</h2>
          </div>
        </div>

        <div className="cardBody timeline">
          {items.length === 0 ? <div className="notice idle">No MIC approvals waiting</div> : null}
          {items.map((item) => (
            <article className={item.id === selectedId ? "queueItem activeTicketRow" : "queueItem"} key={item.id ?? item.title}>
              <strong>{item.title}</strong>
              <span className="muted">{item.status}</span>
              <span className={item.tone}>{item.risk}</span>
              <div className="queueActions">
                <button className="primaryButton" onClick={() => item.id && setSelectedId(item.id)}>
                  Review
                </button>
                <button className="secondaryButton" disabled={!item.ticketId} onClick={() => onAction(item, "openTicket")}>
                  Open ticket
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
      <ApprovalDetail
        canDecide={currentUser.role === "MIC_FINANCE"}
        currentUser={currentUser}
        detail={detail}
        comments={comments}
        decisionState={decisionState}
        onCommentsChange={setComments}
        onDecision={decide}
        onOpenTicket={(ticketId) => onAction({ id: selectedId ?? undefined, ticketId, title: String(detail?.ticket?.title ?? "Ticket"), status: String(detail?.status ?? ""), risk: "", tone: "warn" }, "openTicket")}
      />
    </section>
  );
}

function ApprovalDetail({
  comments,
  canDecide,
  currentUser,
  decisionState,
  detail,
  onCommentsChange,
  onDecision,
  onOpenTicket
}: {
  canDecide: boolean;
  comments: string;
  currentUser: AppUser;
  decisionState: "idle" | "saving" | "saved" | "error";
  detail: Record<string, any> | null;
  onCommentsChange: (comments: string) => void;
  onDecision: (action: "approve" | "reject" | "clarification") => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  if (!detail) {
    return (
      <section className="card">
        <div className="cardHeader">
          <div>
            <p className="eyebrow">MIC review</p>
            <h2>Select an approval</h2>
          </div>
        </div>
      </section>
    );
  }

  const evidence = detail.evidenceItem;
  const maker = parseModelJson(evidence?.extractedFacts?.maker);
  const checkerFindings = extractCheckerFindings(evidence?.extractedFacts);
  const checklist = detail.checklist && typeof detail.checklist === "object" ? detail.checklist : {};
  const requiredChecks = Array.isArray(checklist.requiredChecks) ? checklist.requiredChecks : [];
  const answers = Array.isArray(checklist.answers) ? checklist.answers : [];
  const flags = Array.isArray(checklist.flags) ? checklist.flags : [];
  const ticketId = String(detail.ticket?.id ?? detail.ticketId ?? "");

  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">MIC review</p>
          <h2>{detail.ticket?.title ?? evidence?.uploadedFile?.originalName ?? "Approval detail"}</h2>
        </div>
        <span className="statusPill">{formatLabel(String(detail.status))}</span>
      </div>
      <div className="cardBody dataList">
        <div className="dataRow">
          <span>File</span>
          <strong>{evidence?.uploadedFile?.originalName ?? "No file"}</strong>
        </div>
        {evidence?.uploadedFile?.id ? (
          <div className="dataRow">
            <span>Preview</span>
            <strong>
              <a className="secondaryButton compactButton fileOpenLink" href={`/api/files/${evidence.uploadedFile.id}`} target="_blank">
                Open evidence
              </a>
            </strong>
          </div>
        ) : null}
        <div className="dataRow">
          <span>Amount</span>
          <strong>
            {String(maker.currency ?? evidence?.currency ?? "HKD")} {Number(maker.amount ?? evidence?.amount ?? 0).toLocaleString()}
          </strong>
        </div>
        <div className="dataRow">
          <span>Counterparty</span>
          <strong>{String(maker.counterparty ?? evidence?.counterparty ?? "Pending")}</strong>
        </div>
        <div className="dataRow">
          <span>Category</span>
          <strong>{String(maker.category ?? "Unclassified")}</strong>
        </div>
        <div className="dataRow">
          <span>Summary</span>
          <strong>{String(maker.raw_text_summary ?? maker.description ?? "No maker summary")}</strong>
        </div>
        <LineItems lineItems={Array.isArray(maker.line_items) ? maker.line_items : []} />
        <ListBlock title="AI flags for MIC" items={flags} tone="risk" />
        <ListBlock title="Required checks" items={requiredChecks} />
        <ListBlock title="User confirmations" items={formatAnswers(answers)} />
        <ListBlock title="Checker findings" items={checkerFindings} />
        <label className="decisionComment">
          Decision note
          <textarea
            disabled={!canDecide}
            value={comments}
            onChange={(event) => onCommentsChange(event.target.value)}
            placeholder={canDecide ? "Optional reason or follow-up request" : "Only MIC Finance can add approval decisions"}
          />
        </label>
        <div className="queueActions">
          {ticketId ? (
            <button className="secondaryButton" onClick={() => onOpenTicket(ticketId)} type="button">
              Open source ticket
            </button>
          ) : null}
          <button className="primaryButton" disabled={!canDecide || decisionState === "saving"} onClick={() => onDecision("approve")}>
            Approve
          </button>
          <button className="secondaryButton" disabled={!canDecide || decisionState === "saving"} onClick={() => onDecision("clarification")}>
            Request clarification
          </button>
          <button className="secondaryButton" disabled={!canDecide || decisionState === "saving"} onClick={() => onDecision("reject")}>
            Reject
          </button>
        </div>
        {!canDecide ? <div className="notice idle">Logged in as {currentUser.name}. Only MIC Finance can approve, reject, or request clarification.</div> : null}
        {decisionState === "saved" ? <div className="notice success">Decision saved. Refreshing queue.</div> : null}
        {decisionState === "error" ? <div className="notice error">Could not save MIC decision.</div> : null}
      </div>
    </section>
  );
}

function LineItems({ lineItems }: { lineItems: unknown[] }) {
  if (lineItems.length === 0) return null;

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

function ListBlock({ items, title, tone }: { items: unknown[]; title: string; tone?: string }) {
  if (items.length === 0) return null;

  return (
    <div className="detailBlock">
      <strong>{title}</strong>
      <ul className="detailList">
        {items.map((item, index) => (
          <li className={tone} key={`${String(item)}-${index}`}>
            {String(item)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function formatAnswers(answers: unknown[]) {
  return answers.map((answer) => {
    if (!answer || typeof answer !== "object") return answer;
    const record = answer as Record<string, unknown>;
    return `${String(record.question ?? record.questionId ?? "Answer")}: ${String(record.answer ?? "")}`;
  });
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

function extractCheckerFindings(extractedFacts: unknown) {
  if (!extractedFacts || typeof extractedFacts !== "object") return [];
  const findings: string[] = [];
  const record = extractedFacts as Record<string, unknown>;

  for (const key of ["checkerOne", "checkerTwo"]) {
    collectStrings(parseModelJson(record[key]), findings, 8);
  }

  return findings.slice(0, 8);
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

function stripMarkdownFence(content: string) {
  return content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function formatLabel(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
