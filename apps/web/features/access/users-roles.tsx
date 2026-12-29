"use client";
// Users & roles (04-01 Roles and permissions, 04-02 a person's access, 04-03 grant a role;
// AUTH-013, RBAC-001 to RBAC-006). The database decides every change (design v16 11.5 to
// 11.17): this screen shows what the server answers, never guesses from a role's name, and is
// never optimistic. A grant may come back granted (201), as a request for a second approval
// (202), or refused with its reason (403).
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Check, Info, Lock, Search, TriangleAlert, Plus, Save } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Label } from "@/components/ui/label";
import {
  Busy,
  EmptyState,
  NoMatch,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad, type Loaded } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listBranches, type Branch } from "@/features/organization/org-client";
import { formatDateTime } from "@/features/security/format";
import {
  disableUser,
  enableUser,
  grantRole,
  isPending,
  listPermissions,
  listRoles,
  listRoleHolders,
  listUserRoles,
  listStatusChanges,
  listUsers,
  getUser,
  revokeRole,
  signOutEverywhere,
  forgetTrustedBrowsers,
  recoverAccount,
  changeRolePermissions,
  createRole,
  updateRole,
  retireRole,
  type Recovery,
  type StatusChange,
  type DisableBody,
  type EnableBody,
  type Account,
  type Grant,
  type Permission,
  type Role,
  type UserStatus,
} from "./access-client";
import { effectivePermissions, grantNeedsApproval, refusalMessage } from "./access-logic";
import { SuspensionRequestCard } from "./suspension-request";

const initials = (name: string) =>
  Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim()))
    .map((s) => s.segment)
    .filter((_, i, all) => i === 0 || all[i - 1] === " ")
    .filter((c) => c !== " ")
    .slice(0, 2)
    .join("")
    .toUpperCase();

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-ac-primary-soft text-[12px] font-semibold text-ac-primary-soft-fg">
      {initials(name)}
    </span>
  );
}

function Tick({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      role="img"
      aria-label={`${label}: ${on ? "yes" : "no"}`}
      className={cn("grid size-5 place-items-center rounded border", on ? "border-ac-primary bg-ac-primary text-ac-primary-fg" : "border-ac-border")}
    >
      {on && <Check aria-hidden="true" className="size-3.5" />}
    </span>
  );
}

function Tag({ children, tone }: { children: string; tone?: "sensitive" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-md border px-2 text-[12px] font-medium whitespace-nowrap",
        tone === "sensitive" ? "border-ac-warning/60 text-ac-warning" : "border-ac-border text-ac-fg-2",
      )}
    >
      {children}
    </span>
  );
}

function Note({ tone, title, children }: { tone: "info" | "warning" | "lock"; title: string; children: React.ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : tone === "lock" ? Lock : Info;
  return (
    <div className={cn("flex gap-3 rounded-lg px-4 py-3 text-[13px]", tone === "warning" ? "bg-ac-warning-soft" : "bg-ac-info-soft")}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone === "warning" ? "text-ac-warning" : "text-ac-info")} />
      <div className="grid gap-0.5">
        <p className="font-semibold text-ac-fg">{title}</p>
        <div className="text-ac-fg-2">{children}</div>
      </div>
    </div>
  );
}

/** A wide table's sideways scroll, reachable by keyboard (WCAG 2.1.1). */
function Scroll({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
      {children}
    </div>
  );
}

const thClass = "px-4 py-2.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase";
const tdClass = "px-4 py-3 align-middle";

// ---- 04-01 Roles and permissions ----

type Draft = { use: Set<string>; assign: Set<string> };

/** How many pairs differ between a role and a draft of it. */
const changeCount = (use: Set<string>, assign: Set<string>, d: Draft) =>
  [...d.use].filter((c) => !use.has(c)).length +
  [...use].filter((c) => !d.use.has(c)).length +
  [...d.assign].filter((c) => !assign.has(c)).length +
  [...assign].filter((c) => !d.assign.has(c)).length;

/** The draft as the API takes it: sorted by code, then kind. */
const pairsOf = (d: Draft) =>
  [...[...d.use].map((code) => ({ code, kind: "use" as const })), ...[...d.assign].map((code) => ({ code, kind: "may_assign" as const }))].sort(
    (a, b) => a.code.localeCompare(b.code) || a.kind.localeCompare(b.kind),
  );

/** Roles & permissions (04-01). With access.roles.assign, a role's permission set can be edited
 * (IMP-218, RBAC-003): every catalogue code, use and may assign apart, saved against the version
 * shown; a gated change becomes a request for a second administrator. The database decides. */
