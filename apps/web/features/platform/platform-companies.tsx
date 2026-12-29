"use client";
// Companies (IMP-130; Companies.dc.html with the security overrides): the header with counts, the
// table or cards with search and the status segment (Active or Suspended: no "Trial" until
// BR-PLAT-001), the add-company drawer (02-08-c1 fields plus the contract's address name), and
// the company sheet with Overview and Settings (no billing, X-24; no branding, X-25; no "View
// data", X-23), and the trial and seats set by hand (Z-50a, D-33). Suspend and reactivate ask for a reason and wait for the server (§0.5).
import { fullLoad } from "@/lib/full-load";
import { useCallback, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Building2, CircleAlert, LayoutGrid, MailWarning, Plus, Rows3, Search, ShieldOff, ShieldCheck, Send } from "lucide-react";
import { RadioGroup } from "@/components/app/radio-group";
import { buttonClass, Busy, cardClass, dangerClass, EmptyState, ErrorState, NoMatch, inputClass, LoadingRows, PageHeader, PageMain, primaryClass, SelectField, TabIcon, tabClass, TabLinks, tabStripClass, TextField, IconTip } from "@/components/app/kit";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toasts, type ToastContent } from "@/components/app/toast";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import {
  changeStatus,
  createCompany,
  disableIpAllowlist,
  getDemoData,
  getLimits,
  getOverview,
  listAllCompanies,
  loadDemoData,
  reissueInvitation,
  setLimits,
  type CompanyHealth,
  type CreateResult,
  type DemoDataResult,
  type Load,
  type NetworkOffResult,
  type ReissueResult,
  type StatusResult,
  type Tenant,
} from "./platform-client";
import { filterCompanies, prefixFromName, slugFromName, TIME_ZONES, validateCompany, type CompanyErrors, type CompanyForm, type StatusFilter } from "./platform-logic";
import { dateOnly, dateTime, HealthPill, SignedOutState, usePlatformApi, usePlatformLoad } from "./platform-parts";
import { TrialSeats, type LimitsActions } from "./platform-limits";
import { DemoDataPanel } from "./platform-demo-data";
import { NetworkRecovery } from "./platform-network";
import { SecondAdminRequestsView, SuspensionRequestsView } from "./platform-requests";

export interface CompaniesActions extends LimitsActions {
  create(form: CompanyForm): Promise<CreateResult>;
  changeStatus(id: string, to: "suspend" | "reactivate", reason: string): Promise<StatusResult>;
  reissue(id: string): Promise<ReissueResult>;
  // D-52 part 2 (IMP-394).
  disableNetwork(id: string, reason: string): Promise<NetworkOffResult>;
  // D-86 (IMP-415).
  getDemoData(id: string): Promise<DemoDataResult>;
  loadDemoData(id: string, password: string): Promise<DemoDataResult>;
}

const EMPTY: CompanyForm = { name: "", legalName: "", slug: "", employeeIdPrefix: "", timezone: "Asia/Kolkata", adminName: "", adminEmail: "", demo: false };

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function Tile({ name, small }: { name: string; small?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft font-semibold text-ac-primary-soft-fg", small ? "size-8 text-[12px]" : "size-9 text-[13px]")}>
      {initials(name)}
    </span>
  );
}

function healthFor(t: Tenant, health: readonly CompanyHealth[]): Pick<CompanyHealth, "status" | "firstAdminPending"> {
  const h = health.find((x) => x.id === t.id);
  return { status: t.status, firstAdminPending: t.status === "active" && !!h?.firstAdminPending };
}

