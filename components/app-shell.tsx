import { AiAssistantPanel } from "@/components/ai-assistant-panel";
import type { AppUser } from "@/components/workbench-client";

const navGroups = [
  {
    label: "Workflow",
    items: ["Dashboard", "New Ticket", "Tickets", "Transactions", "Approvals", "Journal", "Financial Statements"]
  },
  {
    label: "System",
    items: ["Users"]
  }
];

const navByRole: Record<AppUser["role"], string[]> = {
  ORDINARY_USER: ["Dashboard", "New Ticket", "Tickets"],
  MIC_FINANCE: ["Dashboard", "New Ticket", "Tickets", "Transactions", "Approvals", "Journal", "Financial Statements"],
  TECHNOLOGY_ADMIN: ["Dashboard", "Users"]
};

type AppShellProps = {
  activeSection: string;
  currentUser: AppUser;
  isAssistantOpen: boolean;
  isNavOpen: boolean;
  children: React.ReactNode;
  onLogout: () => void;
  onNavSelect: (item: string) => void;
  onToggleAssistant: () => void;
  onToggleNav: () => void;
};

export function AppShell({
  activeSection,
  children,
  currentUser,
  isAssistantOpen,
  isNavOpen,
  onLogout,
  onNavSelect,
  onToggleAssistant,
  onToggleNav
}: AppShellProps) {
  const assistantVisible = Boolean(currentUser.id) && isAssistantOpen;
  const shellClassName = ["shell", assistantVisible ? "" : "assistantClosed", isNavOpen ? "" : "navClosed"].filter(Boolean).join(" ");
  const allowedNav = navByRole[currentUser.role] ?? navByRole.ORDINARY_USER;

  return (
    <div className={shellClassName}>
      <header className="topbar">
        <div className="brand">
          <button
            aria-label={isNavOpen ? "Hide menu" : "Show menu"}
            className="iconButton"
            onClick={onToggleNav}
            title={isNavOpen ? "Hide menu" : "Show menu"}
          >
            <span className="menuGlyph" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </button>
          <div className="brandMark">FR</div>
          <span>FRR AI Accounting</span>
        </div>
        <div className="topActions">
          <span className="statusPill">
            Signed in <strong>{currentUser.name}</strong>
          </span>
          <button className="secondaryButton compactButton" onClick={onLogout} type="button">
            Logout
          </button>
          <button
            aria-label={isAssistantOpen ? "Hide AI panel" : "Show AI panel"}
            className="iconButton"
            onClick={onToggleAssistant}
            title={isAssistantOpen ? "Hide AI panel" : "Show AI panel"}
          >
            <span className="panelGlyph" aria-hidden="true">
              <span />
              <span />
            </span>
          </button>
        </div>
      </header>

      {isNavOpen ? (
        <aside className="nav" aria-label="Primary navigation">
          {navGroups.map((group) => {
            const items = group.items.filter((item) => allowedNav.includes(item));
            if (items.length === 0) return null;

            return (
              <div key={group.label}>
                <div className="navGroupLabel">{group.label}</div>
                {items.map((item) => (
                <button
                  className={`navItem ${item === activeSection ? "active" : ""}`}
                  key={item}
                  onClick={() => onNavSelect(item)}
                >
                  {item}
                </button>
                ))}
              </div>
            );
          })}
        </aside>
      ) : null}

      {children}

      {assistantVisible ? <AiAssistantPanel currentUser={currentUser} /> : null}
    </div>
  );
}
