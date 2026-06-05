"use client";

import { useCallback, useEffect, useState } from "react";
import type { ActionResult, AppUser, AppUserRole } from "@/components/workbench-client";

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: AppUserRole;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
};

type UserDraft = {
  id?: string;
  email: string;
  name: string;
  password?: string;
  role: AppUserRole;
};

const emptyDraft: UserDraft = {
  email: "",
  name: "",
  role: "ORDINARY_USER"
};

export function UsersAdmin({
  currentUser,
  onActionResult,
  onGlobalRefresh,
  refreshKey = 0
}: {
  currentUser: AppUser;
  onActionResult: (result: Omit<ActionResult, "timestamp">) => void;
  onGlobalRefresh: (result?: Omit<ActionResult, "timestamp">) => Promise<void>;
  refreshKey?: number;
}) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [draft, setDraft] = useState<UserDraft>(emptyDraft);
  const [state, setState] = useState<"idle" | "loading" | "saving" | "saved" | "error" | "forbidden">("loading");

  const loadUsers = useCallback(async () => {
    setState("loading");
    try {
      const response = await fetch("/api/users", {
        cache: "no-store",
        headers: { "X-User-Id": currentUser.id }
      });
      if (response.status === 403) {
        setState("forbidden");
        return;
      }
      if (!response.ok) throw new Error(`Users API returned ${response.status}`);

      const data = await response.json();
      setUsers(data.users ?? []);
      setState("idle");
    } catch {
      setState("error");
    }
  }, [currentUser.id]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers, refreshKey]);

  function updateDraft(field: keyof UserDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function editUser(user: UserRow) {
    setDraft({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    });
  }

  async function saveUser() {
    if (!draft.email.trim() || !draft.name.trim()) {
      setState("error");
      return;
    }

    setState("saving");
    const url = draft.id ? `/api/users/${draft.id}` : "/api/users";
    const method = draft.id ? "PATCH" : "POST";

    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "X-User-Id": currentUser.id },
        body: JSON.stringify(draft)
      });
      if (response.status === 403) {
        setState("forbidden");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Save user returned ${response.status}`);

      setDraft(emptyDraft);
      setState("saved");
      await loadUsers();
      await onGlobalRefresh({
        message: data.message ?? "User account saved.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch {
      onActionResult({ message: "Could not save user account.", state: "error" });
      setState("error");
    }
  }

  async function setDisabled(user: UserRow, disabled: boolean) {
    setState("saving");
    try {
      const response = await fetch(`/api/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-User-Id": currentUser.id },
        body: JSON.stringify({ disabled })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Disable user returned ${response.status}`);
      setState("saved");
      await loadUsers();
      await onGlobalRefresh({
        message: data.message ?? "User status updated.",
        state: "success",
        affected: data.affected,
        nextActions: data.nextActions
      });
    } catch {
      onActionResult({ message: "Could not update user status.", state: "error" });
      setState("error");
    }
  }

  if (state === "forbidden") {
    return (
      <section className="card">
        <div className="cardHeader">
          <div>
            <p className="eyebrow">Restricted</p>
            <h2>Users</h2>
          </div>
        </div>
        <div className="cardBody">
          <div className="notice idle">Only Technology Admin can manage user accounts.</div>
        </div>
      </section>
    );
  }

  return (
    <section className="card">
      <div className="cardHeader">
        <div>
          <p className="eyebrow">Technology Admin</p>
          <h2>User accounts</h2>
        </div>
        <span className="statusPill">
          Users <strong>{users.length}</strong>
        </span>
      </div>
      <div className="cardBody">
        <div className="managerCrudPanel">
          <div>
            <p className="eyebrow">{draft.id ? "Edit user" : "Create user"}</p>
            <h3>{draft.id ? "Update account" : "New account"}</h3>
            <p className="muted">Accounts are disabled instead of deleted so the audit trail remains intact.</p>
          </div>
          <div className="ticketForm managerCrudForm">
            <label>
              Name
              <input value={draft.name} onChange={(event) => updateDraft("name", event.target.value)} placeholder="User name" />
            </label>
            <label>
              Email
              <input value={draft.email} onChange={(event) => updateDraft("email", event.target.value)} placeholder="name@example.local" />
            </label>
            <label>
              Role
              <select value={draft.role} onChange={(event) => updateDraft("role", event.target.value)}>
                <option value="ORDINARY_USER">Ordinary User</option>
                <option value="MIC_FINANCE">MIC Finance</option>
                <option value="TECHNOLOGY_ADMIN">Technology Admin</option>
              </select>
            </label>
            <label>
              Password
              <input value={draft.password ?? ""} onChange={(event) => updateDraft("password", event.target.value)} placeholder={draft.id ? "Leave blank to keep current" : "Password for database login"} />
            </label>
          </div>
          <div className="queueActions">
            <button className="primaryButton" disabled={state === "saving"} onClick={saveUser} type="button">
              {draft.id ? "Save user" : "Create user"}
            </button>
            {draft.id ? (
              <button className="secondaryButton" onClick={() => setDraft(emptyDraft)} type="button">
                Cancel edit
              </button>
            ) : null}
          </div>
          {state === "saved" ? <div className="notice success">User account saved.</div> : null}
          {state === "error" ? <div className="notice error">Could not save user account.</div> : null}
        </div>

        <div className="userTable" role="table" aria-label="User accounts">
          <div className="userHeader" role="row">
            <span>Name</span>
            <span>Email</span>
            <span>Role</span>
            <span>Status</span>
            <span>Actions</span>
          </div>
          {users.map((user) => (
            <div className={user.disabled ? "userRow disabledUserRow" : "userRow"} key={user.id} role="row">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
              <span>{formatRole(user.role)}</span>
              <span>{user.disabled ? "Disabled" : "Active"}</span>
              <span className="rowActions">
                <button className="secondaryButton compactButton" onClick={() => editUser(user)} type="button">
                  Edit
                </button>
                <button className="secondaryButton compactButton" onClick={() => setDisabled(user, !user.disabled)} type="button">
                  {user.disabled ? "Enable" : "Disable"}
                </button>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function formatRole(role: string) {
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
