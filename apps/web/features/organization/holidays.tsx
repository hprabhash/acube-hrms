"use client";
// Holiday calendar, HR editor (03-08; HR-015) and My holidays (01-06; PORT-003).
// Calendars are per year, either organisation-wide or for one branch. A draft takes new
// holidays and is published once; a published calendar is read-only and visible to
// employees. Dates are calendar dates, shown without time-zone shifts.
// Z-35a (D-25): each holiday has a type (a label only) and may be tentative; HR adds a holiday to
// several draft calendars of a year at once, copies a calendar to the next year (festival dates
// marked tentative to check), and confirms or moves a tentative holiday once published.
// Z-35b (D-25 (2)): a holiday may be optional; an employee chooses up to the yearly limit of them on
// My holidays, as leave of the company's optional holiday type.
import { useMemo, useState } from "react";
import { CalendarCheck, CalendarDays, CalendarPlus, Copy, MoveRight, Pencil, Plus, Send, Trash2 } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, StatusPill, TextField, buttonClass, cardClass, dangerClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  addHoliday,
  changeHoliday,
  chooseOptionalHoliday,
  copyCalendar,
  createCalendar,
  listBranches,
  listCalendars,
  myHolidayYear,
  publishCalendar,
  removeHoliday,
  settleHoliday,
  type Calendar,
  type Holiday,
} from "./org-client";
import { RecordEditor } from "./record-editor";
import { holidaysIcs, icsFileName } from "./ics";
import { saveFile } from "@/lib/save-file";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" });
const longDate = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const monthYear = fmt({ month: "long", year: "numeric" });
const shortDay = fmt({ weekday: "short" });
const isWeekend = (iso: string) => [0, 6].includes(day(iso).getUTCDay());

const TYPES: { value: Holiday["type"]; label: string }[] = [
  { value: "national", label: "National" },
  { value: "festival", label: "Festival" },
  { value: "regional", label: "Regional" },
  { value: "company", label: "Company" },
];
/** The type label, with the tentative or optional mark (D-25 (1) to (3)). */
const marks = (h: Holiday) => `${TYPES.find((t) => t.value === h.type)?.label ?? "Company"}${h.tentative ? " · tentative" : h.optional ? " · optional" : ""}`;
const KINDS = [
  { value: "holiday", label: "Holiday, for everyone" },
  { value: "optional", label: "Optional holiday, chosen by employees" },
];
const DATE_STATUS = [
  { value: "confirmed", label: "Confirmed" },
  { value: "tentative", label: "Tentative, to confirm later" },
];

function byMonth(holidays: readonly Holiday[]) {
  const groups = new Map<string, Holiday[]>();
  for (const h of [...holidays].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = h.date.slice(0, 7);
    groups.set(k, [...(groups.get(k) ?? []), h]);
  }
  return [...groups.entries()];
}

function DateTile({ iso }: { iso: string }) {
  const weekend = isWeekend(iso);
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid w-11 shrink-0 justify-items-center rounded-lg border py-1",
        weekend ? "border-ac-warning/40 bg-ac-warning-soft" : "border-ac-border bg-ac-card",
      )}
    >
      <span className={cn("text-[10px] font-semibold tracking-wide uppercase", weekend ? "text-ac-warning" : "text-ac-muted")}>{shortDay.format(day(iso))}</span>
      <span className="text-[17px] leading-6 font-bold text-ac-fg">{day(iso).getUTCDate()}</span>
    </span>
  );
}

type RowActions = { onEdit: (h: Holiday) => void; onRemove: (h: Holiday) => void };
type SettleActions = { onConfirm: (h: Holiday) => void; onMove: (h: Holiday) => void };

