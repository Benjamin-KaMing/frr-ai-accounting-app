"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { type ApprovalAction, type ApprovalItem } from "@/components/approval-queue";
import { EvidenceWorkbench, type UploadStatus } from "@/components/evidence-workbench";
import { ModuleView } from "@/components/sections/module-view";
import { StatStrip } from "@/components/stat-strip";

export type JobView = {
  id: string;
  ticketId?: string | null;
  evidenceId?: string | null;
  status: string;
  type: string;
  error?: string | null;
  result?: unknown;
  summary?: {
    maker?: string | null;
    checkerOne?: string | null;
    checkerTwo?: string | null;
    accountingTreatment?: string | null;
  } | null;
  evidence?: {
    status: string;
    amount?: number | string | null;
    currency?: string | null;
    documentType?: string | null;
    documentDate?: string | null;
    counterparty?: string | null;
    extractedFacts?: unknown;
    proposedTreatment?: unknown;
    clarificationQuestions?: unknown;
  } | null;
};

export type TicketDraft = {
  type: string;
  title: string;
  transactionDate: string;
  amount: string;
  currency: string;
  description: string;
  paymentMethod: string;
  paidBy: string;
  category: string;
};

export type AccountingOptions = {
  ticketTypes: Array<{ value: string; label: string }>;
  categories: Array<{ value: string; label: string; accountCode?: string; accountType?: string }>;
  currencies: string[];
};

export type AppUserRole = "ORDINARY_USER" | "MIC_FINANCE" | "TECHNOLOGY_ADMIN";

export type AppUser = {
  id: string;
  email: string;
  role: AppUserRole;
  name: string;
  disabled?: boolean;
};

export type ActionResult = {
  message: string;
  state: "success" | "error" | "loading";
  affected?: Record<string, string | null | undefined>;
  nextActions?: Array<{
    id?: string | null;
    label: string;
    target: "approvals" | "ticket" | "journal" | "transaction" | "financialStatements" | "dashboard" | "users";
  }>;
  timestamp: string;
};

const loadingUser: AppUser = {
  id: "",
  email: "",
  role: "ORDINARY_USER",
  name: "Not signed in"
};