export function RolesPanel({
  api,
  canEdit = false,
  canSeeHolders = false,
  timeZone = "Asia/Kolkata",
}: {
  api: ApiClient;
  canEdit?: boolean;
  /** The caller holds users.view as well as access.roles.view: the role's holders are shown (D-77). */
  canSeeHolders?: boolean;
  timeZone?: string;
}) {
  const [state, reload] = useLoad(async () => {
    const [roles, perms] = await Promise.all([listRoles(api), listPermissions(api)]);
    if (roles.kind !== "ok") return roles;
    if (perms.kind !== "ok") return perms;
    return { kind: "ok" as const, data: { roles: roles.data, perms: perms.data } };
  }, [api]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"create" | "details" | "retire" | null>(null);
  const [find, setFind] = useState("");

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading roles" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const { perms } = state.data;
  // Retired roles are kept for history, after the active ones (D-02b).
  const roles = [...state.data.roles.filter((r) => r.status !== "retired"), ...state.data.roles.filter((r) => r.status === "retired")];
  if (roles.length === 0) return <EmptyState title="No roles yet" />;
  const role = roles.find((r) => r.id === selected) ?? roles[0]!;
  const needle = find.trim().toLowerCase();
  const shownRoles = needle ? roles.filter((r) => r.name.toLowerCase().includes(needle)) : roles;
  const active = role.status !== "retired";
  const catalogue = new Map(perms.map((p) => [p.code, p]));
  const use = new Set(role.permissions.map((p) => p.code));
  const assign = new Set(role.mayAssign);
  // While editing, every catalogue code is offered; otherwise the role's own.
  const codes = draft ? perms.map((p) => p.code).sort() : Array.from(new Set([...use, ...assign])).sort();
  const sensitive = codes.some((c) => (draft ? draft.use.has(c) || draft.assign.has(c) : true) && catalogue.get(c)?.sensitive);
  const changes = draft ? changeCount(use, assign, draft) : 0;

  const pick = (id: string) => {
    if (draft && changes > 0) return setProblem("Save or discard your changes first.");
    setDraft(null);
    setProblem(null);
    setSelected(id);
  };
  const toggle = (kind: keyof Draft, code: string) =>
    setDraft((d) => {
      if (!d) return d;
      const next = new Set(d[kind]);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return { ...d, [kind]: next };
    });
  async function save() {
    if (!draft) return;
    setSaving(true);
    setProblem(null);
    const r = await changeRolePermissions(api, role.id, role.version, pairsOf(draft));
    setSaving(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      // Outcomes are toasts (D-68); a refused save stays beside the editor.
      toasts.success(
        isPending(r.data)
          ? {
              title: "Sent for approval",
              description: `This change needs a second approval. A request was created under Security requests; ${role.name} stays as it is until it is approved.`,
            }
          : { title: "Permissions saved", description: `${role.name} saved. Holders get the new permissions at their next request.` },
      );
      return reload();
    }
    setProblem(
      r.kind === "forbidden"
        ? refusalMessage(r.code)
        : r.kind === "stale"
          ? `${role.name} changed since you opened it. Discard, then edit again.`
          : r.kind === "conflict" && r.code === "no_change"
            ? "Nothing to save: the permissions are the same as now."
            : failMessage(r),
    );
  }

  return (
    // The role library (Roles.dc.html L1094-1140; UX-B-034): 290px, sticky under the top bar on wide
    // screens, with a search over the role names.
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
      <section aria-labelledby="roles-h" className={cn(cardClass, "min-w-0 lg:sticky lg:top-[84px]")}>
        <div className="grid gap-3 border-b border-ac-border px-5 py-4">
          <div className="grid min-w-0">
            <h2 id="roles-h" className="text-[15px] font-semibold text-ac-fg">
              Roles
            </h2>
            <p className="text-[13px] text-ac-muted">Pick a role to see its permissions</p>
          </div>
          {canEdit && (
            <button type="button" className={cn(primaryClass, "w-full")} onClick={() => setDialog("create")}>
              <Plus aria-hidden="true" className="size-4" />
              New custom role
            </button>
          )}
        </div>
        <div className="border-b border-ac-border px-3 py-2.5">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
            <input type="search" aria-label="Search roles" placeholder="Search roles" value={find} maxLength={60} onChange={(e) => setFind(e.target.value)} className={cn(inputClass, "h-8 pl-8 text-[13px]")} />
          </div>
        </div>
        {shownRoles.length === 0 && <p className="px-5 py-6 text-center text-[13px] text-ac-muted">No role matches</p>}
        <ul aria-label="Roles" className="divide-y divide-ac-border">
          {shownRoles.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                aria-pressed={r.id === role.id}
                onClick={() => pick(r.id)}
                className={cn(
                  "flex w-full items-center gap-3 px-5 py-3 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  r.id === role.id && "bg-ac-selected",
                )}
              >
                <Avatar name={r.name} />
                <span className="grid min-w-0 flex-1">
                  <span className="text-[14px] font-medium break-words text-ac-fg">{r.name}</span>
                  <span data-holders className="text-[12px] text-ac-muted">
                    Version {r.version} · {r.holders === 0 ? "nobody yet" : `${r.holders} ${r.holders === 1 ? "person" : "people"}`}
                  </span>
                </span>
                {r.isSystem && <Tag>Default</Tag>}
                {r.status === "retired" && <Tag>Retired</Tag>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {dialog === "create" && (
        <NewRoleDialog
          api={api}
          roles={roles.filter((r) => r.status !== "retired")}
          onClose={() => setDialog(null)}
          onCreated={(created, pending, base) => {
            setDialog(null);
            setDraft(null);
            setProblem(null);
            setSelected(created.id);
            toasts.success({
              title: "Role created",
              description: pending
                ? `${created.name} created. Its permissions from ${base} include sensitive ones, so they wait for a second administrator under Security requests.`
                : `${created.name} created. Based on ${base}. Assign people from the list.`,
            });
            reload();
          }}
        />
      )}
      {dialog === "details" && (
        <RoleDetailsDialog
          api={api}
          role={role}
          onClose={() => setDialog(null)}
          onSaved={(r) => {
            setDialog(null);
            toasts.success({ title: "Role details saved", description: `${r.name} saved.` });
            reload();
          }}
        />
      )}
      {dialog === "retire" && (
        <ConfirmDialog
          title={`Retire ${role.name}?`}
          description="No one holds this role. Once retired it is kept for history, and it can't be granted, changed or brought back."
          submitLabel="Retire role"
          run={() => retireRole(api, role.id)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            // No Undo: a retired role can't be brought back.
            toasts.success({ title: "Role retired", description: `${role.name} retired.` });
            reload();
          }}
        />
      )}

      <section aria-labelledby="role-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ac-border px-5 py-4">
          <h2 id="role-h" className="text-[15px] font-semibold text-ac-fg">
            {role.name}
          </h2>
          {role.isSystem ? <Tag>Default</Tag> : <Tag>Custom</Tag>}
          {!active && <Tag>Retired</Tag>}
          {sensitive && <Tag tone="sensitive">Sensitive role</Tag>}
          {role.requiresTwoStep && <Tag>Two-step required</Tag>}
          {canEdit && active && !draft && (
            <button type="button" className={cn(buttonClass, "ml-auto")} aria-label={`Edit details for ${role.name}`} onClick={() => setDialog("details")}>
              Edit details
            </button>
          )}
          {canEdit && active && !draft && !role.isSystem && role.holders === 0 && (
            <button type="button" className={buttonClass} aria-label={`Retire ${role.name}`} onClick={() => setDialog("retire")}>
              Retire
            </button>
          )}
          {canEdit && active && !draft && (
            <button
              type="button"
              className={buttonClass}
              aria-label={`Edit permissions for ${role.name}`}
              onClick={() => {
                setProblem(null);
                setDraft({ use: new Set(use), assign: new Set(assign) });
              }}
            >
              Edit permissions
            </button>
          )}
          <p className="w-full text-[13px] text-ac-muted">Version {role.version}</p>
          {role.description && <p className="w-full text-[13px] break-words text-ac-fg-2">{role.description}</p>}
        </div>
        {problem && (
          <p role="alert" className="mx-5 mt-4 rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
            {problem}
          </p>
        )}
        <div className="p-5">
          <Note tone="info" title="Use and may assign are separate rights">
            <strong className="font-semibold text-ac-fg">Use</strong> lets holders do the action. <strong className="font-semibold text-ac-fg">May assign</strong> lets holders give
            that permission to others; it never lets them use it. Branch scope belongs to each grant, not to the role.
          </Note>
        </div>
        <Scroll label={`Permissions in the ${role.name} role, scrollable`}>
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <caption className="sr-only">Permissions in the {role.name} role</caption>
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>
                  Permission code
                </th>
                <th scope="col" className={thClass}>
                  What it allows
                </th>
                <th scope="col" className={thClass}>
                  Use
                </th>
                <th scope="col" className={thClass}>
                  May assign
                </th>
                <th scope="col" className={thClass}>
                  Sensitivity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {codes.map((c) => (
                <tr key={c}>
                  <th scope="row" className={cn(tdClass, "text-left font-mono text-[12px] font-normal break-words text-ac-fg")}>
                    {c}
                  </th>
                  <td className={cn(tdClass, "text-ac-fg")}>{catalogue.get(c)?.description ?? c}</td>
                  <td className={tdClass}>
                    {draft ? (
                      <input type="checkbox" checked={draft.use.has(c)} onChange={() => toggle("use", c)} aria-label={`Use ${c}`} className="size-4 accent-ac-primary" />
                    ) : (
                      <Tick on={use.has(c)} label="Use" />
                    )}
                  </td>
                  <td className={tdClass}>
                    {draft ? (
                      <input type="checkbox" checked={draft.assign.has(c)} onChange={() => toggle("assign", c)} aria-label={`May assign ${c}`} className="size-4 accent-ac-primary" />
                    ) : (
                      <Tick on={assign.has(c)} label="May assign" />
                    )}
                  </td>
                  <td className={tdClass}>{catalogue.get(c)?.sensitive && <Tag tone="sensitive">Sensitive</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
        {draft ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-ac-border bg-ac-surface-2 px-5 py-3">
            <span className="min-w-0 flex-1 text-[13px] text-ac-fg-2">
              {changes === 0
                ? "No changes yet. Adding a sensitive permission, or may assign for one, needs a second approval."
                : `${changes} permission ${changes === 1 ? "change" : "changes"} for ${role.name}. Holders get them at their next request.`}
            </span>
            <button
              type="button"
              className={buttonClass}
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setProblem(null);
              }}
            >
              Discard
            </button>
            {changes > 0 && (
              <button type="button" className={primaryClass} disabled={saving} onClick={() => void save()}>
                <Busy icon={Save} busy={saving} label="Saving…">
                  Save changes
                </Busy>
              </button>
            )}
          </div>
        ) : (
          <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
            {codes.length} permission {codes.length === 1 ? "code" : "codes"} · sensitive codes need a second approval when granted or added to a role
          </p>
        )}
      </section>
      {canSeeHolders && <RoleHolderList key={role.id} api={api} role={role} timeZone={timeZone} />}
    </div>
  );
}

/** People with this role (D-77, UX-B-034; design 04-04): read-only; a person's grants and account are changed in their access. */
function RoleHolderList({ api, role, timeZone }: { api: ApiClient; role: Role; timeZone: string }) {
  const [state, reload] = useLoad(() => listRoleHolders(api, role.id), [api, role.id]);
  const [find, setFind] = useState("");
  const needle = find.trim().toLowerCase();
  const all = state.kind === "ok" ? state.data.data : [];
  const shown = needle
    ? all.filter((h) => [h.user.displayName, h.user.email, h.user.employee?.employeeCode ?? ""].some((v) => v.toLowerCase().includes(needle)))
    : all;
  const others = state.kind === "ok" ? state.data.others : 0;
  return (
    <section aria-labelledby="role-holders-h" className={cn(cardClass, "min-w-0 lg:col-start-2")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
        <h2 id="role-holders-h" className="text-[15px] font-semibold text-ac-fg">
          People with this role
        </h2>
        {state.kind === "ok" && all.length > 0 && (
          <label className="relative ml-auto w-full sm:w-[250px]">
            <span className="sr-only">Search people with the {role.name} role</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ac-muted" />
            <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search people" className={cn(inputClass, "pl-9")} />
          </label>
        )}
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={3} label="Loading the people with this role" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={failMessage(state)} onRetry={reload} />
        </div>
      ) : all.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ac-muted">{others > 0 ? "No one you can see holds this role." : "Nobody holds this role yet."}</p>
      ) : shown.length === 0 ? (
        <NoMatch title="No one matches">Try another name, email or employee ID.</NoMatch>
      ) : (
        <Scroll label={`People with the ${role.name} role, scrollable`}>
          <table className="w-full min-w-[780px] border-collapse text-[13px]">
            <caption className="sr-only">People with the {role.name} role</caption>
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>Person</th>
                <th scope="col" className={thClass}>Branches</th>
                <th scope="col" className={thClass}>Last sign-in</th>
                <th scope="col" className={thClass}>Two-step</th>
                <th scope="col" className={thClass}>Account</th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">View</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {shown.map((h) => (
                <tr key={h.userRoleId}>
                  <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                    <span className="flex items-center gap-3">
                      <Avatar name={h.user.displayName} />
                      <span className="grid min-w-0">
                        <span className="font-medium break-words text-ac-fg">{h.user.displayName}</span>
                        <span className="text-[12px] break-words text-ac-muted">{h.user.employee ? `${h.user.employee.employeeCode} · ${h.user.email}` : h.user.email}</span>
                      </span>
                    </span>
                  </th>
                  <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                    {h.allBranches ? "All branches" : `${h.branchIds.length} ${h.branchIds.length === 1 ? "branch" : "branches"}`}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap text-ac-fg-2")}>{h.lastSignInAt ? formatDateTime(h.lastSignInAt, timeZone) : "Never"}</td>
                  <td className={tdClass}>
                    <StatusPill status={h.user.twoStepEnabled ? "active" : "pending"} label={h.user.twoStepEnabled ? "On" : "Off"} />
                  </td>
                  <td className={tdClass}>
                    <StatusPill status={h.user.status} />
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    <a href={`/admin/users?tab=people&user=${h.user.id}`} className={buttonClass}>
                      View <span className="sr-only">{h.user.displayName}</span>
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
      {others > 0 && (
        <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
          {others} more {others === 1 ? "person holds" : "people hold"} this role outside the branches you can see.
        </p>
      )}
    </section>
  );
}

// ---- People and a person's access (04-02, 04-03) ----

type Directory = { roles: Role[] | null; perms: Permission[] | null; branches: Branch[] | null };

/** The caller's own assignment scope: the branches of their grants that carry access.roles.assign (KL-77). */
export type AssignScope = { all: boolean; branchIds: readonly string[] };
const ANY_SCOPE: AssignScope = { all: true, branchIds: [] };

export function PeoplePanel({
  api,
  selfId,
  assignScope = ANY_SCOPE,
  initialUserId,
  canRecover = false,
  canManage = false,
  timeZone = "UTC",
}: {
  api: ApiClient;
  selfId: string;
  assignScope?: AssignScope;
  /** A person to open at once, from a link (?user=<id>, KL-76). */
  initialUserId?: string;
  /** The caller holds users.recovery.manage ("Recover user accounts", D-03). */
  canRecover?: boolean;
  /** The caller holds users.manage, so may read the sign-in history and its notes (D-06). */
  canManage?: boolean;
  /** The company's time zone, for the history's times. */
  timeZone?: string;
}) {
  const [query, setQuery] = useState<{ q?: string; status?: UserStatus }>({});
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [textError, setTextError] = useState<string | undefined>();
  const [more, setMore] = useState<{ rows: Account[]; next: string | null; busy: boolean; fail?: Fail }>({ rows: [], next: null, busy: false });
  const [openId, setOpenId] = useState<string | null>(initialUserId ?? null);
  const [changed, setChanged] = useState<Record<string, Account>>({});

  // Each list load starts a generation: a "show more" answer from an older one is dropped,
  // and the server's rows replace any account changed here since.
  const generation = useRef(0);
  const [page, reload] = useLoad(async () => {
    const gen = ++generation.current;
    const r = await listUsers(api, query);
    if (r.kind === "ok" && gen === generation.current) {
      setMore({ rows: [], next: r.data.page.nextCursor ?? null, busy: false });
      setChanged({});
    }
    return r;
  }, [api, query]);
  // Roles, the catalogue and branches describe grants; each may be out of the viewer's reach.
  const [dir] = useLoad(async () => {
    const [roles, perms, branches] = await Promise.all([listRoles(api), listPermissions(api), listBranches(api)]);
    return {
      kind: "ok" as const,
      data: {
        roles: roles.kind === "ok" ? roles.data : null,
        perms: perms.kind === "ok" ? perms.data : null,
        branches: branches.kind === "ok" ? branches.data : null,
      } satisfies Directory,
    };
  }, [api]);

  function search(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (q.length === 1) {
      setTextError("Enter at least 2 characters.");
      return;
    }
    setTextError(undefined);
    setOpenId(null);
    setQuery({ ...(q ? { q } : {}), ...(status ? { status: status as UserStatus } : {}) });
  }

  async function showMore() {
    if (!more.next) return;
    const gen = generation.current;
    setMore((m) => ({ ...m, busy: true, fail: undefined }));
    const r = await listUsers(api, { ...query, cursor: more.next });
    if (gen !== generation.current) return;
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setMore((m) => ({ ...m, busy: false, fail: r }));
    setMore((m) => ({ rows: [...m.rows, ...r.data.data], next: r.data.page.nextCursor ?? null, busy: false }));
  }

  const rows = page.kind === "ok" ? [...page.data.data, ...more.rows].map((a) => changed[a.id] ?? a) : [];
  // The open person is kept in the address (?user=<id>), so it can be bookmarked or shared (KL-76).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (openId) url.searchParams.set("user", openId);
    else url.searchParams.delete("user");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [openId]);

  // A linked person may not be on the loaded page: read them on their own (KL-76).
  const [linked] = useLoad<Account | null>(
    async () => (initialUserId ? getUser(api, initialUserId) : { kind: "ok", data: null }),
    [api, initialUserId],
  );
  const linkedAccount = linked.kind === "ok" && linked.data && linked.data.id === openId ? (changed[linked.data.id] ?? linked.data) : null;
  const open = rows.find((a) => a.id === openId) ?? linkedAccount;
  const linkFailed = initialUserId !== undefined && openId === initialUserId && linked.kind !== "loading" && linked.kind !== "ok";

  return (
    <div className="grid min-w-0 gap-6">
      <section aria-labelledby="people-h" className={cn(cardClass, "min-w-0")}>
        <div className="grid gap-3 border-b border-ac-border px-5 py-4">
          <h2 id="people-h" className="text-[15px] font-semibold text-ac-fg">
            People
          </h2>
          <form role="search" aria-label="Find people" onSubmit={search} className="flex flex-wrap items-end gap-3" noValidate>
            <TextField
              label="Search people"
              hint="Name or email"
              value={text}
              maxLength={100}
              onChange={(e) => setText(e.target.value)}
              error={textError}
              className="min-w-[220px] flex-1"
            />
            <SelectField
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[
                { value: "", label: "Any status" },
                { value: "active", label: "Active" },
                { value: "invited", label: "Invited" },
                { value: "disabled", label: "Disabled" },
              ]}
              className="w-[180px]"
            />
            <button type="submit" className={cn(buttonClass, "mb-[22px]")}>
              Search
            </button>
          </form>
        </div>
        {page.kind === "loading" ? (
          <div className="p-5">
            <LoadingRows rows={4} label="Loading people" />
          </div>
        ) : page.kind !== "ok" ? (
          <div className="p-5">
            <ErrorState message={failMessage(page)} onRetry={reload} />
          </div>
        ) : rows.length === 0 ? (
          <NoMatch title="No one matches">Try another name or status.</NoMatch>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table aria-label="People list" className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead className="bg-ac-surface-2">
                  <tr>
                    <th scope="col" className={thClass}>
                      Person
                    </th>
                    <th scope="col" className={thClass}>
                      Employee ID
                    </th>
                    <th scope="col" className={thClass}>
                      Status
                    </th>
                    <th scope="col" className={thClass}>
                      Two-step
                    </th>
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ac-border">
                  {rows.map((a) => (
                    <tr key={a.id} className={cn(a.id === openId && "bg-ac-selected")}>
                      <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                        <span className="flex items-center gap-3">
                          <Avatar name={a.displayName} />
                          <span className="grid min-w-0">
                            <span className="font-medium break-words text-ac-fg">{a.displayName}</span>
                            <span className="text-[12px] break-words text-ac-muted">{a.email}</span>
                          </span>
                        </span>
                      </th>
                      <td className={cn(tdClass, "font-mono text-[12px] whitespace-nowrap text-ac-fg")}>{a.employee?.employeeCode ?? "—"}</td>
                      <td className={tdClass}>
                        <StatusPill status={a.status} />
                      </td>
                      <td className={cn(tdClass, "text-ac-fg")}>{a.twoStepEnabled ? "On" : "Off"}</td>
                      <td className={cn(tdClass, "text-right")}>
                        <button type="button" className={buttonClass} aria-expanded={a.id === openId} onClick={() => setOpenId(a.id === openId ? null : a.id)}>
                          Open <span className="sr-only">{a.displayName}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(more.next || more.fail) && (
              <div className="flex items-center gap-3 border-t border-ac-border px-5 py-3">
                {more.fail && <p className="text-[13px] text-ac-error">{failMessage(more.fail)}</p>}
                {more.next && (
                  <button type="button" className={buttonClass} disabled={more.busy} onClick={showMore}>
                    <Busy busy={more.busy} label="Loading…">
                      Show more
                    </Busy>
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {linkFailed && (
        <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft p-3 text-[13px] text-ac-fg">
          You can&apos;t open that person: they are not in your view, or the link is out of date. Search for them above.
        </p>
      )}
      {open && (
        <PersonAccess
          key={open.id}
          api={api}
          account={open}
          self={open.id === selfId}
          assignScope={assignScope}
          canRecover={canRecover}
          canManage={canManage}
          timeZone={timeZone}
          dir={dir.kind === "ok" ? dir.data : { roles: null, perms: null, branches: null }}
          onAccount={(a) => setChanged((c) => ({ ...c, [a.id]: a }))}
        />
      )}
    </div>
  );
}

type Dialog =
  | { kind: "grant" }
  | { kind: "revoke"; grant: Grant }
  | { kind: "disable" }
  | { kind: "enable" }
  | { kind: "signout" }
  | { kind: "devices" }
  | { kind: "recover" }
  | null;

function PersonAccess({
  api,
  account,
  self,
  assignScope,
  canRecover,
  canManage,
  timeZone,
  dir,
  onAccount,
}: {
  api: ApiClient;
  account: Account;
  self: boolean;
  assignScope: AssignScope;
  canRecover: boolean;
  canManage: boolean;
  timeZone: string;
  dir: Directory;
  onAccount: (a: Account) => void;
}) {
  const [grants, reload] = useLoad(() => listUserRoles(api, account.id), [api, account.id]);
  const [dialog, setDialogState] = useState<Dialog>(null);
  const setDialog = (d: Dialog) => {
    if (d) setActionFail(null);
    setDialogState(d);
  };
  // Outcomes are toasts (D-68), with no Undo: grants notify or wait for approval, and sign-outs,
  // forgotten browsers, recoveries and sign-in changes can't be taken back from a toast.
  const say = (title: string, description: string) => toasts.success({ title, description });
  const [actionFail, setActionFail] = useState<string | null>(null);
  const branchName = useMemo(() => new Map((dir.branches ?? []).map((b) => [b.id, b.name])), [dir.branches]);
  const roleById = useMemo(() => new Map((dir.roles ?? []).map((r) => [r.id, r])), [dir.roles]);
  const sensitive = useMemo(() => new Set((dir.perms ?? []).filter((p) => p.sensitive).map((p) => p.code)), [dir.perms]);
  const name = account.displayName;
  const scope = (all: boolean, ids: readonly string[]) =>
    all ? ["All branches"] : ids.map((id) => branchName.get(id) ?? "A branch outside your view");

  // D-06: the sign-in history, with notes, only for a holder of users.manage.
  const historyOn = canManage && account.status !== "invited";
  const [history, reloadHistory] = useLoad(
    async () => (historyOn ? listStatusChanges(api, account.id) : { kind: "ok" as const, data: [] as StatusChange[] }),
    [api, account.id, historyOn],
  );

  return (
    <section aria-label={`${name}'s access`} className={cn(cardClass, "min-w-0")}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-b border-ac-border px-5 py-4">
        <div className="flex items-start gap-3">
          <Avatar name={name} />
          <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold break-words text-ac-fg">{name}</h2>
              <StatusPill status={account.status} />
              <Tag>{account.twoStepEnabled ? "Two-step on" : "Two-step off"}</Tag>
            </div>
            <p className="text-[13px] break-words text-ac-muted">{[account.employee?.employeeCode, account.email].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        {self ? (
          <Note tone="lock" title="You can't change your own access">
            Ask another administrator to grant or revoke your roles.
          </Note>
        ) : (
          <div className="flex flex-wrap gap-2">
            {dir.roles && (
              <button type="button" className={primaryClass} onClick={() => setDialog({ kind: "grant" })}>
                <Plus aria-hidden="true" className="size-4" />
                Grant role
              </button>
            )}
            {account.status === "active" && (
              <>
                <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "signout" })}>
                  Sign out everywhere
                </button>
                <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "disable" })}>
                  Disable sign-in
                </button>
              </>
            )}
            {account.status !== "invited" && (
              <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "devices" })}>
                Forget trusted browsers
              </button>
            )}
            {canRecover && account.status !== "invited" && (
              <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "recover" })}>
                Recover account
              </button>
            )}
            {account.status === "disabled" && (
              <>
                <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "enable" })}>
                  Enable sign-in
                </button>
                <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "signout" })}>
                  Sign out everywhere
                </button>
              </>
            )}
          </div>
        )}
        {actionFail && (
          <p role="alert" className="rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
            {actionFail}
          </p>
        )}
      </div>

      {historyOn && <StatusHistory history={history} onRetry={reloadHistory} timeZone={timeZone} />}
      {/* KL-116 part 2 (04-07): shown only to the person's restricted set; the server decides. */}
      {canManage && !self && <SuspensionRequestCard api={api} userId={account.id} name={name} timeZone={timeZone} />}

      {grants.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={3} label="Loading grants" />
        </div>
      ) : grants.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={grants.kind === "forbidden" ? "You can see this person's account, but not their roles." : failMessage(grants)} onRetry={reload} />
        </div>
      ) : (
        <>
          <div className="px-5 pt-5 pb-3">
            <h3 className="text-[15px] font-semibold text-ac-fg">Effective permissions</h3>
            <p className="text-[13px] text-ac-muted">Combined from every grant. A request waiting for approval gives no access.</p>
            {account.status === "disabled" && (
              <p className="mt-2 text-[13px] font-medium text-ac-fg">Sign-in is disabled, so none of these apply until it is enabled again.</p>
            )}
          </div>
          {dir.roles ? (
            <Scroll label="Effective permissions, scrollable">
              <table aria-label="Effective permissions" className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead className="bg-ac-surface-2">
                  <tr>
                    <th scope="col" className={thClass}>
                      Permission code
                    </th>
                    <th scope="col" className={thClass}>
                      Right
                    </th>
                    <th scope="col" className={thClass}>
                      Branch scope
                    </th>
                    <th scope="col" className={thClass}>
                      From
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ac-border">
                  {effectivePermissions(grants.data, dir.roles).map((p) => (
                    <tr key={p.code}>
                      <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[12px] break-all text-ac-fg">{p.code}</span>
                          {sensitive.has(p.code) && <Tag tone="sensitive">Sensitive</Tag>}
                        </span>
                      </th>
                      <td className={tdClass}>
                        <span className="flex flex-wrap gap-1.5">
                          {p.use && <Tag>Use</Tag>}
                          {p.mayAssign && <Tag>May assign</Tag>}
                        </span>
                      </td>
                      <td className={tdClass}>
                        <span className="flex flex-wrap gap-1.5">
                          {scope(p.allBranches, p.branchIds).map((b, i) => (
                            <Tag key={`${b}-${i}`}>{b}</Tag>
                          ))}
                        </span>
                      </td>
                      <td className={cn(tdClass, "text-ac-fg")}>{p.from.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          ) : (
            <p className="px-5 pb-3 text-[13px] text-ac-muted">Seeing what roles allow needs access.roles.view.</p>
          )}

          <div className="px-5 pt-6 pb-3">
            <h3 className="text-[15px] font-semibold text-ac-fg">Grants</h3>
            <p className="text-[13px] text-ac-muted">
              Revoking removes access at once, with no second approval. It still needs may assign for every code in the role.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table aria-label="Grants" className="w-full min-w-[560px] border-collapse text-[13px]">
              <thead className="bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>
                    Role
                  </th>
                  <th scope="col" className={thClass}>
                    Branches
                  </th>
                  <th scope="col" className={thClass}>
                    Status
                  </th>
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {grants.data.map((g) => (
                  <tr key={g.id}>
                    <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                      <span className="grid">
                        <span className="font-medium text-ac-fg">{g.role.name}</span>
                        {roleById.get(g.role.id) && <span className="text-[12px] text-ac-muted">Version {roleById.get(g.role.id)!.version}</span>}
                      </span>
                    </th>
                    <td className={tdClass}>
                      <span className="flex flex-wrap gap-1.5">
                        {scope(g.allBranches, g.branchIds).map((b, i) => (
                          <Tag key={`${b}-${i}`}>{b}</Tag>
                        ))}
                      </span>
                    </td>
                    <td className={tdClass}>
                      <StatusPill status={account.status === "invited" ? "waiting_for_acceptance" : account.status === "disabled" ? "not_in_effect" : "active"} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      {!self && (
                        <button
                          type="button"
                          className={buttonClass}
                          onClick={() => setDialog({ kind: "revoke", grant: g })}
                        >
                          Revoke <span className="sr-only">{g.role.name}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {dialog?.kind === "grant" && dir.roles && (
        <GrantDialog
          api={api}
          account={account}
          roles={dir.roles.filter((r) => r.status !== "retired" && (grants.kind !== "ok" || !grants.data.some((g) => g.role.id === r.id)))}
          // Only branches inside the caller's own assignment scope: the database refuses others
          // (delegation_branch_scope, KL-77).
          branches={(dir.branches ?? []).filter((b) => b.status === "active" && (assignScope.all || assignScope.branchIds.includes(b.id)))}
          branchesKnown={dir.branches !== null}
          allowAll={assignScope.all}
          sensitive={sensitive}
          onClose={() => setDialog(null)}
          onDone={(title, text) => {
            setDialog(null);
            say(title, text);
            reload();
          }}
        />
      )}
      {dialog?.kind === "revoke" && (
        <ConfirmDialog
          title={`Revoke ${dialog.grant.role.name}?`}
          description={`${name} loses this role's access at once. No second approval is needed.`}
          submitLabel="Revoke"
          run={() => revokeRole(api, account.id, dialog.grant.id)}
          conflict="This grant was already removed."
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            say("Role revoked", `${dialog.grant.role.name} revoked.`);
            reload();
          }}
        />
      )}
      {dialog?.kind === "signout" && (
        <ConfirmDialog
          title={`Sign ${name} out everywhere?`}
          description="Every session ends now. They can sign in again unless their sign-in is disabled."
          submitLabel="Sign out everywhere"
          run={() => signOutEverywhere(api, account.id)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            say("Signed out everywhere", `${name} is signed out of every session.`);
          }}
        />
      )}
      {dialog?.kind === "devices" && (
        <ConfirmDialog
          title={`Forget ${name}'s trusted browsers?`}
          description="Every browser they chose to trust stops skipping two-step verification. Their sessions stay signed in."
          submitLabel="Forget trusted browsers"
          run={() => forgetTrustedBrowsers(api, account.id)}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            say("Trusted browsers forgotten", `${name}'s trusted browsers were forgotten. Their next sign-in asks for two-step verification again.`);
          }}
        />
      )}
      {dialog?.kind === "recover" && (
        <RecoverDialog
          api={api}
          account={account}
          onClose={() => setDialog(null)}
          onDone={(title, text, a) => {
            setDialog(null);
            if (a) onAccount(a);
            say(title, text);
          }}
        />
      )}
      {dialog?.kind === "disable" && (
        <StatusDialog
          api={api}
          account={account}
          mode="disable"
          onClose={() => setDialog(null)}
          onDone={(a) => {
            setDialog(null);
            reloadHistory();
            if (!a) return;
            onAccount(a);
            say("Sign-in disabled", `${name}'s sign-in is disabled. Every session was signed out.`);
          }}
        />
      )}
      {dialog?.kind === "enable" && (
        <StatusDialog
          api={api}
          account={account}
          mode="enable"
          onClose={() => setDialog(null)}
          onDone={(a) => {
            setDialog(null);
            reloadHistory();
            if (!a) return void say("Sent for approval", `Re-enabling ${name} needs a second approval. A request was created under Security requests.`);
            onAccount(a);
            say("Sign-in enabled", `${name} can sign in again. Old sessions stay signed out.`);
          }}
        />
      )}
    </section>
  );
}

/** A 409's meaning by its code; anything but no_change is the server's other reason. */
function conflictMessage(code: string | undefined, noChange: string): string {
  if (code === "no_change") return noChange;
  if (code === "invalidated") return "The request no longer applies. Refresh the page and try again.";
  return "This can't be done in the account's current state. Refresh the page and try again.";
}

function grantProblem(f: Fail, name: string): string {
  if (f.kind === "forbidden") return refusalMessage(f.code);
  if (f.kind === "conflict") return conflictMessage(f.code, `${name} already holds this role.`);
  if (f.kind === "not_found") return "This person, role or branch no longer exists. Refresh the page.";
  return failMessage(f);
}

function GrantDialog({
  api,
  account,
  roles,
  branches,
  branchesKnown,
  allowAll,
  sensitive,
  onClose,
  onDone,
}: {
  api: ApiClient;
  account: Account;
  roles: Role[];
  branches: Branch[];
  branchesKnown: boolean;
  /** Whether "All branches" is within the caller's own scope. */
  allowAll: boolean;
  sensitive: ReadonlySet<string>;
  onClose: () => void;
  onDone: (title: string, message: string) => void;
}) {
  const [roleId, setRoleId] = useState("");
  const [all, setAll] = useState(allowAll);
  const [picked, setPicked] = useState<string[]>([]);
  const [errors, setErrors] = useState<{ role?: string; branches?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const role = roles.find((r) => r.id === roleId);
  const approval = role ? grantNeedsApproval(role, sensitive) : false;
  const name = account.displayName;

  async function submit() {
    const e = { role: role ? undefined : "Choose a role.", branches: !all && picked.length === 0 ? "Choose at least one branch." : undefined };
    setErrors(e);
    if (e.role || e.branches || !role) return;
    setBusy(true);
    setProblem(null);
    const r = await grantRole(api, account.id, all ? { roleId: role.id, allBranches: true } : { roleId: role.id, allBranches: false, branchIds: picked });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(grantProblem(r, name));
    if (isPending(r.data)) return onDone("Sent for approval", `Request sent for approval. ${role.name} for ${name} is waiting for a second administrator, under Security requests.`);
    onDone("Role granted", `${role.name} granted.`);
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Grant a role"
      description={`To ${name}`}
      submitLabel={approval ? "Request approval" : "Grant role"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <SelectField
        label="Role"
        value={roleId}
        onChange={(e) => setRoleId(e.target.value)}
        error={errors.role}
        options={[{ value: "", label: "Choose a role" }, ...roles.map((r) => ({ value: r.id, label: `${r.name} · version ${r.version}` }))]}
      />
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-[13px] text-ac-fg">Branches</legend>
        <label className={cn("flex items-start gap-3 rounded-lg border p-3", all ? "border-ac-primary" : "border-ac-border")}>
          <input type="radio" name="scope" checked={all} onChange={() => setAll(true)} disabled={!allowAll} className="mt-1" />
          <span className="grid">
            <span className="text-[14px] font-medium text-ac-fg">All branches</span>
            <span className="text-[12px] text-ac-muted">
              {allowAll ? "Every branch, now and later" : "Not available: your own assignment scope covers some branches only"}
            </span>
          </span>
        </label>
        <label className={cn("flex items-start gap-3 rounded-lg border p-3", !all ? "border-ac-primary" : "border-ac-border")}>
          <input type="radio" name="scope" checked={!all} onChange={() => setAll(false)} disabled={!branchesKnown} className="mt-1" />
          <span className="grid">
            <span className="text-[14px] font-medium text-ac-fg">Selected branches</span>
            <span className="text-[12px] text-ac-muted">
              {branchesKnown ? "Only branches inside your assignment scope are accepted" : "Choosing branches needs access to the organisation structure"}
            </span>
          </span>
        </label>
        {!all && (
          <div role="group" aria-label="Branches to grant" className="grid gap-1.5 pl-1" aria-describedby={errors.branches ? "grant-branches-e" : undefined}>
            {branches.map((b) => (
              <label key={b.id} className="flex items-center gap-2 text-[14px] text-ac-fg">
                <input
                  type="checkbox"
                  checked={picked.includes(b.id)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, b.id] : p.filter((x) => x !== b.id)))}
                />
                {b.name}
              </label>
            ))}
            {errors.branches && (
              <p id="grant-branches-e" className="text-[12px] text-ac-error">
                {errors.branches}
              </p>
            )}
            {/* KL-88 (IMP-064): project permissions are scoped by the projects a person manages. */}
            {role?.permissions.some((p) => p.code.startsWith("projects.")) && (
              <p className="text-[12px] text-ac-muted">For project permissions, a grant for selected branches covers only the projects {name} manages.</p>
            )}
          </div>
        )}
      </fieldset>
      {role &&
        (approval ? (
          <Note tone="warning" title="Needs a second approval">
            This role includes sensitive permissions. Another organisation administrator, who is neither you nor {name}, must approve it. {name} gets no access until then.
          </Note>
        ) : (
          <Note tone="info" title="Granted immediately">
            If you may assign every permission in this role, it is granted at once. If it would make {name} an administrator, it becomes a request for a second approval instead.
          </Note>
        ))}
    </FormDialog>
  );
}

export function ConfirmDialog({
  title,
  description,
  submitLabel,
  run,
  conflict,
  onClose,
  onDone,
}: {
  title: string;
  description: string;
  submitLabel: string;
  run: () => Promise<import("@/lib/api-result").Result<unknown>>;
  conflict?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await run();
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(r.kind === "forbidden" ? refusalMessage(r.code) : r.kind === "conflict" ? conflictMessage(r.code, conflict ?? "Nothing to change.") : failMessage(r));
  }
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={title} description={description} submitLabel={submitLabel} busy={busy} problem={problem} onSubmit={submit} tone="danger">
      {null}
    </FormDialog>
  );
}

const DISABLE_REASONS: readonly { value: DisableBody["reason"]; label: string }[] = [
  { value: "left_company", label: "Left the company" },
  { value: "long_leave", label: "Long leave or sabbatical" },
  { value: "suspected_compromise", label: "Suspected compromise" },
  { value: "policy_breach", label: "Policy or security breach" },
  { value: "duplicate_account", label: "Duplicate or wrong account" },
  { value: "other", label: "Other" },
];
const ENABLE_REASONS: readonly { value: EnableBody["reason"]; label: string }[] = [
  { value: "returned", label: "Returned" },
  { value: "issue_resolved", label: "Issue resolved" },
  { value: "disabled_by_mistake", label: "Disabled by mistake" },
  { value: "other", label: "Other" },
];
const REASON_LABEL = new Map<string, string>([...DISABLE_REASONS, ...ENABLE_REASONS].map((r) => [r.value, r.label]));

/**
 * Disabling or enabling sign-in (D-06): a reason from the fixed list, audited, and an optional
 * note kept only in the sign-in history. Done with the account, or with nothing when a second
 * administrator must approve.
 */
function StatusDialog({
  api,
  account,
  mode,
  onClose,
  onDone,
}: {
  api: ApiClient;
  account: Account;
  mode: "disable" | "enable";
  onClose: () => void;
  onDone: (a: Account | null) => void;
}) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = account.displayName;
  const disabling = mode === "disable";
  const reasons = disabling ? DISABLE_REASONS : ENABLE_REASONS;
  async function submit() {
    if (!reason) return setError("Choose a reason.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const trimmed = note.trim();
    const extra = trimmed ? { note: trimmed } : {};
    const r = disabling
      ? await disableUser(api, account.id, { reason: reason as DisableBody["reason"], ...extra })
      : await enableUser(api, account.id, { reason: reason as EnableBody["reason"], ...extra });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(isPending(r.data) ? null : r.data);
    const same = disabling ? `${name}'s sign-in is already disabled.` : `${name} can already sign in.`;
    setProblem(r.kind === "forbidden" ? refusalMessage(r.code) : r.kind === "conflict" ? conflictMessage(r.code, same) : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={disabling ? `Disable ${name}'s sign-in?` : `Enable ${name}'s sign-in?`}
      description={
        disabling
          ? "They are signed out everywhere at once, and can't sign in until their sign-in is enabled again."
          : "They can sign in again. Old sessions stay signed out. Re-enabling an administrator needs a second approval."
      }
      submitLabel={disabling ? "Disable sign-in" : "Enable sign-in"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
      tone={disabling ? "danger" : undefined}
    >
      <SelectField
        label="Reason"
        value={reason}
        error={error}
        onChange={(e) => setReason(e.target.value)}
        options={[{ value: "", label: "Choose a reason" }, ...reasons]}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="status-note" className="text-[13px] text-ac-fg">
          Note (optional)
        </Label>
        <textarea
          id="status-note"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby="status-note-h status-note-c"
          className={cn(inputClass, "h-auto min-h-20 resize-y py-2")}
        />
        <div className="flex justify-between gap-2 text-[12px] text-ac-muted">
          <span id="status-note-h">Only administrators who manage {name} see the note. It is not in the audit log.</span>
          <span id="status-note-c" className="shrink-0">
            {note.length} / 500
          </span>
        </div>
      </div>
    </FormDialog>
  );
}

/** The sign-in history (D-06): newest first, with the reason, who, when and the note. */
function StatusHistory({
  history,
  onRetry,
  timeZone,
}: {
  history: Loaded<StatusChange[]>;
  onRetry: () => void;
  timeZone: string;
}) {
  return (
    <div className="border-b border-ac-border px-5 py-4">
      <h3 id="sign-in-history" className="text-[15px] font-semibold text-ac-fg">
        Sign-in history
      </h3>
      {history.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading sign-in history" />
      ) : history.kind !== "ok" ? (
        <ErrorState message={failMessage(history)} onRetry={onRetry} />
      ) : history.data.length === 0 ? (
        <p className="mt-1 text-[13px] text-ac-muted">Sign-in has not been disabled.</p>
      ) : (
        <ul aria-labelledby="sign-in-history" className="mt-2 grid gap-2">
          {history.data.map((c) => (
            <li key={c.id} className="grid gap-0.5 text-[13px]">
              <span className="font-medium text-ac-fg">
                {c.status === "disabled" ? "Disabled" : "Enabled"} · {REASON_LABEL.get(c.reason) ?? c.reason}
              </span>
              <span className="text-ac-muted">
                {c.changedBy.displayName} · {formatDateTime(c.changedAt, timeZone)}
                {c.requestId ? " · after a second approval" : ""}
              </span>
              {c.note && <span className="break-words text-ac-fg-2">{c.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const RECOVERIES: readonly { action: Recovery["action"]; label: string; hint: string }[] = [
  { action: "change_email", label: "Change sign-in email", hint: "For someone who lost access to their email. Both the old and the new address are told." },
  { action: "reset_authenticator", label: "Reset authenticator app", hint: "For a lost phone. They set up two-step verification again at their next sign-in." },
  { action: "unlink_google", label: "Unlink Google account", hint: "They sign in with their password instead, or reset it." },
];

/** Account recovery (owner decision D-03): one of three, with every rule checked by the server. */
function RecoverDialog({
  api,
  account,
  onClose,
  onDone,
}: {
  api: ApiClient;
  account: Account;
  onClose: () => void;
  onDone: (title: string, text: string, account?: Account) => void;
}) {
  const [action, setAction] = useState<Recovery["action"] | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = account.displayName;
  const done: Record<Recovery["action"], string> = {
    change_email: `${name}'s sign-in email was changed. The old and the new address were both emailed, and every session was signed out.`,
    reset_authenticator: `${name}'s authenticator app was reset. They set it up again at their next sign-in; every session was signed out.`,
    unlink_google: `${name}'s Google account was unlinked. Every session was signed out, and they were emailed.`,
  };
  async function submit() {
    if (!action) return setError("Choose what to recover.");
    const address = email.trim();
    if (action === "change_email" && !address) return setError("Enter the new email address.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await recoverAccount(api, account.id, action === "change_email" ? { action, email: address } : { action });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      if (isPending(r.data)) return onDone("Sent for approval", `Recovering ${name}'s account needs a second approval. A request was created under Security requests.`);
      return onDone("Account recovered", done[action], r.data);
    }
    setProblem(
      r.kind === "forbidden"
        ? refusalMessage(r.code)
        : r.kind === "conflict"
          ? conflictMessage(r.code, "There is nothing to recover: the account has no such sign-in method, or already uses that address.")
          : r.kind === "invalid"
            ? "That address can't be used. Check it: it may be malformed, or belong to someone else."
            : failMessage(r),
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Recover ${name}'s account`}
      description="They are signed out everywhere at once and emailed. An administrator's account, or one with sensitive permissions, needs a second administrator to approve. You can't act on this account again until they sign in and confirm."
      submitLabel="Recover account"
      busy={busy}
      problem={problem}
      onSubmit={submit}
      tone="danger"
    >
      <fieldset className="grid gap-2" aria-describedby={error ? "recover-e" : undefined}>
        <legend className="mb-1 text-[13px] font-medium text-ac-fg">What to recover</legend>
        {RECOVERIES.map((x) => (
          <label key={x.action} className="flex cursor-pointer items-start gap-2 rounded-lg border border-ac-border p-3 text-[13px] has-[:checked]:border-ac-primary">
            <input
              type="radio"
              name="recovery"
              value={x.action}
              checked={action === x.action}
              onChange={() => setAction(x.action)}
              aria-labelledby={`recover-${x.action}-l`}
              aria-describedby={`recover-${x.action}-h`}
              className="mt-0.5"
            />
            <span className="grid gap-0.5">
              <span id={`recover-${x.action}-l`} className="font-medium text-ac-fg">
                {x.label}
              </span>
              <span id={`recover-${x.action}-h`} className="text-ac-muted">
                {x.hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {action === "change_email" && (
        <div className="grid gap-1.5">
          <Label htmlFor="recover-email" className="text-[13px] text-ac-fg">
            New sign-in email
          </Label>
          <input
            id="recover-email"
            type="email"
            autoComplete="off"
            value={email}
            maxLength={320}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "recover-e" : undefined}
            className={inputClass}
          />
        </div>
      )}
      {error && (
        <p id="recover-e" className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

/** Words for the custom-role refusals and conflicts (D-02b, Z-12). */
function roleProblem(f: Fail): string {
  if (f.kind === "forbidden") return "Only an organization administrator signed in with two-step can create roles.";
  if (f.kind === "conflict") {
    switch (f.code) {
      case "name_taken":
        return "Another role already has this name.";
      case "system_role":
        return "A default role keeps its name and can't be retired.";
      case "two_step_required":
        return "This role holds a sensitive permission, so two-step stays on.";
      case "role_retired":
        return "This role is retired.";
      case "no_change":
        return "Nothing to save: the details are the same as now.";
    }
  }
  return failMessage(f);
}

function RoleDescriptionField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="role-description" className="text-[13px] text-ac-fg">
        What is it for? (optional)
      </Label>
      <textarea
        id="role-description"
        value={value}
        maxLength={500}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby="role-description-c"
        className={cn(inputClass, "h-auto min-h-20 resize-y py-2")}
      />
      <span id="role-description-c" className="text-right text-[12px] text-ac-muted">
        {value.length} / 500
      </span>
    </div>
  );
}

function TwoStepField({ checked, onChange, hint }: { checked: boolean; onChange: (v: boolean) => void; hint: string }) {
  return (
    <div className="grid gap-1">
      <label className="flex items-center gap-2 text-[13px] text-ac-fg">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby="role-two-step-h" className="size-4 accent-ac-primary" />
        Require two-step sign-in
      </label>
      <p id="role-two-step-h" className="text-[12px] text-ac-muted">
        {hint}
      </p>
    </div>
  );
}

/** "New custom role" (Roles.dc.html): a name, the role to start from, what it is for, and two-step. */
function NewRoleDialog({
  api,
  roles,
  onClose,
  onCreated,
}: {
  api: ApiClient;
  roles: Role[];
  onClose: () => void;
  onCreated: (role: Role, pending: boolean, base: string) => void;
}) {
  const [name, setName] = useState("");
  const [base, setBase] = useState("");
  const [description, setDescription] = useState("");
  const [twoStep, setTwoStep] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; base?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    const next = {
      name: name.trim() ? (name.trim().length > 100 ? "Use at most 100 characters." : undefined) : "Enter a name for the role.",
      base: base ? undefined : "Choose the role to start from.",
    };
    setErrors(next);
    if (next.name || next.base) return;
    setBusy(true);
    setProblem(null);
    const r = await createRole(api, { name: name.trim(), description: description.trim() || null, baseRoleId: base, requiresTwoStep: twoStep });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onCreated(r.data.role, r.data.pendingRequestId != null, roles.find((x) => x.id === base)?.name ?? "");
    if (r.kind === "invalid") return setErrors({ name: r.fields["/name"] });
    setProblem(roleProblem(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="New custom role"
      description="Start from an existing role, then adjust permissions."
      submitLabel="Create role"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Role name" value={name} maxLength={100} placeholder="e.g. Branch HR, Head office" error={errors.name} onChange={(e) => setName(e.target.value)} />
      <SelectField
        label="Start from"
        value={base}
        error={errors.base}
        hint="The new role starts with this role's permissions. Sensitive ones wait for a second administrator."
        onChange={(e) => setBase(e.target.value)}
        options={[{ value: "", label: "Choose a role" }, ...roles.map((r) => ({ value: r.id, label: r.name }))]}
      />
      <RoleDescriptionField value={description} onChange={setDescription} />
      <TwoStepField checked={twoStep} onChange={setTwoStep} hint="A role with a sensitive permission requires two-step anyway." />
    </FormDialog>
  );
}

/** A role's name, what it is for and its two-step setting; a default role keeps its name. */
function RoleDetailsDialog({ api, role, onClose, onSaved }: { api: ApiClient; role: Role; onClose: () => void; onSaved: (r: Role) => void }) {
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? "");
  const [twoStep, setTwoStep] = useState(role.twoStepSetting);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    const e = name.trim() ? (name.trim().length > 100 ? "Use at most 100 characters." : undefined) : "Enter a name for the role.";
    setError(e);
    if (e) return;
    setBusy(true);
    setProblem(null);
    const r = await updateRole(api, role.id, { name: name.trim(), description: description.trim() || null, requiresTwoStep: twoStep });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "invalid") return setError(r.fields["/name"]);
    setProblem(roleProblem(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Edit ${role.name}`}
      description={role.isSystem ? "A default role keeps its name. You can require two-step for its holders." : undefined}
      submitLabel="Save details"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Role name" value={name} maxLength={100} readOnly={role.isSystem} error={error} onChange={(e) => setName(e.target.value)} />
      {!role.isSystem && <RoleDescriptionField value={description} onChange={setDescription} />}
      <TwoStepField
        checked={twoStep}
        onChange={setTwoStep}
        hint={role.requiresTwoStep && !role.twoStepSetting ? "Required anyway while the role holds a sensitive permission." : "Holders sign in with two-step to use this role."}
      />
    </FormDialog>
  );
}