function HolidayRow({ h, actions, settle, choose }: { h: Holiday; actions?: RowActions; settle?: SettleActions; choose?: (h: Holiday) => void }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <DateTile iso={h.date} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-[14px] font-semibold text-ac-fg">{h.name}</span>
        <span className="text-[13px] text-ac-muted">
          {longDate.format(day(h.date))}
          {isWeekend(h.date) && <span className="text-ac-warning"> · falls on a weekend, no extra day off</span>}
        </span>
        <span className={cn("text-[12px]", h.tentative ? "text-ac-warning" : "text-ac-muted")}>{marks(h)}</span>
      </div>
      {h.optional && h.choice && (
        <span className={cn("shrink-0 text-[12px]", h.choice === "approved" ? "text-ac-success" : "text-ac-muted")}>
          {h.choice === "approved" ? "Chosen" : "Chosen, waiting for approval"}
        </span>
      )}
      {choose && h.optional && !h.choice && (
        <button type="button" className={cn(buttonClass, "shrink-0 px-2.5")} aria-label={`Choose ${h.name}`} onClick={() => choose(h)}>
          <CalendarCheck aria-hidden="true" className="size-4" />
          Choose
        </button>
      )}
      {settle && h.tentative && (
        <div className="flex shrink-0 gap-1">
          <button type="button" className={cn(buttonClass, "px-2.5")} aria-label={`Confirm ${h.name}`} onClick={() => settle.onConfirm(h)}>
            <CalendarCheck aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Confirm</span>
          </button>
          <button type="button" className={cn(buttonClass, "px-2.5")} aria-label={`Move ${h.name}`} onClick={() => settle.onMove(h)}>
            <MoveRight aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Move</span>
          </button>
        </div>
      )}
      {actions && (
        <div className="flex shrink-0 gap-1">
          <button type="button" className={cn(buttonClass, "px-2.5")} aria-label={`Edit ${h.name}`} onClick={() => actions.onEdit(h)}>
            <Pencil aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Edit</span>
          </button>
          <button type="button" className={cn(buttonClass, "px-2.5")} aria-label={`Remove ${h.name}`} onClick={() => actions.onRemove(h)}>
            <Trash2 aria-hidden="true" className="size-4" />
            <span className="max-sm:sr-only">Remove</span>
          </button>
        </div>
      )}
    </li>
  );
}