export function WorkbenchClient() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSection, setActiveSection] = useState("Dashboard");
  const [isAssistantOpen, setIsAssistantOpen] = useState(true);
  const [isNavOpen, setIsNavOpen] = useState(true);
  const [currentUser, setCurrentUser] = useState<AppUser>(loadingUser);
  const [loginEmail, setLoginEmail] = useState("ordinary.user@example.local");
  const [loginPassword, setLoginPassword] = useState("ordinary123");
  const [loginState, setLoginState] = useState<"idle" | "loading" | "error">("idle");
  const [loginError, setLoginError] = useState("");
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>({
    label: "Waiting for evidence",
    detail: "Choose a file to create an evidence item and agent job.",
    state: "idle"
  });
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [ticketDraft, setTicketDraft] = useState<TicketDraft>({
    type: "EXPENSE_CLAIM",
    title: "",
    transactionDate: "",
    amount: "",
    currency: "HKD",
    description: "",
    paymentMethod: "",
    paidBy: "",
    category: ""
  });
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobView, setJobView] = useState<JobView | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [actionResult, setActionResult] = useState<ActionResult | null>(null);
  const [entityName, setEntityName] = useState("Loading entity");
  const [accountingOptions, setAccountingOptions] = useState<AccountingOptions>({
    ticketTypes: [],
    categories: [],
    currencies: []
  });
  const [stats, setStats] = useState<string[][]>([
    ["Pending uploads", "0"],
    ["Declarations needed", "0"],
    ["MIC approvals", "0"],
    ["Posted entries", "0"]
  ]);

  useEffect(() => {
    loadCurrentSession();
  }, []);

  useEffect(() => {
    if (!currentUser.id) return;
    refreshDatabaseBackedUi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.id]);

  function authHeaders(extra?: HeadersInit) {
    return { ...(extra ?? {}) };
  }

  async function loadCurrentSession() {
    const response = await fetch("/api/auth/me", { cache: "no-store" });
    if (!response.ok) {
      setCurrentUser(loadingUser);
      return;
    }

    const data = await response.json();
    if (data.user) {
      setCurrentUser(data.user);
      setLoginEmail(data.user.email);
    }
  }

  async function handleLogin(email: string, password: string) {
    setLoginState("loading");
    setLoginError("");
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });

    const data = await response.json();
    if (!response.ok) {
      const message = data.error ?? "Login failed.";
      setLoginState("error");
      setLoginError(message);
      showActionResult({ message, state: "error" });
      return;
    }

    setLoginState("idle");
    setLoginPassword("");
    setCurrentUser(data.user);
    setActiveSection("Dashboard");
    showActionResult({
      message: `Logged in as ${data.user.name}.`,
      state: "success",
      affected: { userId: data.user.id },
      nextActions: [{ label: "Open Dashboard", target: "dashboard" }]
    });
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setCurrentUser(loadingUser);
    setApprovals([]);
    setStats([
      ["Pending uploads", "0"],
      ["Declarations needed", "0"],
      ["MIC approvals", "0"],
      ["Posted entries", "0"]
    ]);
    setActiveSection("Dashboard");
    showActionResult({ message: "Logged out.", state: "success" });
  }

  async function refreshDatabaseBackedUi() {
    const [dashboardResponse, approvalsResponse] = await Promise.all([
      fetch("/api/dashboard", { cache: "no-store", headers: authHeaders() }),
      fetch("/api/approvals", { cache: "no-store", headers: authHeaders() })
    ]);

    if (dashboardResponse.ok) {
      const data = await dashboardResponse.json();
      setStats(data.stats ?? []);
      setEntityName(data.entity?.name ?? "No entity configured");
    }

    if (approvalsResponse.ok) {
      const data = await approvalsResponse.json();
      setApprovals(data.approvals ?? []);
    } else {
      setApprovals([]);
    }

    const optionsResponse = await fetch("/api/accounting-options", { cache: "no-store", headers: authHeaders() });
    if (optionsResponse.ok) {
      const data = await optionsResponse.json();
      setAccountingOptions({
        ticketTypes: data.ticketTypes ?? [],
        categories: data.categories ?? [],
        currencies: data.currencies ?? []
      });
    }
  }

  async function refreshAppData(result?: Omit<ActionResult, "timestamp">) {
    if (result) setActionResult({ ...result, timestamp: new Date().toLocaleString() });
    await refreshDatabaseBackedUi();
    setRefreshKey((current) => current + 1);
  }

  function showActionResult(result: Omit<ActionResult, "timestamp">) {
    setActionResult({ ...result, timestamp: new Date().toLocaleString() });
  }

  useEffect(() => {
    if (!activeJobId) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function pollJob() {
      try {
        const response = await fetch(`/api/jobs/${activeJobId}`, { cache: "no-store", headers: authHeaders() });
        if (!response.ok) throw new Error(`Job API returned ${response.status}`);

        const data = await response.json();
        if (cancelled) return;

        const nextJobView: JobView = {
          id: data.job.id,
          ticketId: data.evidence?.ticketId ?? data.evidence?.ticket?.id ?? null,
          evidenceId: data.evidence?.id ?? null,
          status: data.job.status,
          type: data.job.type,
          error: data.job.error,
          result: data.job.result,
          summary: data.summary,
          evidence: data.evidence
            ? {
                status: data.evidence.status,
                amount: data.evidence.amount,
                currency: data.evidence.currency,
                documentType: data.evidence.documentType,
                documentDate: data.evidence.documentDate,
                counterparty: data.evidence.counterparty,
                extractedFacts: data.evidence.extractedFacts,
                proposedTreatment: data.evidence.proposedTreatment,
                clarificationQuestions: data.evidence.clarificationQuestions
              }
            : null
        };

        setJobView(nextJobView);

        if (data.job.status === "COMPLETED") {
          setTicketDraft((current) => mergeAiExtractionIntoDraft(current, nextJobView));
          setUploadStatus({
            label: "Agent review complete",
            detail: "AI filled the review form. Confirm the facts and answer required questions before MIC review.",
            state: "success"
          });
          return;
        }

        if (data.job.status === "FAILED") {
          setUploadStatus({
            label: "Agent job failed",
            detail: data.job.error ?? "The worker reported an unknown error.",
            state: "error"
          });
          return;
        }

        timer = setTimeout(pollJob, 2000);
      } catch (error) {
        if (cancelled) return;
        setUploadStatus({
          label: "Job polling paused",
          detail: error instanceof Error ? error.message : "Could not fetch job status.",
          state: "error"
        });
      }
    }

    pollJob();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeJobId, currentUser.id]);

  function openUploadPicker() {
    fileInputRef.current?.click();
  }

  async function handleFileSelected(fileList: FileList | null | undefined) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;

    const selectedNames = files.map((file) => file.name).join(", ");
    setSelectedFileName(selectedNames);
    setUploadProgress(0);
    setUploadStatus({
      label: "Uploading evidence",
      detail: `${files.length} file(s) are being sent to one ticket. Keep this page open until upload completes.`,
      state: "loading"
    });

    const formData = new FormData();
    for (const file of files) {
      formData.append("files", file);
    }
    formData.append("ticketType", ticketDraft.type);
    formData.append("title", ticketDraft.title || files[0].name);
    formData.append("transactionDate", ticketDraft.transactionDate);
    formData.append("amount", ticketDraft.amount);
    formData.append("currency", ticketDraft.currency);
    formData.append("description", ticketDraft.description);
    formData.append("paymentMethod", ticketDraft.paymentMethod);
    formData.append("paidBy", ticketDraft.paidBy);
    formData.append("category", ticketDraft.category);

    try {
      const data = await uploadFilesWithProgress(formData, (progress) => {
        setUploadProgress(progress);
        setUploadStatus({
          label: `Uploading evidence ${Math.round(progress)}%`,
          detail: `${files.length} file(s) are being sent to one ticket.`,
          state: "loading"
        });
      });
      setUploadProgress(null);
      setActiveJobId(data.job.id);
      setJobView({
        id: data.job.id,
        ticketId: data.ticket.id,
        evidenceId: data.evidence.id,
        status: data.job.status,
        type: data.job.type,
        summary: null,
        evidence: { status: data.evidence.status }
      });
      setUploadStatus({
        label: "Evidence uploaded",
        detail: buildUploadDetail(data),
        state: data.duplicateWarnings?.length ? "error" : "success"
      });
      await refreshAppData({
        message: data.message ?? "Evidence uploaded. AI processing has started.",
        state: data.duplicateWarnings?.length ? "error" : "success",
        affected: data.affected ?? { ticketId: data.ticket.id, evidenceId: data.evidence.id },
        nextActions: [{ label: "Open ticket", target: "ticket", id: data.ticket.id }]
      });
    } catch (error) {
      setUploadProgress(null);
      setUploadStatus({
        label: "Upload needs backend",
        detail:
          error instanceof Error
            ? `${error.message}. Start PostgreSQL and run migrations, then try again.`
            : "Start PostgreSQL and run migrations, then try again.",
        state: "error"
      });
    }
  }

  function uploadFilesWithProgress(formData: FormData, onProgress: (progress: number) => void) {
    return new Promise<any>((resolve, reject) => {
      const request = new XMLHttpRequest();

      request.open("POST", "/api/uploads");
      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        onProgress((event.loaded / event.total) * 100);
      };
      request.onload = () => {
        if (request.status < 200 || request.status >= 300) {
          reject(new Error(`Upload API returned ${request.status}`));
          return;
        }

        try {
          resolve(JSON.parse(request.responseText));
        } catch {
          reject(new Error("Upload API returned invalid JSON"));
        }
      };
      request.onerror = () => reject(new Error("Upload network request failed"));
      request.onabort = () => reject(new Error("Upload was cancelled"));
      request.send(formData);
    });
  }

  function buildUploadDetail(data: any) {
    const fileCount = data.uploadedFiles?.length ?? 1;
    const jobCount = data.jobs?.length ?? 1;
    const duplicateCount = data.duplicateWarnings?.length ?? 0;
    const base = `Created ticket ${data.ticket.id} with ${fileCount} file(s) and ${jobCount} agent job(s).`;

    if (!duplicateCount) return base;
    return `${base} ${duplicateCount} possible duplicate file(s) were detected.`;
  }

  function handleApprovalAction(item: ApprovalItem, action: ApprovalAction) {
    if (action === "changed") {
      refreshAppData({
        message: "MIC decision saved. Related queues and records were refreshed.",
        state: "success",
        nextActions: [{ label: "Open journal", target: "journal" }]
      });
      return;
    }

    if (action === "review") {
      setActiveSection("Approvals");
      return;
    }

    if (action === "openTicket" && item.ticketId) {
      handleOpenTicket(item.ticketId);
    }
  }

  async function handleCancelCurrentTicket() {
    const ticketId = jobView?.ticketId;

    if (!ticketId) {
      resetCurrentTicket();
      return;
    }

    try {
      await cancelTicket(ticketId);
      resetCurrentTicket();
      setUploadStatus({
        label: "Ticket cancelled",
        detail: "The uploaded evidence was withdrawn before MIC review.",
        state: "success"
      });
      await refreshAppData({
        message: "Ticket cancelled. Pending approvals and evidence were rejected.",
        state: "success",
        affected: { ticketId },
        nextActions: [{ label: "Open Tickets", target: "ticket", id: ticketId }]
      });
    } catch (error) {
      setUploadStatus({
        label: "Cancel failed",
        detail: error instanceof Error ? error.message : "Could not cancel the current ticket.",
        state: "error"
      });
    }
  }

  async function handleStartOver() {
    const ticketId = jobView?.ticketId;

    try {
      if (ticketId) await cancelTicket(ticketId);
      resetCurrentTicket();
      setUploadStatus({
        label: "Ready for reupload",
        detail: "Previous draft was withdrawn. Choose a new file to continue.",
        state: "idle"
      });
      await refreshAppData({
        message: "Previous draft withdrawn. Choose a new file to continue.",
        state: "success",
        affected: ticketId ? { ticketId } : undefined
      });
      setTimeout(() => fileInputRef.current?.click(), 0);
    } catch (error) {
      setUploadStatus({
        label: "Reupload failed",
        detail: error instanceof Error ? error.message : "Could not withdraw the current ticket before reupload.",
        state: "error"
      });
    }
  }

  function resetCurrentTicket() {
    setActiveJobId(null);
    setJobView(null);
    setSelectedFileName("");
    setUploadProgress(null);
    setTicketDraft(createEmptyTicketDraft());
  }

  async function cancelTicket(ticketId: string) {
    const response = await fetch(`/api/tickets/${ticketId}`, {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ action: "cancel" })
    });

    if (!response.ok) throw new Error(`Cancel ticket returned ${response.status}`);
  }

  async function handleSubmitClarification(answers: Array<Record<string, unknown>>) {
    const evidenceId = jobView?.evidenceId;

    if (!evidenceId) {
      setUploadStatus({
        label: "Clarification not sent",
        detail: "The current job does not have a linked evidence ID yet.",
        state: "error"
      });
      return;
    }

    try {
      const response = await fetch(`/api/evidence/${evidenceId}/clarification`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ answers })
      });

      if (!response.ok) throw new Error(`Clarification API returned ${response.status}`);

      const data = await response.json();
      setJobView((current) =>
        current
          ? {
              ...current,
              evidence: {
                ...current.evidence,
                status: data.evidence.status
              }
            }
          : current
      );
      setActiveSection("Approvals");
      setUploadStatus({
        label: "Sent to MIC review",
        detail: `Approval request ${data.approval.id} created.`,
        state: "success"
      });
      await refreshAppData({
        message: data.message ?? "Declaration submitted. MIC approval request created.",
        state: "success",
        affected: data.affected ?? { approvalId: data.approval.id, evidenceId },
        nextActions: [
          { label: "Open Approvals", target: "approvals", id: data.approval.id },
          ...(data.approval.ticketId ? [{ label: "Open ticket", target: "ticket" as const, id: data.approval.ticketId }] : [])
        ]
      });
    } catch (error) {
      setUploadStatus({
        label: "Clarification failed",
        detail: error instanceof Error ? error.message : "Could not submit clarification.",
        state: "error"
      });
    }
  }

  function handleNavSelect(item: string) {
    setActiveSection(item);
  }

  function handleOpenTicket(ticketId: string) {
    setSelectedTicketId(ticketId);
    setActiveSection("Tickets");
  }

  function handleOpenTransaction(transactionId: string) {
    setSelectedTransactionId(transactionId);
    setActiveSection("Transactions");
  }

  function handleNextAction(action: NonNullable<ActionResult["nextActions"]>[number]) {
    if (action.target === "ticket" && action.id) {
      handleOpenTicket(action.id);
      return;
    }
    if (action.target === "transaction" && action.id) {
      handleOpenTransaction(action.id);
      return;
    }
    if (action.target === "approvals") setActiveSection("Approvals");
    if (action.target === "journal") setActiveSection("Journal");
    if (action.target === "financialStatements") setActiveSection("Financial Statements");
    if (action.target === "dashboard") setActiveSection("Dashboard");
    if (action.target === "users") setActiveSection("Users");
  }

  if (!currentUser.id) {
    return (
      <SignInPage
        email={loginEmail}
        error={loginError}
        onEmailChange={setLoginEmail}
        onLogin={handleLogin}
        onPasswordChange={setLoginPassword}
        password={loginPassword}
        state={loginState}
      />
    );
  }

  return (
    <AppShell
      activeSection={activeSection}
      currentUser={currentUser}
      isAssistantOpen={isAssistantOpen}
      isNavOpen={isNavOpen}
      onLogout={handleLogout}
      onNavSelect={handleNavSelect}
      onToggleAssistant={() => setIsAssistantOpen((current) => !current)}
      onToggleNav={() => setIsNavOpen((current) => !current)}
    >
      <main className="workspace">
        <section className="pageHeader">
          <div>
            <p className="eyebrow">Lightcone FRR system</p>
            <h1>AI-assisted accounting workbench</h1>
          </div>
          <div className="entityPill">
            <span>Entity</span>
            <strong>{entityName}</strong>
          </div>
        </section>

        {activeSection === "Dashboard" ? <StatStrip stats={stats} /> : null}
        {actionResult ? <ActionResultPanel result={actionResult} onAction={handleNextAction} /> : null}

        <ModuleView
          activeSection={activeSection}
          accountingOptions={accountingOptions}
          approvals={approvals}
          fileInputRef={fileInputRef}
          jobView={jobView}
          onApprovalAction={handleApprovalAction}
          onTicketDraftChange={setTicketDraft}
          onFileSelected={handleFileSelected}
          onCancelTicket={handleCancelCurrentTicket}
          onStartOver={handleStartOver}
          onOpenTicket={handleOpenTicket}
          onOpenTransaction={handleOpenTransaction}
          onGlobalRefresh={refreshAppData}
          onActionResult={showActionResult}
          currentUser={currentUser}
          onSubmitClarification={handleSubmitClarification}
          onUploadClick={openUploadPicker}
          selectedFileName={selectedFileName}
          selectedTransactionId={selectedTransactionId}
          selectedTicketId={selectedTicketId}
          ticketDraft={ticketDraft}
          uploadProgress={uploadProgress}
          uploadStatus={uploadStatus}
          refreshKey={refreshKey}
        />
      </main>
    </AppShell>
  );
}

