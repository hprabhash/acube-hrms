"use client";
// The Timesheets tab of Approvals as the export's review (Approvals.dc.html L1019-1160; UX-C-019,
// UX-C-020): a metrics strip, the queue of submitted weeks with select-all and "Approve n", and the
// selected week's detail: who and when, actual, estimated and variance, hours by project and by day,
// the entries table with its total row, the approval history, and the decision buttons. The four
// figures come from the weeks in the queue; "Approved hours · last 6 weeks" and the median
// turnaround from GET /timesheets/review-summary (UX-C-019, D-79), with a placeholder of their
// size while it is read. The queue's Filter keeps the weeks over estimate or overdue. A rejected
// week goes back to draft (IMP-068 4), so the reject action is labelled "Return for correction".
import { useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { Busy, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { cn } from "@/lib/utils";
import { Avatar } from "@/features/employees/employees";
import { inboxBadges } from "@/features/approvals/approvals-logic";
import { dayLabel, hrs, weekDays, weekLabel, type TimesheetWeek } from "@/features/timesheets/timesheets-client";
import type { ApprovalRequest } from "./leave-client";

export type ReviewItem = { approval: ApprovalRequest; week?: TimesheetWeek | null };
/** The last 6 weeks' approved hours (oldest first) and the median turnaround in hours. */
export type ReviewTrend = { readonly weeks: readonly { readonly weekStart: string; readonly approvedHours: number }[]; readonly medianTurnaroundHours: number | null };

const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const isoDay = (iso: string) => new Date(`${iso}T00:00:00Z`);
/** "1.2 days" from 29 hours, "5 h" under a day. */
export function turnaroundWords(hours: number): string {
  return hours < 24 ? hrs(Math.round(hours * 10) / 10) : `${(hours / 24).toFixed(1)} days`;
}

/** The fifth tile (Approvals.dc.html L1026-1033): bars scaled to the busiest week, the period and the median. */
function TrendTile({ trend }: { trend: ReviewTrend | "loading" }) {
  if (trend === "loading")
    return (
      <div aria-hidden="true" className="grid content-start gap-1.5 bg-ac-card px-5 py-4 max-lg:col-span-2">
        <span className="h-4 w-44 animate-pulse rounded bg-ac-surface-2" />
        <span className="h-11 animate-pulse rounded bg-ac-surface-2" />
        <span className="h-4 w-40 animate-pulse rounded bg-ac-surface-2" />
      </div>
    );
  const most = Math.max(...trend.weeks.map((w) => w.approvedHours), 0);
  const first = trend.weeks[0];
  const last = trend.weeks.at(-1);
  const end = last ? new Date(isoDay(last.weekStart).getTime() + 6 * 86_400_000) : null;
  const period = first && end ? `${shortDay.format(isoDay(first.weekStart))} – ${shortDay.format(end)}` : "";
  return (
    <div className="grid content-start gap-1.5 bg-ac-card px-5 py-4 max-lg:col-span-2">
      <span className="text-[12px] font-medium text-ac-muted">Approved hours · last 6 weeks</span>
      <div role="img" aria-label={`Approved hours per week: ${trend.weeks.map((w) => w.approvedHours).join(", ")}`} className="flex h-11 items-end gap-1.5">
        {trend.weeks.map((w, i) => (
          <div
            key={w.weekStart}
            title={`Week of ${shortDay.format(isoDay(w.weekStart))}: ${hrs(w.approvedHours)}`}
            className={cn("flex-1 rounded-t-[2px]", i === trend.weeks.length - 1 ? "bg-ac-primary" : "bg-ac-c3", w.approvedHours === 0 && "bg-ac-border")}
            style={{ height: `${most > 0 ? Math.max(2, Math.round((w.approvedHours / most) * 44)) : 2}px` }}
          />
        ))}
      </div>
      <span className="text-[11px] text-ac-muted">
        {period} · {trend.medianTurnaroundHours === null ? "no approvals of yours to time yet" : `median turnaround ${turnaroundWords(trend.medianTurnaroundHours)}`}
      </span>
    </div>
  );
}

/** The danger outline of the export's Reject (error border and text on the card). */
export const dangerOutlineClass = cn(buttonClass, "border-ac-error/50 text-ac-error hover:bg-ac-error-soft");

const total = (w: TimesheetWeek, k: "actualHours" | "estimatedHours") => w.entries.reduce((n, e) => n + e[k], 0);

/** "+1.5 h" or "−2 h" or "0 h": actual less estimated. */
export function varianceWords(w: TimesheetWeek): string {
  const v = total(w, "actualHours") - total(w, "estimatedHours");
  return v > 0 ? `+${hrs(v)}` : v < 0 ? `−${hrs(-v)}` : hrs(0);
}

/** Hours by project, most first. */
export function projectHours(w: TimesheetWeek): { name: string; client: string; hours: number }[] {
  const m = new Map<string, { name: string; client: string; hours: number }>();
  for (const e of w.entries) {
    const x = m.get(e.project.id) ?? { name: e.project.name, client: e.client.name, hours: 0 };
    x.hours += e.actualHours;
    m.set(e.project.id, x);
  }
  return [...m.values()].sort((a, b) => b.hours - a.hours);
}

export function TimesheetReview<T extends ReviewItem>({
  items: all,
  trend,
  timeZone,
  name,
  describe,
  submitted,
  busy,
  selected,
  bulkable,
  onToggle,
  onToggleAll,
  onBulkApprove,
  onApprove,
  onReturn,
}: {
  items: T[];
  /** The review summary; "loading" while read, null when it could not be. */
  trend?: ReviewTrend | "loading" | null;
  timeZone: string;
  name: (item: T) => string;
  describe: (item: T) => string;
  submitted: (at: string, timeZone: string) => string;
  busy: string | null;
  selected: string[];
  bulkable: (item: T) => boolean;
  onToggle: (id: string) => void;
  onToggleAll: (on: boolean) => void;
  onBulkApprove: () => void;
  onApprove: (item: T) => void;
  onReturn: (item: T) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterValue>({});
  const over = (i: T) => !!i.week && total(i.week, "actualHours") > total(i.week, "estimatedHours");
  const flags = filter.flag ?? [];
  const items = all.filter((i) => (!flags.includes("over") || over(i)) && (!flags.includes("overdue") || i.approval.overdue));
  const open = items.find((i) => i.approval.id === openId) ?? items[0];
  const eligible = items.filter(bulkable);
  const chosen = eligible.filter((i) => selected.includes(i.approval.id));
  const many = all.length > 1; // one week is decided in its pane, with nothing to select
  const weeks = all.flatMap((i) => (i.week ? [i.week] : []));
  const metrics = [
    { label: "Weeks waiting", value: String(all.length), note: "Submitted and waiting for you" },
    { label: "Hours to review", value: hrs(weeks.reduce((n, w) => n + total(w, "actualHours"), 0)), note: "Actual hours in those weeks" },
    { label: "Over estimate", value: String(weeks.filter((w) => total(w, "actualHours") > total(w, "estimatedHours")).length), note: "Weeks with more hours than estimated" },
    { label: "Overdue", value: String(all.filter((i) => i.approval.overdue).length), note: "Past the company's reminder days" },
  ];

  return (
    <>
      <section aria-label="Timesheet metrics" className={cn(cardClass, "grid grid-cols-2 gap-px overflow-hidden rounded-[14px] bg-ac-border", trend ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {metrics.map((m) => (
          <div key={m.label} className="grid content-start gap-1 bg-ac-card px-5 py-4 max-sm:px-4 max-sm:py-3">
            <span className="text-[12px] font-medium text-ac-muted">{m.label}</span>
            <span className="num text-[24px] leading-[30px] font-semibold text-ac-fg">{m.value}</span>
            <span className="text-[11px] leading-4 text-ac-muted">{m.note}</span>
          </div>
        ))}
        {trend && <TrendTile trend={trend} />}
      </section>
      <div className="flex flex-wrap items-start gap-5">
        <section aria-labelledby="queue-h" className={cn(cardClass, "min-w-0 flex-[1_1_320px] overflow-hidden rounded-[14px]")}>
          <div className="flex items-center gap-2.5 border-b border-ac-border px-4 py-3">
            {many && (
              <input
                id="queue-all"
                type="checkbox"
                className="size-4 accent-ac-primary"
                aria-label="Select all"
                disabled={eligible.length === 0}
                checked={eligible.length > 0 && chosen.length === eligible.length}
                onChange={(e) => onToggleAll(e.target.checked)}
              />
            )}
            <h2 id="queue-h" className="flex-1 text-[13px] font-semibold text-ac-fg">
              Submitted weeks <span className="font-normal text-ac-muted">· {all.length} pending</span>
            </h2>
            <FilterMenu
              fields={[
                {
                  id: "flag",
                  label: "Flags",
                  options: [
                    { value: "over", label: "Over estimate", count: all.filter(over).length },
                    { value: "overdue", label: "Overdue", count: all.filter((i) => i.approval.overdue).length },
                  ],
                },
              ]}
              value={filter}
              onChange={setFilter}
            />
          </div>
          {items.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-ac-muted">No submitted week matches the filter.</p>}
          <ul aria-label="Waiting for your decision">
            {items.map((item) => {
              const on = item.approval.id === open?.approval.id;
              const badges = inboxBadges(item.approval);
              return (
                <li
                  key={item.approval.id}
                  className={cn("flex items-center gap-2.5 border-b border-ac-border pl-4 last:border-b-0", on && "bg-ac-primary-soft/60 shadow-[inset_3px_0_0_var(--ac-primary)]")}
                >
                  {!many ? null : bulkable(item) ? (
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-ac-primary"
                      aria-label={`Select ${describe(item)}`}
                      checked={selected.includes(item.approval.id)}
                      onChange={() => onToggle(item.approval.id)}
                    />
                  ) : (
                    <span aria-hidden="true" className="size-4 shrink-0" />
                  )}
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setOpenId(item.approval.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pr-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                  >
                    {/* The row's name is what it shows, after "Open": the person, the week, its marks and
                        the hours (WCAG 2.5.3, found by the browser suite). The spaces are for that name;
                        between boxes they take no room. */}
                    <span className="sr-only">Open</span>{" "}
                    <Avatar name={name(item)} />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate text-[13px] font-semibold text-ac-fg">{name(item)}</span>{" "}
                      <span className="truncate text-[12px] text-ac-muted">{item.week ? weekLabel(item.week.weekStart) : "Week not loaded"}</span>{" "}
                      {badges.length > 0 && (
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          {badges.map((b) => (
                            <span key={b} className={cn("rounded-[4px] px-1.5 text-[11px] leading-[18px] font-medium text-ac-fg", b === "Overdue" ? "bg-ac-warning-soft" : "bg-ac-surface-2")}>
                              {b}{" "}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>{" "}
                    {item.week && <span className="num text-[13px] font-semibold text-ac-fg">{hrs(total(item.week, "actualHours"))}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {many && (
            <div className="grid gap-1.5 border-t border-ac-border px-4 py-3">
              <button type="button" className={primaryClass} disabled={chosen.length === 0} onClick={onBulkApprove}>
                <Check aria-hidden="true" className="size-4" />
                {chosen.length > 0 ? `Approve ${chosen.length} selected` : "Select requests to approve"}
              </button>
              <p className="text-[12px] text-ac-muted">Weeks over their estimate are worth a look before approving in bulk.</p>
            </div>
          )}
        </section>
        {open && (
          <WeekPane
            item={open}
            who={name(open)}
            label={describe(open)}
            submittedAt={submitted(open.approval.submittedAt, timeZone)}
            busy={busy === open.approval.id}
            timeZone={timeZone}
            submitted={submitted}
            onApprove={() => onApprove(open)}
            onReturn={() => onReturn(open)}
          />
        )}
      </div>
    </>
  );
}

function WeekPane({
  item,
  who,
  label,
  submittedAt,
  busy,
  timeZone,
  submitted,
  onApprove,
  onReturn,
}: {
  item: ReviewItem;
  who: string;
  label: string;
  submittedAt: string;
  busy: boolean;
  timeZone: string;
  submitted: (at: string, timeZone: string) => string;
  onApprove: () => void;
  onReturn: () => void;
}) {
  const week = item.week;
  const notes = week?.entries.filter((e) => e.note) ?? [];
  const decided = item.approval.steps.filter((s) => s.decidedAt);
  return (
    <section aria-label={label} className={cn(cardClass, "grid min-w-0 flex-[2_1_520px] overflow-hidden rounded-[14px]")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
        <span className="[&>span]:size-11 [&>span]:text-[14px]">
          <Avatar name={who} />
        </span>
        <div className="grid min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-ac-fg">{who}</h2>
          <p className="text-[12px] text-ac-muted">
            {week ? (
              <>
                Timesheet for {weekLabel(week.weekStart)} · <strong className="font-semibold text-ac-fg">{hrs(total(week, "actualHours"))}</strong> · {week.entries.length}{" "}
                {week.entries.length === 1 ? "entry" : "entries"}
              </>
            ) : (
              <>Timesheet week · submitted {submittedAt}</>
            )}
          </p>
        </div>
      </div>
      {!week ? (
        <p className="px-5 py-4 text-[13px] text-ac-muted">The week&apos;s entries could not be loaded. Refresh the page to decide it.</p>
      ) : (
        <div className="grid gap-4 px-5 py-4">
          <dl className="grid grid-cols-3 gap-3">
            {(
              [
                ["Actual", hrs(total(week, "actualHours"))],
                ["Estimated", hrs(total(week, "estimatedHours"))],
                ["Variance", varianceWords(week)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid gap-0.5 rounded-md bg-ac-surface-2 px-3 py-2">
                <dt className="text-[12px] text-ac-muted">{k}</dt>
                <dd className={cn("num text-[18px] font-semibold", k === "Variance" && v.startsWith("+") ? "text-ac-warning" : "text-ac-fg")}>{v}</dd>
              </div>
            ))}
          </dl>
          <ul aria-label="Hours by project" className="flex flex-wrap gap-1.5">
            {projectHours(week).map((p) => (
              <li key={p.name} className="rounded-[4px] bg-ac-surface-2 px-2 py-0.5 text-[12px] text-ac-fg-2">
                {p.client} · {p.name} <span className="num font-semibold text-ac-fg">{hrs(p.hours)}</span>
              </li>
            ))}
          </ul>
          <ul aria-label={`Hours by day, ${weekLabel(week.weekStart)}`} className="grid grid-cols-7 overflow-hidden rounded-md border border-ac-border text-center text-[12px] text-ac-muted">
            {weekDays(week.weekStart).map((d) => {
              const h = week.entries.filter((e) => e.workDate === d).reduce((n, e) => n + e.actualHours, 0);
              return (
                <li key={d} className="min-w-0 py-1.5 not-last:border-r not-last:border-ac-border">
                  <span className="block">{dayLabel(d).slice(0, 3)}</span>{" "}
                  <span className={cn("num block", h > 0 ? "font-semibold text-ac-fg" : "text-ac-muted")}>{hrs(h)}</span>
                </li>
              );
            })}
          </ul>
          {/* Four columns, so every hour is in view on a phone too: the export's Client · project and Jira
              columns are the line under the work (IMP-427). */}
          <div className="overflow-hidden rounded-md border border-ac-border">
            <table aria-label={`Entries, ${weekLabel(week.weekStart)}`} className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-ac-border bg-ac-surface-2 text-left text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                  <th scope="col" className="px-3 py-2 max-sm:px-2">Date</th>
                  <th scope="col" className="px-3 py-2 max-sm:px-2">Work</th>
                  <th scope="col" className="px-3 py-2 max-sm:px-2 text-right">Est.</th>
                  <th scope="col" className="px-3 py-2 max-sm:px-2 text-right">Actual</th>
                </tr>
              </thead>
              <tbody>
                {week.entries.map((e) => {
                  const over = e.actualHours > e.estimatedHours;
                  return (
                    <tr key={e.id} className="border-b border-ac-border">
                      <td className="px-3 py-2 max-sm:px-2 align-top whitespace-nowrap text-ac-fg">
                        {/* Two lines on a phone, which leaves the work its width. */}
                        <span className="max-sm:block">{dayLabel(e.workDate).slice(0, 3)}</span> {dayLabel(e.workDate).slice(4)}
                      </td>
                      <td className="w-full px-3 py-2 max-sm:px-2 [overflow-wrap:anywhere]">
                        <span className="block text-ac-fg">{e.title}</span>
                        <span className="block text-[12px] text-ac-muted">
                          {e.client.name} · {e.project.name}
                          {e.jiraRef && (
                            <>
                              {" · "}
                              <span className="font-mono">{e.jiraRef}</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="num px-3 py-2 max-sm:px-2 text-right align-top whitespace-nowrap text-ac-muted">{hrs(e.estimatedHours)}</td>
                      <td className={cn("num px-3 py-2 max-sm:px-2 text-right align-top whitespace-nowrap font-semibold", over ? "text-ac-error" : "text-ac-fg")}>
                        {hrs(e.actualHours)}
                        {over && <span className="sr-only"> (over the estimate)</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-ac-border-strong font-semibold">
                  <th scope="row" colSpan={2} className="px-3 py-2 max-sm:px-2 text-left text-ac-fg">
                    Total
                  </th>
                  <td className="num px-3 py-2 max-sm:px-2 text-right align-top whitespace-nowrap text-ac-muted">{hrs(total(week, "estimatedHours"))}</td>
                  <td className="num px-3 py-2 max-sm:px-2 text-right align-top whitespace-nowrap text-ac-fg">{hrs(total(week, "actualHours"))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {notes.length > 0 && (
            <div className="grid gap-1">
              <h3 className="text-[13px] font-semibold text-ac-fg">Employee notes</h3>
              <ul className="grid gap-1 text-[13px] text-ac-fg-2">
                {notes.map((e) => (
                  <li key={e.id} className="break-words">
                    {dayLabel(e.workDate)}: {e.note}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid gap-1.5">
            <h3 className="text-[13px] font-semibold text-ac-fg">Approval history</h3>
            <ol aria-label="Approval history" className="grid gap-2 border-l border-ac-border pl-3 text-[12px] text-ac-muted">
              <li>
                <span className="font-medium text-ac-fg">Submitted</span> by {item.approval.requestedBy.displayName} · {submitted(item.approval.submittedAt, timeZone)}
              </li>
              {decided.map((s) => (
                <li key={s.id}>
                  <span className="font-medium text-ac-fg">{s.status === "approved" ? "Approved" : s.status === "rejected" ? "Returned" : "Skipped"}</span> by{" "}
                  {(s.decidedBy ?? s.approver).displayName} · {submitted(s.decidedAt!, timeZone)}
                </li>
              ))}
              <li>
                <span className="font-medium text-ac-fg">Waiting</span> for your decision
              </li>
            </ol>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ac-border bg-ac-surface-2 px-5 py-3">
        <p className="text-[12px] text-ac-muted">Approving locks the week. Returning it sends it back to draft with your reason.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={dangerOutlineClass} disabled={busy || !week} aria-label={`Return for correction: ${label}`} onClick={onReturn}>
            <Undo2 aria-hidden="true" className="size-4" />
            Return for correction
          </button>
          <button type="button" className={primaryClass} disabled={busy || !week} aria-label={`Approve ${label}`} onClick={onApprove}>
            <Busy busy={busy} label="Approving…" icon={Check} >
              Approve
            </Busy>
          </button>
        </div>
      </div>
    </section>
  );
}
