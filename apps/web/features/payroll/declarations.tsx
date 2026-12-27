"use client";
// Payroll's tax declarations (TAX-001, TAX-003; IMP-106; Declarations.dc.html): the year's key
// figures, everyone employed in it with status tabs, search and the regime filter, and a 480px
// sheet with the declaration read-only, previous/next and Esc. Salary managers change someone
// else's with a reason (audited beside it, IMP-105); payroll settings set the window. "Remind
// pending" tells those not submitted, in the app and by email, once a day each (D-80 (7)).
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toasts } from "@/components/app/toast";
import { CalendarDays, ChevronDown, ChevronUp, Save, Scale, Search, Send } from "lucide-react";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { SortMenu, sortRows, type SortKey, type SortValue } from "@/components/app/sort-menu";
import { RadioGroup } from "@/components/app/radio-group";
import type { ApiClient } from "@acube/api-client";
import {
  Busy,
  buttonClass,
  cardClass,
  EmptyState,
  ErrorState,
  FormDialog,
  IconTip,
  inputClass,
  LoadingRows,
  PageHeader,
  primaryClass,
  SelectField,
  StatusPill,
  TextField,
} from "@/components/app/kit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ListExportButton } from "@/features/files/list-export";
import { formatDate } from "@/features/employees/employees";
import {
  DeclarationSection,
  FIELD_WORDS,
  INCOME,
  ITEMS_80C,
  OTHER,
  PREVIOUS,
  STEPS,
  taxYearName,
} from "./declaration";
import {
  changeDeclaration,
  getDeclaration,
  listDeclarations,
  remindDeclarations,
  setDeclarationWindow,
  type TaxDeclaration,
  type TaxDeclarationValues,
} from "./payroll-client";
import { Kpi, Kpis } from "./payroll-reports";
import { money, paise } from "./payroll-logic";
import type { Schemas } from "@acube/api-client";

type List = Schemas["TaxDeclarationList"];
type Item = Schemas["TaxDeclarationListItem"];
type Status = Item["status"];
type Tab = "all" | Status;

const TABS: { id: Tab; label: string; count: (c: List["counts"]) => number }[] =
  [
    { id: "all", label: "All", count: (c) => c.employees },
    { id: "submitted", label: "Submitted", count: (c) => c.submitted },
    { id: "draft", label: "Draft", count: (c) => c.draft },
    { id: "not_started", label: "Not started", count: (c) => c.notStarted },
  ];
const STATUS_WORDS: Record<Status, string> = {
  submitted: "Submitted",
  draft: "Draft",
  not_started: "Not started",
};
// The kit's tones: submitted reads as done, a draft as waiting, not started as neutral.
const pill = (s: Status) => (
  <StatusPill
    status={s === "submitted" ? "approved" : s === "draft" ? "draft" : "none"}
    label={STATUS_WORDS[s]}
  />
);
const regimeWord = (r: "new" | "old" | null | undefined) =>
  r === "new" ? "New" : r === "old" ? "Old" : "—";
const dayMonth = (ts: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(ts));
const longDay = (ts: string | null | undefined) =>
  ts ? formatDate(ts.slice(0, 10)) : "";

type Load =
  | { kind: "loading" }
  | { kind: "ok"; data: List }
  | { kind: "fail"; message: string };

