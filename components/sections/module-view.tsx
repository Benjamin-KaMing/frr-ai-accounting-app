import { ApprovalQueue, type ApprovalAction, type ApprovalItem } from "@/components/approval-queue";
import { DeclarationQueue } from "@/components/declaration-queue";
import { EvidenceWorkbench, type UploadStatus } from "@/components/evidence-workbench";
import { FinancialStatements } from "@/components/sections/financial-statements";
import { JournalRegister } from "@/components/sections/journal-register";
import { TicketsList } from "@/components/sections/tickets-list";
import { TransactionsRegister } from "@/components/sections/transactions-register";
import { UsersAdmin } from "@/components/sections/users-admin";
import type { AccountingOptions, ActionResult, AppUser, JobView, TicketDraft } from "@/components/workbench-client";
import type { RefObject } from "react";

type ModuleViewProps = {
  activeSection: string;
  accountingOptions: AccountingOptions;
  approvals: ApprovalItem[];
  currentUser: AppUser;
  fileInputRef: RefObject<HTMLInputElement>;
  jobView: JobView | null;
  onApprovalAction: (item: ApprovalItem, action: ApprovalAction) => void;
  onCancelTicket: () => void;
  onFileSelected: (files: FileList | null | undefined) => void;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  onOpenTicket: (ticketId: string) => void;
  onOpenTransaction: (transactionId: string) => void;
  onStartOver: () => void;
  onSubmitClarification: (answers: Array<Record<string, unknown>>) => void;
  onTicketDraftChange: (draft: TicketDraft) => void;
  onUploadClick: () => void;
  selectedFileName: string;
  selectedTransactionId: string | null;
  selectedTicketId: string | null;
  ticketDraft: TicketDraft;
  uploadProgress: number | null;
  uploadStatus: UploadStatus;
  refreshKey: number;
};

export function ModuleView({
  activeSection,
  accountingOptions,
  approvals,
  currentUser,
  fileInputRef,
  jobView,
  onApprovalAction,
  onActionResult,
  onCancelTicket,
  onFileSelected,
  onGlobalRefresh,
  onOpenTicket,
  onOpenTransaction,
  onStartOver,
  onSubmitClarification,
  onTicketDraftChange,
  onUploadClick,
  selectedFileName,
  selectedTransactionId,
  selectedTicketId,
  ticketDraft,
  uploadProgress,
  uploadStatus,
  refreshKey
}: ModuleViewProps) {
  if (activeSection === "New Ticket") {
    return (
      <EvidenceWorkbench
        fileInputRef={fileInputRef}
        accountingOptions={accountingOptions}
        jobView={jobView}
        onCancelTicket={onCancelTicket}
        onFileSelected={onFileSelected}
        onStartOver={onStartOver}
        onSubmitClarification={onSubmitClarification}
        onTicketDraftChange={onTicketDraftChange}
        onUploadClick={onUploadClick}
        selectedFileName={selectedFileName}
        ticketDraft={ticketDraft}
        uploadProgress={uploadProgress}
        uploadStatus={uploadStatus}
      />
    );
  }

  if (activeSection === "Tickets") {
    return <TicketsList currentUser={currentUser} onActionResult={onActionResult} onGlobalRefresh={onGlobalRefresh} refreshKey={refreshKey} selectedTicketId={selectedTicketId} />;
  }

  if (activeSection === "Transactions") {
    if (currentUser.role !== "MIC_FINANCE") {
      return <PlaceholderPanel eyebrow="Restricted" title="Transactions" rows={[["Access", "Only MIC Finance can view the company transaction ledger."], ["Current login", currentUser.name], ["Normal user view", "Use Tickets to track your own submissions."]]} />;
    }

    return (
      <TransactionsRegister
        accountingOptions={accountingOptions}
        currentFileName={selectedFileName}
        currentStatus={jobView?.evidence?.status}
        currentUser={currentUser}
        onActionResult={onActionResult}
        onGlobalRefresh={onGlobalRefresh}
        refreshKey={refreshKey}
        selectedTransactionId={selectedTransactionId}
      />
    );
  }

  if (activeSection === "Approvals") {
    if (currentUser.role !== "MIC_FINANCE") {
      return <PlaceholderPanel eyebrow="Restricted" title="Approvals" rows={[["Access", "Only MIC Finance can approve or reject tickets."], ["Current login", currentUser.name]]} />;
    }

    return <ApprovalQueue currentUser={currentUser} items={approvals} onAction={onApprovalAction} onActionResult={onActionResult} onGlobalRefresh={onGlobalRefresh} />;
  }

  if (activeSection === "Journal") {
    if (currentUser.role !== "MIC_FINANCE") {
      return <PlaceholderPanel eyebrow="Restricted" title="Journal" rows={[["Access", "Only MIC Finance can view or post journal entries."], ["Current login", currentUser.name]]} />;
    }

    return <JournalRegister currentUser={currentUser} onActionResult={onActionResult} onGlobalRefresh={onGlobalRefresh} onOpenTransaction={onOpenTransaction} refreshKey={refreshKey} />;
  }

  if (activeSection === "Financial Statements") {
    if (currentUser.role !== "MIC_FINANCE") {
      return <PlaceholderPanel eyebrow="Restricted" title="Financial Statements" rows={[["Access", "Only MIC Finance can view company financial statements."], ["Current login", currentUser.name]]} />;
    }

    return <FinancialStatements currentUser={currentUser} refreshKey={refreshKey} />;
  }

  if (activeSection === "Users") {
    if (currentUser.role !== "TECHNOLOGY_ADMIN") {
      return (
        <PlaceholderPanel
          eyebrow="Restricted"
          title={activeSection}
          rows={[
            ["Access", "Only Technology Admin can manage this area."],
            ["Current login", currentUser.name],
            ["Action", "Use the Login menu in the top bar to switch role."]
          ]}
        />
      );
    }

    return <UsersAdmin currentUser={currentUser} onActionResult={onActionResult} onGlobalRefresh={onGlobalRefresh} refreshKey={refreshKey} />;
  }

  return (
    <section className="dashboardGrid">
      <EvidenceWorkbench
        fileInputRef={fileInputRef}
        accountingOptions={accountingOptions}
        jobView={jobView}
        onCancelTicket={onCancelTicket}
        onFileSelected={onFileSelected}
        onStartOver={onStartOver}
        onSubmitClarification={onSubmitClarification}
        onTicketDraftChange={onTicketDraftChange}
        onUploadClick={onUploadClick}
        selectedFileName={selectedFileName}
        ticketDraft={ticketDraft}
        uploadProgress={uploadProgress}
        uploadStatus={uploadStatus}
        variant="dashboard"
      />
      <aside className="dashboardSide">
        <DeclarationQueue compact currentUser={currentUser} onOpenTicket={onOpenTicket} />
      </aside>
    </section>
  );
}

function PlaceholderPanel({ eyebrow, rows, title }: { eyebrow: string; rows: string[][]; title: string }) {
  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      <div className="cardBody dataList">
        {rows.map(([label, value]) => (
          <div className="dataRow" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