function MonthList({ year, holidays, actions, settle }: { year: number; holidays: readonly Holiday[]; actions?: RowActions; settle?: SettleActions }) {
  return (
    <ul aria-label={`Holidays in ${year}`} className={cn(cardClass, "overflow-hidden")}>
      {byMonth(holidays).map(([month, hs]) => (
        <li key={month}>
          <h3 className="flex items-baseline gap-2 border-b border-ac-border bg-ac-hover/50 px-4 py-2 text-[13px] font-semibold text-ac-fg">
            {monthYear.format(day(`${month}-01`))}
            <span className="text-[12px] font-normal text-ac-muted">
              {hs.length} {hs.length === 1 ? "holiday" : "holidays"}
            </span>
          </h3>
          <ul className="divide-y divide-ac-border border-b border-ac-border">
            {hs.map((h) => (
              <HolidayRow key={h.id} h={h} actions={actions} settle={settle} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function HolidayCalendarEditor({ api, initialYear, timeZone }: { api: ApiClient; initialYear: number; timeZone: string }) {
  const [year, setYear] = useState(initialYear);
  const [scope, setScope] = useState("");
  const [cals, reload] = useLoad(() => listCalendars(api), [api]);
  const [branches] = useLoad(() => listBranches(api), [api]);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState<Holiday | null>(null);
  const [removing, setRemoving] = useState<Holiday | null>(null);
  const [moving, setMoving] = useState<Holiday | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const years = useMemo(() => {
    const ys = new Set<number>([initialYear, initialYear + 1]);
    if (cals.kind === "ok") cals.data.forEach((c) => ys.add(c.year));
    return [...ys].sort((a, b) => b - a);
  }, [cals, initialYear]);

  if (cals.kind === "loading") return <LoadingRows rows={4} label="Loading holiday calendars" />;
  if (cals.kind !== "ok") return <ErrorState message={failMessage(cals)} onRetry={reload} />;

  const scopes = [{ value: "", label: "Whole organisation" }, ...(branches.kind === "ok" ? branches.data.filter((b) => b.status === "active").map((b) => ({ value: b.id, label: b.name })) : [])];
  const cal = cals.data.find((c) => c.year === year && (c.branch?.id ?? "") === scope);
  const scopeName = scopes.find((s) => s.value === scope)?.label ?? "Whole organisation";
  const nameOf = (c: Calendar) => c.branch?.name ?? "Whole organisation";
  // D-25 (5): the other draft calendars of the year a new holiday may join as well.
  const others = cal ? cals.data.filter((c) => c.year === year && c.status === "draft" && c.id !== cal.id) : [];
  const nextStarted = cals.data.some((c) => c.year === year + 1 && (c.branch?.id ?? "") === scope);
  const tentativeCount = cal?.holidays.filter((h) => h.tentative).length ?? 0;
  const optionalCount = cal?.holidays.filter((h) => h.optional).length ?? 0;

  async function act<T>(fn: () => Promise<Result<T>>, done?: (data: T) => void) {
    setBusy(true);
    setProblem(null);
    setNotice("");
    const r = await fn();
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      const messages: Record<string, string> = {
        calendar_published: "This calendar is already published.",
        calendar_exists: `The ${year + 1} calendar has already been started.`,
        not_tentative: "This holiday is no longer tentative.",
        date_taken: "This date already has a holiday.",
      };
      setProblem(r.kind === "conflict" && r.code && messages[r.code] ? messages[r.code]! : failMessage(r));
    } else done?.(r.data);
    reload();
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Year" className="w-32" value={String(year)} onChange={(e) => setYear(Number(e.target.value))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        <SelectField label="Calendar" className="w-60" value={scope} onChange={(e) => setScope(e.target.value)} options={scopes} />
        {cal && !nextStarted && (
          <button
            type="button"
            className={cn(buttonClass, cal.status === "published" && "ml-auto")}
            disabled={busy}
            onClick={() =>
              act(
                () => copyCalendar(api, cal.id),
                (r) =>
                  setNotice(
                    `Copied ${r.copied} ${r.copied === 1 ? "holiday" : "holidays"} to a ${year + 1} draft. Festival dates are marked tentative to check.` +
                      (r.skipped.length ? ` Not copied, no such day in ${year + 1}: ${r.skipped.join(", ")}.` : ""),
                  ),
              )
            }
          >
            <Copy aria-hidden="true" className="size-4" />
            Copy to {year + 1}
          </button>
        )}
        {cal?.status === "draft" && (
          <div className={cn("flex flex-wrap gap-2", nextStarted && "ml-auto")}>
            <button type="button" className={buttonClass} onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" className="size-4" />
              Add holiday
            </button>
            <button type="button" className={primaryClass} onClick={() => setConfirming(true)} disabled={cal.holidays.length === 0}>
              <Send aria-hidden="true" className="size-4" />
              Publish {year}
            </button>
          </div>
        )}
      </div>
      {branches.kind !== "loading" && branches.kind !== "ok" && (
        <p role="status" className="rounded-lg bg-ac-hover px-4 py-3 text-[13px] text-ac-fg">
          Only the organisation-wide calendar is shown. Branch calendars need access to branches (organization.structure.view).
        </p>
      )}
      {problem && (
        <p role="alert" className="rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      <p role="status" className={cn("text-[13px] text-ac-fg", notice ? "rounded-lg bg-ac-success-soft px-4 py-3" : "sr-only")}>
        {notice}
      </p>
      {!cal ? (
        <EmptyState
          title={`No ${year} calendar yet`}
          action={
            <button type="button" className={primaryClass} disabled={busy} onClick={() => act(() => createCalendar(api, scope ? { year, branchId: scope } : { year }))}>
              <Busy busy={busy} label="Starting…">
                Start {year} calendar
              </Busy>
            </button>
          }
        >
          {scope ? `Holidays only for ${scopeName}, in addition to the organisation-wide calendar.` : "Holidays for every branch. Branch calendars can add more."}
        </EmptyState>
      ) : (
        <>
          <div className={cn(cardClass, "flex flex-wrap items-center gap-3 px-4 py-3 text-[13px] text-ac-fg")}>
            <StatusPill status={cal.status} />
            <span>
              {year} calendar · {scopeName} · {cal.holidays.length} {cal.holidays.length === 1 ? "holiday" : "holidays"}
              {tentativeCount > 0 && ` · ${tentativeCount} tentative`}
              {optionalCount > 0 && ` · ${optionalCount} optional`}
              {cal.status === "draft"
                ? " · not yet visible to employees"
                : cal.publishedAt
                  ? ` · published ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(cal.publishedAt))}`
                  : ""}
            </span>
          </div>
          {cal.holidays.length === 0 ? (
            <EmptyState title="No holidays yet">Add the holidays this calendar observes, then publish it.</EmptyState>
          ) : (
            <MonthList
              year={year}
              holidays={cal.holidays}
              actions={cal.status === "draft" ? { onEdit: setEditing, onRemove: setRemoving } : undefined}
              settle={
                cal.status === "published"
                  ? {
                      onConfirm: (h) =>
                        act(
                          () => settleHoliday(api, h.id, {}),
                          () => setNotice(`${h.name} confirmed on ${longDate.format(day(h.date))}.`),
                        ),
                      onMove: setMoving,
                    }
                  : undefined
              }
            />
          )}
          {cal.status === "draft" && (
            <RecordEditor<Calendar>
              open={adding}
              onOpenChange={setAdding}
              title="Add holiday"
              submitLabel="Add holiday"
              editing={false}
              conflictField="date"
              conflictMessages={{ calendar_published: "This calendar is already published." }}
              fields={[
                { name: "name", label: "Name", required: true, maxLength: 200 },
                { name: "date", label: "Date", required: true, inputType: "date", hint: `A date in ${year}.` },
                { name: "type", label: "Type", kind: "select", options: TYPES, hint: "A label in the calendar; it changes no rules." },
                { name: "kind", label: "Kind", kind: "select", options: KINDS, hint: "Fixed once added." },
                { name: "dateStatus", label: "Date status", kind: "select", options: DATE_STATUS },
                ...(others.length
                  ? [
                      {
                        name: "also",
                        label: "Also add to",
                        kind: "checks" as const,
                        options: others.map((c) => ({ value: c.id, label: nameOf(c) })),
                        hint: `Other ${year} draft calendars, one per branch.`,
                      },
                    ]
                  : []),
              ]}
              initial={{ name: "", date: "", type: "company", kind: "holiday", dateStatus: "confirmed", also: "" }}
              check={(v) => ({ dateStatus: v.kind === "optional" && v.dateStatus === "tentative" ? "An optional holiday is not tentative." : undefined })}
              save={(v) =>
                addHoliday(api, cal.id, {
                  date: v.date!,
                  name: v.name!.trim(),
                  type: v.type as Holiday["type"],
                  tentative: v.dateStatus === "tentative",
                  optional: v.kind === "optional",
                  ...(v.also ? { alsoCalendarIds: v.also.split(",") } : {}),
                })
              }
              onSaved={reload}
            />
          )}
          {cal.status === "draft" && (
            <RecordEditor<Calendar>
              open={editing !== null}
              onOpenChange={(o) => !o && setEditing(null)}
              title="Edit holiday"
              submitLabel="Save holiday"
              editing
              conflictField="date"
              conflictMessages={{ calendar_published: "This calendar is already published." }}
              fields={[
                { name: "name", label: "Name", required: true, maxLength: 200 },
                { name: "date", label: "Date", required: true, inputType: "date", hint: `A date in ${year}.` },
                { name: "type", label: "Type", kind: "select", options: TYPES, hint: "A label in the calendar; it changes no rules." },
                { name: "dateStatus", label: "Date status", kind: "select", options: DATE_STATUS },
              ]}
              initial={{ name: editing?.name ?? "", date: editing?.date ?? "", type: editing?.type ?? "company", dateStatus: editing?.tentative ? "tentative" : "confirmed" }}
              save={(v) =>
                changeHoliday(api, cal.id, editing!.id, { date: v.date!, name: v.name!.trim(), type: v.type as Holiday["type"], tentative: v.dateStatus === "tentative" })
              }
              onSaved={reload}
            />
          )}
          <Dialog open={removing !== null} onOpenChange={(o) => !busy && !o && setRemoving(null)}>
            <DialogContent>
              <DialogTitle>Remove {removing?.name}?</DialogTitle>
              <DialogDescription>
                {removing && longDate.format(day(removing.date))} will no longer be a holiday in this draft. You can add it again before publishing.
              </DialogDescription>
              <div className="flex justify-end gap-2">
                <button type="button" className={buttonClass} disabled={busy} onClick={() => setRemoving(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={dangerClass}
                  disabled={busy}
                  onClick={async () => {
                    await act(() => removeHoliday(api, cal.id, removing!.id));
                    setRemoving(null);
                  }}
                >
                  <Busy busy={busy} label="Removing…">
                    Remove
                  </Busy>
                </button>
              </div>
            </DialogContent>
          </Dialog>
          <MoveDialog
            holiday={moving}
            year={year}
            busy={busy}
            onClose={() => setMoving(null)}
            onMove={async (h, date) => {
              await act(
                () => settleHoliday(api, h.id, { date }),
                () => setNotice(`${h.name} moved to ${longDate.format(day(date))}. The people it applies to are told.`),
              );
              setMoving(null);
            }}
          />
          <Dialog open={confirming} onOpenChange={(o) => !busy && setConfirming(o)}>
            <DialogContent>
              <DialogTitle>Publish the {year} calendar?</DialogTitle>
              <DialogDescription>
                Employees will see these {cal.holidays.length} holidays. A published calendar cannot be changed. Pending leave and approved
                leave not yet started in {year} are counted again, and the people affected are told.
              </DialogDescription>
              <div className="flex justify-end gap-2">
                <button type="button" className={buttonClass} disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={primaryClass}
                  disabled={busy}
                  onClick={async () => {
                    await act(() => publishCalendar(api, cal.id));
                    setConfirming(false);
                  }}
                >
                  <Busy busy={busy} label="Publishing…">
                    Publish
                  </Busy>
                </button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}

// D-25 (3): a tentative holiday of a published calendar moves to its confirmed date.
function MoveDialog({
  holiday,
  year,
  busy,
  onClose,
  onMove,
}: {
  holiday: Holiday | null;
  year: number;
  busy: boolean;
  onClose: () => void;
  onMove: (h: Holiday, date: string) => Promise<void>;
}) {
  const [date, setDate] = useState("");
  const [error, setError] = useState<string>();
  return (
    <FormDialog
      open={holiday !== null}
      onOpenChange={(o) => {
        if (!o) {
          setDate("");
          setError(undefined);
          onClose();
        }
      }}
      title={`Move ${holiday?.name ?? "holiday"}`}
      description={`Now ${holiday ? longDate.format(day(holiday.date)) : ""}. Leave touching either date is counted again, and the people this calendar applies to are told.`}
      submitLabel="Move holiday"
      busy={busy}
      onSubmit={async () => {
        if (!date.startsWith(String(year))) return setError(`Choose a date in ${year}.`);
        await onMove(holiday!, date);
        setDate("");
      }}
    >
      <TextField label="New date" type="date" required value={date} error={error} onChange={(e) => setDate(e.target.value)} />
    </FormDialog>
  );
}

const CHOOSE_PROBLEMS: Record<string, string> = {
  optional_holiday_limit: "You have chosen all the optional holidays this year allows.",
  overlapping_leave: "You already have leave on this day.",
  no_approver: "Nobody can approve your leave yet. Ask HR to set your reporting manager.",
};

export function MyHolidays({ api, year, today }: { api: ApiClient; year: number; today: string }) {
  const [state, reload] = useLoad(() => myHolidayYear(api, year), [api, year]);
  const [saved, setSaved] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading holidays" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const all = state.data.data;
  if (all.length === 0)
    return <EmptyState title={`No holidays published for ${year}`}>Your organisation has not published a holiday calendar for this year yet.</EmptyState>;
  // Z-35b (D-25 (2)): an optional day is the employee's holiday only once chosen and approved.
  const holidays = all.filter((h) => !h.optional || h.choice === "approved");
  const next = holidays.find((h) => h.date >= today);
  const allowance = state.data.optionalHolidays;
  const hasOptional = all.some((h) => h.optional);
  const typeId = allowance?.leaveTypeId ?? null;
  const canChoose = !!allowance && typeId !== null && allowance.chosen < allowance.limit && !busy;
  const choose = async (h: Holiday) => {
    setBusy(true);
    setProblem("");
    setSaved("");
    const r = await chooseOptionalHoliday(api, typeId!, h.date);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") setSaved(`${h.name} chosen. It is a holiday for you once approved.`);
    else setProblem((r.kind === "conflict" && r.code && CHOOSE_PROBLEMS[r.code]) || failMessage(r));
    reload();
  };
  // PORT-003: the published list as an .ics file, made in the browser (the design's "Add to calendar").
  const addToCalendar = () => {
    const name = icsFileName(year);
    saveFile(name, new Blob([holidaysIcs(holidays, { year, stamp: new Date().toISOString() })], { type: "text/calendar;charset=utf-8" }));
    setSaved(`${name} downloaded. Open it to add every holiday to Outlook or Google Calendar.`);
  };
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {next && (
          <p className={cn(cardClass, "flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-[13px] text-ac-fg")}>
            <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ac-primary" />
            <span>
              Next: <strong className="font-semibold">{next.name}</strong> on {longDate.format(day(next.date))}
            </span>
          </p>
        )}
        <button type="button" className={cn(buttonClass, "ml-auto")} onClick={addToCalendar}>
          <CalendarPlus aria-hidden="true" className="size-4" />
          Add to calendar
        </button>
      </div>
      {hasOptional && allowance && (
        <p className="text-[13px] text-ac-muted">
          {typeId === null
            ? "Choosing optional holidays is not set up yet. Ask HR."
            : `You have chosen ${allowance.chosen} of ${allowance.limit} optional holidays this year.`}
        </p>
      )}
      {problem && (
        <p role="alert" className="rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      <p role="status" className={cn("text-[13px] text-ac-fg", saved && "rounded-lg bg-ac-success-soft px-4 py-3")}>
        {saved}
      </p>
      <ul aria-label={`Holidays in ${year}`} className={cn(cardClass, "divide-y divide-ac-border overflow-hidden")}>
        {all.map((h) => (
          <HolidayRow key={h.id} h={h} choose={canChoose && h.date > today ? choose : undefined} />
        ))}
      </ul>
    </div>
  );
}