export function TaxDeclarations({
  api,
  canChange,
  canWindow,
  selfId,
  canExport = false,
}: {
  api: ApiClient;
  canChange: boolean;
  canWindow: boolean;
  selfId: string | null;
  /** D-75 (UX-D-039): Export for TDS, the tax year's declarations as a private CSV file. */
  canExport?: boolean;
}) {
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  // UX-D-036: the regime filter is the kit's Filter menu (Regime: New, Old, with counts).
  const [filters, setFilters] = useState<FilterValue>({});
  // UX-D-036: Sort over the declarations loaded (the year's, in one answer), the API's employee code first.
  const [sort, setSort] = useState<SortValue>({ by: "code", dir: "asc" });
  const [open, setOpen] = useState<string | null>(null);
  const [windowOpen, setWindowOpen] = useState(false);
  const [reminding, setReminding] = useState(false);

  useEffect(() => {
    let live = true;
    void listDeclarations(api).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setState({ kind: "ok", data: r.data });
      else if (r.kind === "signed_out") goToSignIn();
      else setState({ kind: "fail", message: failMessage(r) });
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  const data = state.kind === "ok" ? state.data : undefined;
  const shown = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return sortRows(
      data.data.filter(
        (d) =>
          (tab === "all" || d.status === tab) &&
          (!filters.regime?.length || filters.regime.includes(d.regime ?? "")) &&
          (!needle ||
            `${d.employee.name} ${d.employee.code}`
              .toLowerCase()
              .includes(needle)),
      ),
      sort,
      DECLARATION_SORT_KEYS,
    );
  }, [data, q, tab, filters, sort]);

  if (state.kind === "loading")
    return <LoadingRows rows={5} label="Loading tax declarations" />;
  if (state.kind === "fail")
    return <ErrorState message={state.message} onRetry={reload} />;
  const list = state.data;
  const year = list.taxYear;
  const index = open ? shown.findIndex((d) => d.employee.id === open) : -1;
  const pending = list.counts.employees - list.counts.submitted;
  async function remind() {
    setReminding(true);
    const r = await remindDeclarations(api, year);
    setReminding(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't send the reminders", description: failMessage(r) });
    // No Undo: a reminder is a notification already sent (D-68).
    const n = r.data.reminded;
    if (n === 0) return void toasts.success({ title: "Already reminded today", description: "Everyone waiting was reminded today already. One reminder a day." });
    toasts.success({
      title: "Reminders sent",
      description: `${n} ${n === 1 ? "person was" : "people were"} reminded in the app and by email.${r.data.alreadyToday > 0 ? ` ${r.data.alreadyToday} had been reminded today already.` : ""}`,
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Tax declarations"
        description={`Tax Year ${taxYearName(year)} investment declarations. Submitted declarations feed TDS from the next payroll run.`}
        actions={
          <>
              <button type="button" className={buttonClass} disabled={reminding || pending === 0} onClick={() => void remind()}>
                <Busy busy={reminding} label="Reminding…" icon={Send}>
                  Remind pending ({pending})
                </Busy>
              </button>
              {canWindow && (
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => setWindowOpen(true)}
                >
                  <CalendarDays aria-hidden="true" className="size-4" />
                  Set window
                </button>
              )}
              {canExport && (
                <ListExportButton
                  api={api}
                  kind="taxDeclarations"
                  body={{ taxYear: year }}
                  label="Export for TDS"
                  primary
                />
              )}
          </>
        }
        stats={
          <Kpis label="Declarations at a glance" stats inHeader>
            <Kpi
              label="Employees"
              value={list.counts.employees}
              detail="On payroll this tax year"
            />
            <Kpi
              label="New regime"
              value={list.counts.newRegime}
              detail="Declarations don't reduce TDS"
            />
            <Kpi
              label="Old regime"
              value={list.counts.oldRegime}
              detail="Deductions reduce TDS"
            />
            <Kpi
              label="Submitted to payroll"
              value={list.counts.submitted}
              detail={`${list.counts.draft} draft · ${list.counts.notStarted} not started`}
            />
            <Kpi
              label="Declarations close"
              value={list.window ? formatDate(list.window.closesOn) : "No window"}
              detail={
                list.window
                  ? `Proofs due ${formatDate(list.window.proofsDue)}`
                  : "Employees can change theirs at any time"
              }
            />
          </Kpis>
        }
      />

      {list.data.length === 0 ? (
        <EmptyState
          title={`Nobody is employed in Tax Year ${taxYearName(year)}`}
        >
          Declarations appear here for everyone employed during the year.
        </EmptyState>
      ) : (
        <section
          className={cn(cardClass, "overflow-hidden")}
          aria-labelledby="decl-list-h"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-4 py-3">
            <h2
              id="decl-list-h"
              className="text-[15px] font-semibold text-ac-fg"
            >
              Declarations
            </h2>
            {/* UX-D-036 (Declarations.dc.html L1033 .tblbar): search and the regime filter on the
                left, the status segment (.tseg) on the right. */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="relative">
                <Search
                  aria-hidden="true"
                  className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted"
                />
                <input
                  type="search"
                  aria-label="Search employees"
                  placeholder="Search employees"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px]")}
                />
              </span>
              <FilterMenu
                fields={[
                  {
                    id: "regime",
                    label: "Regime",
                    icon: Scale,
                    options: [
                      { value: "new", label: "New regime", count: list.counts.newRegime },
                      { value: "old", label: "Old regime", count: list.counts.oldRegime },
                    ],
                  },
                ]}
                value={filters}
                onChange={setFilters}
              />
              <SortMenu options={DECLARATION_SORTS} value={sort} onChange={setSort} />
            </div>
            {/* UX-F-023: a filter, not tabs (no panels): the export's .tseg as a radio group. */}
            <RadioGroup
              aria-label="Declaration status"
              className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0"
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    tab === t.id && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                  )}
                >
                  {t.label}
                  <span className="text-[11px] text-ac-muted tabular-nums">
                    {t.count(list.counts)}
                  </span>
                </button>
              ))}
            </RadioGroup>
          </div>
          {shown.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-ac-muted">
              No declarations match.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-ac-border text-[12px] text-ac-muted">
                    <th scope="col" className="px-4 py-2 font-medium">
                      Employee
                    </th>
                    <th scope="col" className="w-[90px] px-3 py-2 font-medium">
                      Regime
                    </th>
                    <th
                      scope="col"
                      className="w-[120px] px-3 py-2 text-right font-medium"
                    >
                      Deductions
                    </th>
                    <th scope="col" className="w-[150px] px-3 py-2 font-medium">
                      Status
                    </th>
                    <th scope="col" className="w-[90px] px-3 py-2 font-medium">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((d) => (
                    <tr
                      key={d.employee.id}
                      className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover"
                    >
                      <th scope="row" className="px-4 py-2 font-normal">
                        <button
                          type="button"
                          onClick={() => setOpen(d.employee.id)}
                          className="grid rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                        >
                          <span className="font-semibold text-ac-link hover:underline">
                            {d.employee.name}
                          </span>
                          <span className="text-[12px] text-ac-muted">
                            {d.employee.code}
                          </span>
                          <span className="sr-only">, open declaration</span>
                        </button>
                      </th>
                      <td className="px-3 py-2">{regimeWord(d.regime)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {paise(d.declared) ? money(d.declared) : "—"}
                      </td>
                      <td className="px-3 py-2">{pill(d.status)}</td>
                      <td className="px-3 py-2 text-ac-fg-2">
                        {d.updatedAt ? dayMonth(d.updatedAt) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {open && index >= 0 && (
        <DeclarationSheet
          key={open}
          api={api}
          item={shown[index]!}
          taxYear={year}
          position={{ index, total: shown.length }}
          canChange={canChange && open !== selfId}
          own={open === selfId}
          onMove={(step) => setOpen(shown[index + step]?.employee.id ?? open)}
          onClose={() => setOpen(null)}
          onChanged={reload}
        />
      )}
      {windowOpen && (
        <WindowDialog
          api={api}
          taxYear={year}
          current={list.window}
          onClose={() => setWindowOpen(false)}
          onSaved={() => {
            setWindowOpen(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

const DECLARATION_SORTS = [
  { value: "code", label: "Employee code" },
  { value: "name", label: "Name" },
  { value: "regime", label: "Regime" },
  { value: "declared", label: "Deductions" },
  { value: "status", label: "Status" },
  { value: "updated", label: "Updated" },
];
const DECLARATION_SORT_KEYS: Record<string, SortKey<Item>> = {
  code: (d) => d.employee.code,
  name: (d) => d.employee.name,
  regime: (d) => d.regime,
  declared: (d) => (paise(d.declared) ? Number(d.declared) : null),
  status: (d) => d.status,
  updated: (d) => d.updatedAt,
};

type SheetState =
  | { kind: "loading" }
  | { kind: "ok"; data: TaxDeclaration }
  | { kind: "fail"; message: string };

function DeclarationSheet({
  api,
  item,
  taxYear,
  position,
  canChange,
  own,
  onMove,
  onClose,
  onChanged,
}: {
  api: ApiClient;
  item: Item;
  taxYear: number;
  position: { index: number; total: number };
  canChange: boolean;
  own: boolean;
  onMove: (step: -1 | 1) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [state, setState] = useState<SheetState>({ kind: "loading" });
  const [editing, setEditing] = useState(false);
  const who = item.employee;

  useEffect(() => {
    let live = true;
    void getDeclaration(api, who.id, taxYear).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setState({ kind: "ok", data: r.data });
      else if (r.kind === "signed_out") goToSignIn();
      else setState({ kind: "fail", message: failMessage(r) });
    });
    return () => {
      live = false;
    };
  }, [api, who.id, taxYear]);

  const decl = state.kind === "ok" ? state.data : undefined;
  const sub = decl
    ? `${who.code} · ${decl.status === "not_started" ? "No regime chosen" : `${regimeWord(decl.values.regime)} regime`} · ${
        decl.status === "submitted"
          ? `Submitted ${longDay(decl.submittedAt)}`
          : STATUS_WORDS[decl.status]
      }`
    : who.code;

  function keys(e: React.KeyboardEvent) {
    if (!e.altKey || editing) return;
    if (e.key === "ArrowUp" && position.index > 0) {
      e.preventDefault();
      onMove(-1);
    }
    if (e.key === "ArrowDown" && position.index < position.total - 1) {
      e.preventDefault();
      onMove(1);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onKeyDown={keys}
        className="top-0 right-0 left-auto flex h-svh max-h-svh w-full max-w-[480px] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0 sm:max-w-[480px]"
      >
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pb-3 pr-12">
          <div className="min-w-0 flex-1">
            <DialogTitle>{who.name}</DialogTitle>
            <DialogDescription>{sub}</DialogDescription>
          </div>
        </div>
        <div className="flex items-center gap-2 border-b border-ac-border px-5 py-2 text-[12px] text-ac-muted">
          <span className="flex-1 tabular-nums">
            {position.index + 1} of {position.total}
          </span>
          <IconTip tip="Previous declaration">
            <button
              type="button"
              className={cn(buttonClass, "h-7 px-2")}
              aria-label="Previous declaration"
              disabled={editing || position.index === 0}
              onClick={() => onMove(-1)}
            >
              <ChevronUp aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
          <IconTip tip="Next declaration">
            <button
              type="button"
              className={cn(buttonClass, "h-7 px-2")}
              aria-label="Next declaration"
              disabled={editing || position.index === position.total - 1}
              onClick={() => onMove(1)}
            >
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {state.kind === "loading" && (
            <LoadingRows rows={4} label="Loading the declaration" />
          )}
          {state.kind === "fail" && <ErrorState message={state.message} />}
          {decl && !editing && (
            <div className="grid gap-4">
              {decl.status === "not_started" ? (
                <p className="text-[13px] text-ac-muted">
                  {who.name} hasn&apos;t started a declaration for Tax Year{" "}
                  {taxYearName(taxYear)}.
                </p>
              ) : (
                <ReadOnly values={decl.values} />
              )}
              {own ? (
                <p className="text-[12px] text-ac-muted">
                  Your own declaration: change it from My payroll.
                </p>
              ) : (
                canChange && (
                  <div>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => setEditing(true)}
                    >
                      Change declaration
                    </button>
                  </div>
                )
              )}
            </div>
          )}
          {decl && editing && (
            <ChangeForm
              api={api}
              decl={decl}
              taxYear={taxYear}
              onCancel={() => setEditing(false)}
              onSaved={(next, submitted) => {
                setState({ kind: "ok", data: next });
                setEditing(false);
                toasts.success({
                  title: submitted ? "Declaration submitted" : "Declaration changed",
                  description: `${who.name}'s declaration changed${submitted ? " and submitted" : ""}.`,
                });
                onChanged();
              }}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** What was declared, section by section; amounts left at nil are not listed. */
function ReadOnly({ values: v }: { values: TaxDeclarationValues }) {
  const nz = (x: string) => paise(x) !== 0n;
  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: "80C investments",
      rows: ITEMS_80C.filter((i) => nz(v.section80C[i.key])).map((i) => [
        i.label,
        money(v.section80C[i.key]),
      ]),
    },
    {
      title: "Other deductions",
      rows: OTHER.filter((i) => nz(v.otherDeductions[i.key] ?? "0.00")).map((i) => [
        `${i.code} · ${i.label}`,
        money(v.otherDeductions[i.key] ?? "0.00") + (i.flag && v.otherDeductions[i.flag.key] ? ` · ${i.flag.label}` : ""),
      ]),
    },
    {
      title: "House rent",
      rows: nz(v.rent.monthly)
        ? [
            [
              "Monthly rent",
              `${money(v.rent.monthly)} · ${v.rent.metro ? "Metro" : "Other city"}`,
            ],
            ["Landlord", v.rent.landlordName ?? "—"],
          ]
        : [],
    },
    {
      title: "Home loan",
      rows: nz(v.homeLoan.interest)
        ? [
            ["Interest (yearly)", money(v.homeLoan.interest)],
            ["Lender", v.homeLoan.lender ?? "—"],
          ]
        : [],
    },
    {
      title: "Other income",
      rows: INCOME.filter((i) => nz(v.otherIncome[i.key])).map((i) => [
        i.label,
        money(v.otherIncome[i.key]),
      ]),
    },
    {
      title: "Previous employer",
      rows: v.previousEmployer.employed
        ? PREVIOUS.map((i) => [i.label, money(v.previousEmployer[i.key])])
        : [],
    },
  ];
  return (
    <div className="grid gap-4">
      {sections.map((s) => (
        <section key={s.title} aria-label={s.title} className="grid gap-1.5">
          <h3 className="text-[12px] font-semibold tracking-[.04em] text-ac-muted uppercase">
            {s.title}
          </h3>
          {s.rows.length === 0 ? (
            <p className="text-[13px] text-ac-muted">Nothing declared</p>
          ) : (
            <dl className="grid gap-1 text-[13px]">
              {s.rows.map(([k, val]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-ac-fg-2">{k}</dt>
                  <dd className="text-right font-medium text-ac-fg tabular-nums">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
    </div>
  );
}

function ChangeForm({
  api,
  decl,
  taxYear,
  onCancel,
  onSaved,
}: {
  api: ApiClient;
  decl: TaxDeclaration;
  taxYear: number;
  onCancel: () => void;
  onSaved: (next: TaxDeclaration, submitted: boolean) => void;
}) {
  const [draft, setDraft] = useState<TaxDeclarationValues>(decl.values);
  const [reason, setReason] = useState("");
  const [submit, setSubmit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reasonError, setReasonError] = useState("");
  const [problem, setProblem] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (reason.trim().length < 3)
      return setReasonError("Give a reason of at least 3 characters.");
    setReasonError("");
    setProblem("");
    setBusy(true);
    const r = await changeDeclaration(api, decl.employee.id, taxYear, {
      values: draft,
      submit,
      reason: reason.trim(),
    });
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, submit);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "forbidden")
      return setProblem(
        "You can't change your own declaration, or you don't have permission to change declarations.",
      );
    if (r.kind === "invalid")
      return r.fields.reason
        ? setReasonError("Give a reason of at least 3 characters.")
        : setProblem(
            Object.values(r.fields).map(
              (c) =>
                FIELD_WORDS[c] ??
                "Check the amounts: whole rupees, none negative.",
            )[0]!,
          );
    setProblem(failMessage(r));
  }

  return (
    <form noValidate onSubmit={save} className="grid gap-5">
      <SelectField
        label="Tax regime"
        value={draft.regime}
        onChange={(e) => {
          const regime = e.target.value as "new" | "old";
          setDraft((v) => ({ ...v, regime }));
        }}
        options={[
          { value: "new", label: "New regime" },
          { value: "old", label: "Old regime" },
        ]}
      />
      <fieldset disabled={busy} className="grid min-w-0 gap-6">
        {STEPS.map(([k]) => (
          <DeclarationSection
            key={k}
            step={k}
            draft={draft}
            set={setDraft}
            estimate={undefined}
            taxYear={taxYear}
            landlordPanAbove={decl.landlordPanAbove}
            compact
          />
        ))}
      </fieldset>
      <div className="sticky -bottom-4 -mb-4 grid gap-3 border-t border-ac-border bg-ac-card pt-3 pb-4">
        <TextField
          label="Reason (shown in the audit log)"
          value={reason}
          maxLength={300}
          error={reasonError}
          onChange={(e) => setReason(e.target.value)}
        />
        <label className="flex items-center gap-2 text-[13px] text-ac-fg">
          <input
            type="checkbox"
            checked={submit}
            onChange={(e) => setSubmit(e.target.checked)}
            className="size-4 accent-[var(--color-ac-primary)]"
          />
          Submit for payroll
        </label>
        {/* UX-F-047: a refusal sits by the buttons, so the form does not move under the pointer. */}
          {problem && (
            <p
              role="alert"
              className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg"
            >
              {problem}
            </p>
          )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={buttonClass}
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={primaryClass}
            disabled={busy}
          >
            <Busy busy={busy} label="Saving the change" icon={Save}>
              Save change
            </Busy>
          </button>
        </div>
      </div>
    </form>
  );
}

const WINDOW_WORDS: Record<string, string> = {
  order:
    "The window must open before it closes, and proofs are due on or after it closes.",
  tax_year: "Each day must fall within the tax year, from 1 April to 31 March.",
};

function WindowDialog({
  api,
  taxYear,
  current,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  taxYear: number;
  current: List["window"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [opensOn, setOpens] = useState(current?.opensOn ?? `${taxYear}-04-01`);
  const [closesOn, setCloses] = useState(current?.closesOn ?? "");
  const [proofsDue, setProofs] = useState(current?.proofsDue ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    if (!opensOn || !closesOn || !proofsDue)
      return setProblem("Enter all three days.");
    setBusy(true);
    const r = await setDeclarationWindow(api, taxYear, {
      opensOn,
      closesOn,
      proofsDue,
    });
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid")
      return setProblem(
        Object.values(r.fields).map(
          (c) => WINDOW_WORDS[c] ?? "Check the days.",
        )[0]!,
      );
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Declaration window · Tax Year ${taxYearName(taxYear)}`}
      description="Employees can change their declaration between these days; outside them, only payroll can."
      submitLabel="Save window"
      busy={busy}
      problem={problem}
      onSubmit={save}
    >
      <TextField
        label="Opens on"
        type="date"
        value={opensOn}
        onChange={(e) => setOpens(e.target.value)}
      />
      <TextField
        label="Closes on"
        type="date"
        value={closesOn}
        onChange={(e) => setCloses(e.target.value)}
      />
      <TextField
        label="Proofs due"
        type="date"
        value={proofsDue}
        onChange={(e) => setProofs(e.target.value)}
      />
    </FormDialog>
  );
}
