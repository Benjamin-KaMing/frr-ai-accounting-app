"use client";

import { useEffect, useMemo, useState } from "react";
import type { AppUser } from "@/components/workbench-client";

type DeclarationTicket = {
  id: string;
  title: string;
  status: string;
  amount?: number | null;
  currency: string;
  category?: string | null;
  transactionDate?: string | null;
  createdAt: string;
};

export function DeclarationQueue({ compact = false, currentUser, onOpenTicket }: { compact?: boolean; currentUser: AppUser; onOpenTicket: (ticketId: string) => void }) {
  const [tickets, setTickets] = useState<DeclarationTicket[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;

    async function loadDeclarations() {
      try {
        const response = await fetch("/api/tickets", { cache: "no-store", headers: { "X-User-Id": currentUser.id } });
        if (!response.ok) throw new Error(`Tickets API returned ${response.status}`);
        const data = await response.json();
        if (!cancelled) {
          setTickets(data.tickets ?? []);
          setLoadState("ready");
        }
      } catch {
        if (!cancelled) setLoadState("error");
      }
    }

    loadDeclarations();

    return () => {
      cancelled = true;
    };
  }, [currentUser.id]);

  const declarationTickets = useMemo(() => tickets.filter((ticket) => ticket.status === "NEEDS_CLARIFICATION"), [tickets]);

  return (
    <section className={compact ? "card queueSummaryCard" : "card"}>
      <div className="cardHeader">
        <div>
          <p className="eyebrow">Before submission</p>
          <h2>Declarations needed</h2>
        </div>
        <span className="statusPill">
          Open <strong>{declarationTickets.length}</strong>
        </span>
      </div>
      <div className={compact ? "cardBody compactQueueList" : "cardBody timeline"}>
        {loadState === "loading" ? <div className="notice loading">Loading declaration queue</div> : null}
        {loadState === "error" ? <div className="notice error">Could not load declaration queue</div> : null}
        {loadState === "ready" && declarationTickets.length === 0 ? (
          <div className="notice success">No uploaded tickets are waiting for user declaration.</div>
        ) : null}
        {declarationTickets.slice(0, compact ? 4 : 5).map((ticket) => (
          compact ? (
            <button className="compactQueueItem" key={ticket.id} onClick={() => onOpenTicket(ticket.id)} type="button">
              <span>
                <strong>{ticket.title}</strong>
                <small>
                  {ticket.transactionDate ?? ticket.createdAt.slice(0, 10)} / {ticket.category ?? "Unclassified"}
                </small>
              </span>
              <em className="warn">
                {ticket.currency} {Number(ticket.amount ?? 0).toLocaleString()}
              </em>
            </button>
          ) : (
            <article className="queueItem" key={ticket.id}>
              <strong>{ticket.title}</strong>
              <span className="muted">
                {ticket.transactionDate ?? ticket.createdAt.slice(0, 10)} / {ticket.category ?? "Unclassified"} / {ticket.currency}{" "}
                {Number(ticket.amount ?? 0).toLocaleString()}
              </span>
              <span className="warn">Answer required questions before MIC can review.</span>
              <div className="queueActions">
                <button className="primaryButton" onClick={() => onOpenTicket(ticket.id)} type="button">
                  Declare
                </button>
              </div>
            </article>
          )
        ))}
      </div>
    </section>
  );
}