function SignInPage({
  email,
  error,
  onEmailChange,
  onLogin,
  onPasswordChange,
  password,
  state
}: {
  email: string;
  error: string;
  onEmailChange: (value: string) => void;
  onLogin: (email: string, password: string) => void;
  onPasswordChange: (value: string) => void;
  password: string;
  state: "idle" | "loading" | "error";
}) {
  const demoAccounts = [
    { label: "Ordinary User", email: "ordinary.user@example.local", password: "ordinary123", detail: "Create and declare own tickets" },
    { label: "MIC Finance", email: "mic.finance@example.local", password: "mic123", detail: "Approve, journal, and review reports" },
    { label: "Technology Admin", email: "admin@example.local", password: "admin123", detail: "Manage database user accounts" }
  ];

  function submitLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onLogin(email, password);
  }

  function fillDemoAccount(account: (typeof demoAccounts)[number]) {
    onEmailChange(account.email);
    onPasswordChange(account.password);
  }

  return (
    <main className="signinPage">
      <section className="signinBrandPanel">
        <div className="signinBrand">
          <div className="brandMark">FR</div>
          <span>FRR AI Accounting</span>
        </div>
        <div>
          <p className="eyebrow">Lightcone FRR system</p>
          <h1>Sign in to the accounting workbench</h1>
          <p>
            Upload evidence, answer AI-generated declarations, and keep MIC Finance approvals and journals inside one audited workflow.
          </p>
        </div>
        <div className="signinRoleGrid">
          <span>Ordinary users see only their own tickets.</span>
          <span>MIC Finance controls approvals, journals, transactions, and financial statements.</span>
          <span>Technology Admin manages user accounts only.</span>
        </div>
      </section>

      <section className="signinCard" aria-label="Sign in">
        <div>
          <p className="eyebrow">Secure login</p>
          <h2>Use your database account</h2>
          <p className="muted">Session is stored in an HTTP-only cookie after password check.</p>
        </div>
        <form className="signinForm" onSubmit={submitLogin}>
          <label>
            Email
            <input autoComplete="username" onChange={(event) => onEmailChange(event.target.value)} placeholder="name@example.local" type="email" value={email} />
          </label>
          <label>
            Password
            <input autoComplete="current-password" onChange={(event) => onPasswordChange(event.target.value)} placeholder="Password" type="password" value={password} />
          </label>
          <button className="primaryButton" disabled={state === "loading"} type="submit">
            {state === "loading" ? "Signing in" : "Sign in"}
          </button>
          {error ? <div className="notice error">{error}</div> : null}
        </form>

        <div className="demoLoginList">
          <strong>Demo accounts</strong>
          {demoAccounts.map((account) => (
            <button className="demoLoginButton" key={account.email} onClick={() => fillDemoAccount(account)} type="button">
              <span>{account.label}</span>
              <small>{account.detail}</small>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function ActionResultPanel({
  onAction,
  result
}: {
  onAction: (action: NonNullable<ActionResult["nextActions"]>[number]) => void;
  result: ActionResult;
}) {
  return (
    <section className={`actionResultPanel ${result.state}`}>
      <div>
        <p className="eyebrow">Action result</p>
        <strong>{result.message}</strong>
        <span className="muted">{result.timestamp}</span>
      </div>
      {result.affected ? (
        <div className="affectedList">
          {Object.entries(result.affected)
            .filter(([, value]) => value)
            .map(([key, value]) => (
              <span key={key}>
                {formatAffectedLabel(key)} <strong>{value}</strong>
              </span>
            ))}
        </div>
      ) : null}
      {result.nextActions?.length ? (
        <div className="queueActions">
          {result.nextActions.map((action) => (
            <button className="secondaryButton compactButton" key={`${action.target}-${action.id ?? action.label}`} onClick={() => onAction(action)} type="button">
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function formatAffectedLabel(value: string) {
  return value
    .replace(/Id$/, "")
    .replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)
    .replace(/^./, (letter) => letter.toUpperCase());
}

function createEmptyTicketDraft(): TicketDraft {
  return {
    type: "EXPENSE_CLAIM",
    title: "",
    transactionDate: "",
    amount: "",
    currency: "HKD",
    description: "",
    paymentMethod: "",
    paidBy: "",
    category: ""
  };
}

function mergeAiExtractionIntoDraft(current: TicketDraft, jobView: JobView): TicketDraft {
  const maker = parseJson(jobView.summary?.maker) ?? parseModelFromFacts(jobView.evidence?.extractedFacts, "evidenceInterpreter") ?? parseModelFromFacts(jobView.evidence?.extractedFacts, "maker");
  const treatment = parseJson(jobView.summary?.accountingTreatment) ?? parseModelFromFacts(jobView.evidence?.proposedTreatment, "accountingTreatment");

  return {
    ...current,
    title: current.title || buildDraftTitle(maker, current.title),
    transactionDate: current.transactionDate || formatDate(maker?.date ?? jobView.evidence?.documentDate),
    amount: current.amount || stringValue(maker?.amount ?? jobView.evidence?.amount),
    currency: current.currency || stringValue(maker?.currency ?? jobView.evidence?.currency) || "HKD",
    description: current.description || stringValue(maker?.description ?? maker?.raw_text_summary),
    category: current.category || stringValue(treatment?.category ?? maker?.category),
    paidBy: current.paidBy || stringValue(maker?.counterparty ?? jobView.evidence?.counterparty)
  };
}

function parseJson(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseModelFromFacts(value: unknown, key: string) {
  if (!value || typeof value !== "object") return null;
  const model = (value as Record<string, unknown>)[key];
  if (!model || typeof model !== "object") return null;
  const content = (model as { message?: { content?: unknown } }).message?.content;
  return parseJson(content);
}

function buildDraftTitle(maker: Record<string, unknown> | null, fallback: string) {
  const documentType = stringValue(maker?.document_type) || "Evidence";
  const counterparty = stringValue(maker?.counterparty);
  const amount = stringValue(maker?.amount);
  if (counterparty && amount) return `${documentType} - ${counterparty} - ${amount}`;
  if (counterparty) return `${documentType} - ${counterparty}`;
  return fallback;
}

function stringValue(value: unknown) {
  const text = String(value ?? "").trim();
  return text || "";
}

function formatDate(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
}