export function CompaniesView({
  companies: initial,
  health: initialHealth,
  actions,
  openAdd,
  openId,
}: {
  companies: Tenant[];
  health: readonly CompanyHealth[];
  actions: CompaniesActions;
  openAdd?: boolean;
  openId?: string | null;
}) {
  const [companies, setCompanies] = useState(initial);
  // A list read again replaces the one shown; compared while rendering, not in an effect.
  const [given, setGiven] = useState(initial);
  if (given !== initial) {
    setGiven(initial);
    setCompanies(initial);
  }
  // A company created here has its first administrator invited, not yet accepted (the overview's
  // figures were read before it existed).
  const [created, setCreated] = useState<readonly CompanyHealth[]>([]);
  const health = useMemo(() => [...initialHealth, ...created], [initialHealth, created]);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"table" | "cards">("table");
  const [adding, setAdding] = useState(!!openAdd);
  const [open, setOpen] = useState<string | null>(openId && initial.some((c) => c.id === openId) ? openId : null);
  const shown = filterCompanies(companies, status, query);
  const count = (s: StatusFilter) => filterCompanies(companies, s, "").length;
  const current = companies.find((c) => c.id === open) ?? null;

  function replace(t: Tenant) {
    setCompanies((list) => (list.some((c) => c.id === t.id) ? list.map((c) => (c.id === t.id ? t : c)) : [...list, t].sort((a, b) => a.name.localeCompare(b.name))));
  }

  return (
    <>
      <PageHeader
        title="Companies"
        description="Companies on the platform. The platform never opens a company's data; billing and branding are not part of it."
        actions={
          <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Add company
          </button>
        }
        // The stats inside the header card, each with a tinted 34px icon tile and the value and its
        // sub on one baseline (Companies.dc.html L1086-1097; UX-B-045).
        stats={
          <dl className="grid grid-cols-3 border-t border-ac-border max-md:grid-cols-1">
            {(
              [
                ["Companies", companies.length, `${count("active")} active`, Building2, "bg-ac-primary-soft text-ac-primary-soft-fg"],
                ["Suspended", count("suspended"), "Sign-in blocked, data kept", ShieldOff, "bg-ac-warning-soft text-ac-warning"],
                ["First admin pending", companies.filter((c) => healthFor(c, health).firstAdminPending).length, "Invited, not yet accepted", MailWarning, "bg-ac-surface-2 text-ac-fg-2"],
              ] as const
            ).map(([label, value, sub, Icon, tone]) => (
              <div key={label} className="grid grid-cols-[34px_minmax(0,1fr)] items-center gap-x-3 border-ac-border px-5 py-3.5 not-last:border-r max-md:not-last:border-r-0 max-md:not-last:border-b">
                <dt className="col-start-2 text-[12px] font-medium text-ac-muted">{label}</dt>
                <dd className="col-start-2 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[22px] leading-7 font-bold text-ac-fg tabular-nums">{value}</span>
                  <span className="text-[12px] text-ac-muted">{sub}</span>
                </dd>
                <dd aria-hidden="true" className={cn("col-start-1 row-span-2 row-start-1 grid size-[34px] place-items-center rounded-[9px]", tone)}>
                  <Icon className="size-4" />
                </dd>
              </div>
            ))}
          </dl>
        }
      />

      <section aria-label="Company list" className={cn(cardClass, "grid gap-3 p-4")}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-md:basis-full">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ac-muted" />
            <input type="search" aria-label="Search companies" placeholder="Search companies" value={query} onChange={(e) => setQuery(e.target.value)} className={cn(inputClass, "pl-9")} />
          </div>
          {/* The tseg segment: a surface-2 track with a raised card pill (Companies.dc.html; UX-B-046). */}
          <RadioGroup aria-label="Status" className="flex gap-0.5 rounded-lg bg-ac-surface-2 p-[3px]">
            {(["all", "active", "suspended"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={status === s}
                onClick={() => setStatus(s)}
                className={cn("inline-flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50", status === s ? "bg-ac-card font-semibold text-ac-fg shadow-(--ac-shadow)" : "text-ac-muted hover:text-ac-fg")}
              >
                {s === "all" ? "All" : s === "active" ? "Active" : "Suspended"}
                <span className="text-[12px] text-ac-muted">{count(s)}</span>
              </button>
            ))}
          </RadioGroup>
          <RadioGroup aria-label="View" className="flex rounded-lg border border-ac-border p-0.5">
            {(
              [
                ["table", "Table", Rows3],
                ["cards", "Cards", LayoutGrid],
              ] as const
            ).map(([v, label, Icon]) => (
              <IconTip key={v} tip={label}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={view === v}
                  aria-label={label}
                  onClick={() => setView(v)}
                  className={cn("grid size-8 place-items-center rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50", view === v ? "bg-ac-hover text-ac-fg" : "text-ac-muted hover:text-ac-fg")}
                >
                  <Icon aria-hidden="true" className="size-4" />
                </button>
              </IconTip>
            ))}
          </RadioGroup>
        </div>

        {shown.length === 0 ? (
          companies.length === 0 ? (
            <EmptyState title="No companies yet" action={<button type="button" className={primaryClass} onClick={() => setAdding(true)}><Plus aria-hidden="true" className="size-4" />Add company</button>}>
              Add the first company: it starts empty, with default settings, and its first administrator is invited.
            </EmptyState>
          ) : (
            <NoMatch title="Nothing matches">
              Try a different filter or search.
            </NoMatch>
          )
        ) : view === "table" ? (
          <div role="region" aria-label="Companies, scrollable" tabIndex={0} className="relative overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Companies" className="w-full min-w-[760px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-ac-surface-2 text-[11px] tracking-wide text-ac-muted uppercase">
                  <th scope="col" className="px-3 py-2 font-semibold">Company</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Prefix</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Time zone</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Since</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className="border-t border-ac-border">
                    <th scope="row" className="px-3 py-2.5 font-semibold text-ac-fg">
                      <span className="flex items-center gap-2.5">
                        <Tile name={c.name} small />
                        <span className="grid min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="break-words">{c.name}</span>
                            {c.demo && <DemoPill />}
                          </span>
                          <span className="text-[12px] font-normal text-ac-muted">{c.slug}</span>
                        </span>
                      </span>
                    </th>
                    <td className="px-3 py-2.5 font-mono">{c.employeeIdPrefix}</td>
                    <td className="px-3 py-2.5">{c.timezone}</td>
                    <td className="px-3 py-2.5">{dateOnly(c.createdAt)}</td>
                    <td className="px-3 py-2.5">
                      <HealthPill company={healthFor(c, health)} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button type="button" className={cn(buttonClass, "h-7 border-transparent bg-transparent px-2.5 text-[12px]")} aria-label={`Open ${c.name}`} onClick={() => setOpen(c.id)}>
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ul aria-label="Companies" className="grid grid-cols-3 gap-3 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1">
            {shown.map((c) => (
              <li key={c.id} className="grid gap-3 rounded-xl border border-ac-border p-4">
                <div className="flex items-start gap-2.5">
                  <Tile name={c.name} />
                  <div className="grid min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold break-words text-ac-fg">{c.name}</span>
                      {c.demo && <DemoPill />}
                    </span>
                    <span className="text-[12px] text-ac-muted">{c.slug}</span>
                  </div>
                  <HealthPill company={healthFor(c, health)} />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-[12px]">
                  <div>
                    <dt className="text-ac-muted">Prefix</dt>
                    <dd className="font-mono text-ac-fg">{c.employeeIdPrefix}</dd>
                  </div>
                  <div>
                    <dt className="text-ac-muted">Since</dt>
                    <dd className="text-ac-fg">{dateOnly(c.createdAt)}</dd>
                  </div>
                </dl>
                <button type="button" className={primaryClass} aria-label={`Open ${c.name}`} onClick={() => setOpen(c.id)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="-mx-4 -mb-4 border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">
          Showing {shown.length} of {companies.length}
        </p>
      </section>

      {adding && (
        <AddCompany
          create={actions.create}
          onClose={() => setAdding(false)}
          onCreated={(t) => {
            replace(t);
            setCreated((c) => [...c, { id: t.id, name: t.name, status: t.status, createdAt: t.createdAt, suspendedAt: t.suspendedAt, employees: 0, activeUsers: 0, lastSignInOn: null, openRequests: 0, firstAdminPending: true, reissueAvailableAt: null }]);
            setAdding(false);
            // Outcomes are toasts (D-68), with no Undo: creating, suspending and reactivating email or
            // block people, so they aren't taken back from a toast.
            toasts.success({ title: `${t.name} created`, description: "The first administrator's invitation is emailed." });
          }}
        />
      )}
      {current && (
        <CompanySheet
          company={current}
          health={healthFor(current, health)}
          actions={actions}
          onClose={() => setOpen(null)}
          onChanged={(t, said) => {
            replace(t);
            setOpen(null);
            toasts.success(said);
          }}
        />
      )}
    </>
  );
}

function AddCompany({ create, onClose, onCreated }: { create: CompaniesActions["create"]; onClose: () => void; onCreated: (t: Tenant) => void }) {
  const [f, setF] = useState<CompanyForm>(EMPTY);
  const demoHint = useId();
  const [touched, setTouched] = useState({ slug: false, prefix: false });
  const [errors, setErrors] = useState<CompanyErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function setName(name: string) {
    setF((x) => ({ ...x, name, slug: touched.slug ? x.slug : slugFromName(name), employeeIdPrefix: touched.prefix ? x.employeeIdPrefix : prefixFromName(name) }));
  }
  const field = (k: keyof CompanyForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  function focusFirstError() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs = validateCompany(f);
    setErrors(errs);
    setProblem(null);
    if (Object.keys(errs).length) return focusFirstError();
    setBusy(true);
    const out = await create(f);
    setBusy(false);
    switch (out.kind) {
      case "ok":
        return onCreated(out.tenant);
      case "taken":
        setErrors(out.field === "slug" ? { slug: "Another company already uses this address name." } : { employeeIdPrefix: "Another company already uses this prefix." });
        return focusFirstError();
      case "invalid":
        return setProblem("A value was not accepted. Check the time zone and the first administrator's details.");
      case "refused":
        return setProblem("The company could not be created. Check the first administrator's email and try again.");
      case "signed_out":
        return fullLoad("/platform/sign-in");
      default:
        return setProblem("Something went wrong. Check your connection and try again.");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <DialogTitle className="text-[17px] font-semibold text-ac-fg">Add company</DialogTitle>
          <DialogDescription className="text-[13px] text-ac-muted">Creates an empty company with default settings. Default roles are copied from the approved set.</DialogDescription>
        </div>
        <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-4">
            <TextField label="Company name" value={f.name} onChange={(e) => setName(e.target.value)} error={errors.name} maxLength={200} disabled={busy} autoComplete="off" />
            <TextField label="Legal name (optional)" value={f.legalName} onChange={field("legalName")} error={errors.legalName} maxLength={300} disabled={busy} autoComplete="off" />
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <TextField
                label="Address name"
                value={f.slug}
                onChange={(e) => {
                  setTouched((t) => ({ ...t, slug: true }));
                  setF((x) => ({ ...x, slug: e.target.value }));
                }}
                error={errors.slug}
                hint="Lower-case, unique on the platform."
                maxLength={63}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />
              <TextField
                label="Employee ID prefix"
                value={f.employeeIdPrefix}
                onChange={(e) => {
                  setTouched((t) => ({ ...t, prefix: true }));
                  setF((x) => ({ ...x, employeeIdPrefix: e.target.value.toUpperCase() }));
                }}
                error={errors.employeeIdPrefix}
                hint={f.employeeIdPrefix ? `IDs look like ${f.employeeIdPrefix}-000001.` : "Unique on the platform."}
                maxLength={10}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <SelectField label="Time zone" value={f.timezone} onChange={field("timezone")} options={TIME_ZONES.map((z) => ({ value: z, label: z }))} error={errors.timezone} disabled={busy} />
            <TextField label="First administrator's name" value={f.adminName} onChange={field("adminName")} error={errors.adminName} maxLength={200} disabled={busy} autoComplete="off" />
            <TextField
              label="First administrator's email"
              type="email"
              value={f.adminEmail}
              onChange={field("adminEmail")}
              error={errors.adminEmail}
              maxLength={320}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
            />
            {/* D-86: set only here; the API refuses to change it later. */}
            <div className="grid gap-1">
              <label className="flex items-center gap-2 text-[13px] text-ac-fg">
                <input
                  type="checkbox"
                  checked={f.demo}
                  disabled={busy}
                  onChange={(e) => setF((x) => ({ ...x, demo: e.target.checked }))}
                  aria-describedby={demoHint}
                  className="size-4 accent-ac-primary"
                />
                Demo company
              </label>
              <p id={demoHint} className="pl-6 text-[12px] text-ac-muted">
                For demonstrations and training: only a demo company can receive demo data. This cannot be changed later.
              </p>
            </div>
            <p className="flex items-start gap-2 text-[12px] text-ac-muted">
              <Send aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              The invitation is emailed. You never see its link.
            </p>
          </div>
          {problem && (
            <p role="alert" className="mx-5 mb-3 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Adding…">
                Add company
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Confirm = { to: "suspend" | "reactivate" } | null;

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-2 text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[150px_1fr] gap-3 border-b border-ac-border pb-2 last:border-0 max-sm:grid-cols-1 max-sm:gap-0.5">
          <dt className="text-ac-muted">{k}</dt>
          <dd className="break-words text-ac-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function CompanySheet({
  company: c,
  health,
  actions,
  onClose,
  onChanged,
}: {
  company: Tenant;
  health: Pick<CompanyHealth, "status" | "firstAdminPending">;
  actions: CompaniesActions;
  onClose: () => void;
  onChanged: (t: Tenant, said: ToastContent) => void;
}) {
  const [tab, setTab] = useState<"overview" | "settings">("overview");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tabsId = useId();
  const suspended = c.status === "suspended";
  const { getDemoData: readDemo, loadDemoData: startDemo } = actions;
  const readDemoData = useCallback(() => readDemo(c.id), [readDemo, c.id]);

  async function reissue() {
    setBusy(true);
    setProblem(null);
    const out = await actions.reissue(c.id);
    setBusy(false);
    if (out.kind === "ok") return void toasts.success({ title: "Invitation re-issued", description: "A new invitation is emailed to the first administrator. The earlier link no longer works." });
    if (out.kind === "not_available")
      return setProblem("Re-issue not available. It is allowed once an hour, only while no administrator is active and the company is not suspended.");
    if (out.kind === "signed_out") return fullLoad("/platform/sign-in");
    setProblem(out.kind === "not_found" ? "This company no longer exists." : "Something went wrong. Try again.");
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[480px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-ac-primary-soft-fg">
            <Building2 className="size-4" />
          </span>
          <div className="grid min-w-0 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="text-[17px] font-semibold break-words text-ac-fg">{c.name}</DialogTitle>
              <HealthPill company={health} />
              {c.demo && <DemoPill />}
            </div>
            <DialogDescription className="text-[12px] text-ac-muted">
              {c.demo ? "Demo company · " : ""}
              {c.employeeIdPrefix} · created {dateOnly(c.createdAt)} · {c.timezone}
            </DialogDescription>
          </div>
        </div>
        <div role="tablist" aria-label="Company" className={cn(tabStripClass, "mx-0 px-3")}>
          {(
            [
              ["overview", "Overview", "org"],
              ["settings", "Settings", "sliders"],
            ] as const
          ).map(([x, label, icon]) => (
            <button
              key={x}
              id={`${tabsId}-tab-${x}`}
              type="button"
              role="tab"
              aria-selected={tab === x}
              aria-controls={`${tabsId}-pane`}
              tabIndex={tab === x ? 0 : -1}
              onClick={() => setTab(x)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const next = tab === "overview" ? "settings" : "overview";
                  setTab(next);
                  document.getElementById(`${tabsId}-tab-${next}`)?.focus();
                }
              }}
              className={cn(tabClass(tab === x), "h-9 max-[900px]:h-11")}
            >
              <TabIcon icon={icon} />
              {label}
            </button>
          ))}
        </div>
        <div id={`${tabsId}-pane`} role="tabpanel" aria-labelledby={`${tabsId}-tab-${tab}`} tabIndex={0} className="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none">
          {problem && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          {tab === "overview" ? (
            <>
              <Facts
                rows={[
                  ["Name", c.name],
                  ["Legal name", c.legalName ?? <span className="text-ac-muted">Not given</span>],
                  ["Status", suspended ? `Suspended since ${c.suspendedAt ? dateTime(c.suspendedAt) : "—"}` : "Active"],
                  ["First administrator", health.firstAdminPending ? "Invited, not yet accepted" : suspended ? "—" : "Active"],
                ]}
              />
              {c.demo && <DemoDataPanel suspended={suspended} read={readDemoData} start={(password) => startDemo(c.id, password)} />}
              <TrialSeats company={c} actions={actions} />
              {health.firstAdminPending && (
                <div className="grid gap-2 rounded-lg border border-ac-border p-3">
                  <p className="text-[13px] font-semibold text-ac-fg">Re-issue the first administrator&apos;s invitation</p>
                  <p className="text-[12px] text-ac-muted">Revokes the open invitation and emails a new one to the same address. Allowed only while no administrator is active.</p>
                  <div>
                    <button type="button" className={buttonClass} disabled={busy} onClick={reissue}>
                      <Busy busy={busy} label="Re-issuing…" icon={Send}>
                        Re-issue invitation
                      </Busy>
                    </button>
                  </div>
                </div>
              )}
              <NetworkRecovery companyName={c.name} run={(reason) => actions.disableNetwork(c.id, reason)} />
              {suspended && (
                <p className="rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2 text-[12px] text-ac-fg-2">
                  Reactivation restores sign-in only. Recovery restrictions stay, and people who were clearing recovery start again.
                </p>
              )}
            </>
          ) : (
            <Facts
              rows={[
                ["Address name", <span key="s" className="font-mono">{c.slug}</span>],
                ["Employee ID prefix", <span key="p" className="font-mono">{c.employeeIdPrefix}-000001</span>],
                ["Time zone", c.timezone],
                ["Created", dateTime(c.createdAt)],
              ]}
            />
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
          {suspended ? (
            <button type="button" className={primaryClass} disabled={busy} onClick={() => setConfirm({ to: "reactivate" })}>
              <ShieldCheck aria-hidden="true" className="size-4" />
              Reactivate company
            </button>
          ) : (
            <button type="button" className={dangerClass} disabled={busy} onClick={() => setConfirm({ to: "suspend" })}>
              <ShieldOff aria-hidden="true" className="size-4" />
              Suspend company
            </button>
          )}
        </div>
        {confirm && (
          <StatusDialog
            company={c}
            to={confirm.to}
            run={actions.changeStatus}
            onClose={() => setConfirm(null)}
            onDone={(t) => {
              setConfirm(null);
              onChanged(t, confirm.to === "suspend" ? { title: `${t.name} suspended`, description: "Nobody can sign in. Data is kept." } : { title: `${t.name} reactivated`, description: "People can sign in again." });
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StatusDialog({
  company,
  to,
  run,
  onClose,
  onDone,
}: {
  company: Tenant;
  to: "suspend" | "reactivate";
  run: CompaniesActions["changeStatus"];
  onClose: () => void;
  onDone: (t: Tenant) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const suspend = to === "suspend";
  const label = suspend ? "Suspend company" : "Reactivate company";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const r = reason.trim();
    if (!r) {
      setError("Give a reason.");
      return ref.current?.focus();
    }
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const out = await run(company.id, to, r);
    setBusy(false);
    if (out.kind === "ok") return onDone(out.tenant);
    if (out.kind === "signed_out") return fullLoad("/platform/sign-in");
    setProblem(
      out.kind === "no_change"
        ? `${company.name} is already ${suspend ? "suspended" : "active"}. Nothing was changed.`
        : out.kind === "not_found"
          ? "This company no longer exists."
          : "Something went wrong. Nothing was changed; try again.",
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>{suspend ? `Suspend ${company.name}?` : `Reactivate ${company.name}?`}</DialogTitle>
        <DialogDescription>
          {suspend
            ? "Everyone in the company is signed out and can't sign in. Their data is kept. Pending recovery clearances are invalidated."
            : "People can sign in again. Reactivation restores sign-in only."}
        </DialogDescription>
        <form noValidate onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={id} className="text-[13px] text-ac-fg">
              Reason
            </Label>
            <textarea
              ref={ref}
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              disabled={busy}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-h${error ? ` ${id}-e` : ""}`}
              className={cn(inputClass, "h-auto py-2")}
            />
            <p id={`${id}-h`} className="text-[12px] text-ac-muted">
              Recorded in the platform audit log. Don&apos;t include anyone&apos;s name or contact details. {reason.length}/500
            </p>
            {error && (
              <p id={`${id}-e`} className="text-[12px] text-ac-error">
                {error}
              </p>
            )}
          </div>
          {problem && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={suspend ? dangerClass : primaryClass} disabled={busy}>
              <Busy busy={busy} label={suspend ? "Suspending…" : "Reactivating…"}>
                {label}
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type PageData = { companies: Tenant[]; health: readonly CompanyHealth[] };

// The Companies tabs (design 02-07): every company, the second-administrator requests and the
// company suspension requests (KL-116).
const COMPANY_TABS = [
  { id: "all", label: "All companies", icon: "org" as const, href: "/platform/companies" },
  { id: "second-admin", label: "Second-admin requests", icon: "crown" as const, href: "/platform/companies?tab=second-admin" },
  { id: "suspension", label: "Suspension requests", icon: "lock" as const, href: "/platform/companies?tab=suspension" },
];

export function PlatformCompaniesPage() {
  const params = useSearchParams();
  const tab = params.get("tab");
  if (tab === "second-admin" || tab === "suspension") return <RequestsPage tab={tab} />;
  return <AllCompaniesPage />;
}

function RequestsPage({ tab }: { tab: "second-admin" | "suspension" }) {
  const api = usePlatformApi();
  return (
    <PageMain>
      <div className={cn(cardClass, "grid gap-4 p-5")}>
        <PageHeader title="Companies" description="Companies on the platform and the requests that need you. The platform never opens a company's data." />
      </div>
      <TabLinks label="Companies sections" current={tab} tabs={COMPANY_TABS} />
      {tab === "second-admin" ? <SecondAdminRequestsView api={api} /> : <SuspensionRequestsView api={api} />}
    </PageMain>
  );
}

function AllCompaniesPage() {
  const api = usePlatformApi();
  const params = useSearchParams();
  const load = useCallback(async (): Promise<Load<PageData>> => {
    const [list, ov] = await Promise.all([listAllCompanies(api), getOverview(api)]);
    if (list.kind !== "ok") return list;
    return { kind: "ok", data: { companies: list.data, health: ov.kind === "ok" ? ov.data.companies : [] } };
  }, [api]);
  const { state, reload } = usePlatformLoad(load);
  const actions = useMemo<CompaniesActions>(
    () => ({
      create: (f) => createCompany(api, f),
      changeStatus: (id, to, reason) => changeStatus(api, id, to, reason),
      reissue: (id) => reissueInvitation(api, id),
      disableNetwork: (id, reason) => disableIpAllowlist(api, id, reason),
      getLimits: (id) => getLimits(api, id),
      setLimits: (id, input) => setLimits(api, id, input),
      getDemoData: (id) => getDemoData(api, id),
      loadDemoData: (id, password) => loadDemoData(api, id, password),
    }),
    [api],
  );
  return (
    <PageMain>
      <TabLinks label="Companies sections" current="all" tabs={COMPANY_TABS} />
      {state.kind === "loading" && (
        <>
          <PageHeader title="Companies" />
          <LoadingRows rows={4} label="Loading companies" />
        </>
      )}
      {state.kind === "error" && (
        <>
          <PageHeader title="Companies" />
          <ErrorState message="The companies couldn't be loaded." onRetry={reload} />
        </>
      )}
      {state.kind === "signed_out" && (
        <>
          <PageHeader title="Companies" />
          <SignedOutState />
        </>
      )}
      {state.kind === "ok" && (
        <CompaniesView companies={state.data.companies} health={state.data.health} actions={actions} openAdd={params.get("add") === "1"} openId={params.get("company")} />
      )}
    </PageMain>
  );
}

/** D-86: marks a demo company wherever it is named. */
function DemoPill() {
  return (
    <span className="inline-flex h-5 items-center rounded-full bg-ac-info-soft px-2 text-[11px] font-semibold text-ac-info">Demo</span>
  );
}
