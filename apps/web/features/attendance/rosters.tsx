"use client";
// Weekly rotating rosters (Z-32h; owner decision D-22b (6)): one to four weekly patterns, Monday to
// Sunday, each day a shift or a rest day, repeating from a Monday. While in force a roster decides
// each day's shift, before the assignment and the branch's shift. Less than 21 days' notice is
// allowed with a warning; the API says why it refuses anything else.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, FormDialog, LoadingRows, SelectField, TextField } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { ScrollRegion } from "@/features/employees/employees";
import { endRoster, listRosters, setRoster, shortDay, type Roster } from "./attendance-client";
import type { Shift } from "./shifts-logic";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const small = "rounded-md border border-ac-border px-2.5 py-1 text-[12px] font-medium text-ac-fg hover:bg-ac-surface-2";

const MESSAGES: Record<string, string> = {
  not_monday: "A roster starts on a Monday.",
  no_working_day: "Give at least one working day.",
  roster_scheduled: "A roster already starts on or after this date. End it first.",
  period_closed: "The payroll for that month is approved: the roster cannot change days in it.",
  night_safeguards_missing:
    "A shift in this roster falls in the state's night hours: confirm the night safeguards (Attendance › Shifts & rules) and record the employee's written consent first.",
  daily_cap: "A shift in this roster is longer than the daily limit of the employee's state (provisional default, BR-ATT-001).",
  inactive: "A shift in this roster is inactive. Choose active shifts.",
  not_found: "A shift in this roster no longer exists.",
  invalid: "The last day cannot be before the roster starts.",
  later: "An ended roster only ends earlier.",
};

function refusal(f: Fail): string {
  if (f.kind === "conflict" && f.code && MESSAGES[f.code]) return MESSAGES[f.code]!;
  if (f.kind === "invalid") {
    const code = Object.values(f.fields)[0];
    if (code && MESSAGES[code]) return MESSAGES[code]!;
  }
  return failMessage(f);
}

function summary(r: Roster, today: string): string {
  const weeks = `${r.weeks.length} ${r.weeks.length === 1 ? "week" : "weeks"}`;
  const state = r.endsOn ? `until ${shortDay(r.endsOn)}` : r.startsOn > today ? "starts later" : "in force";
  return `From ${shortDay(r.startsOn)} · ${weeks} · ${state}`;
}

export function Rosters({
  api,
  employeeId,
  today,
  canManage,
  shifts,
}: {
  api: ApiClient;
  employeeId: string;
  today: string;
  canManage: boolean;
  shifts: readonly Shift[];
}) {
  const [state, reload] = useLoad(() => listRosters(api, employeeId), [api, employeeId]);
  const [setting, setSetting] = useState(false);
  const [ending, setEnding] = useState<Roster | null>(null);
  if (state.kind === "forbidden" || state.kind === "not_found") return null;
  if (state.kind === "loading") return <LoadingRows rows={1} label="Loading rosters" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const list = state.data.data.slice(0, 3);
  return (
    <div className="grid gap-2 border-t border-ac-border pt-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 font-semibold text-ac-fg">Roster</span>
        {canManage && (
          <button type="button" className={small} onClick={() => setSetting(true)}>
            Set a roster
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <p className="text-ac-muted">No roster: the shift assignment or the branch&apos;s shift applies.</p>
      ) : (
        list.map((r) => (
          <div key={r.id} className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 text-ac-fg">{summary(r, today)}</span>
              {canManage && (!r.endsOn || r.endsOn >= today) && (
                <button type="button" className={small} aria-label={`End the roster from ${shortDay(r.startsOn)}`} onClick={() => setEnding(r)}>
                  End
                </button>
              )}
            </div>
            <ScrollRegion label={`Roster from ${shortDay(r.startsOn)}, scrollable`}>
              <table aria-label={`Roster from ${shortDay(r.startsOn)}`} className="w-full min-w-[520px] text-left text-[12px]">
                <thead className="text-ac-muted">
                  <tr>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Week
                    </th>
                    {DAYS.map((d) => (
                      <th key={d} scope="col" className="py-1 pr-2 font-medium">
                        {d.slice(0, 3)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.weeks.map((w, i) => (
                    <tr key={i} className="border-t border-ac-border">
                      <th scope="row" className="py-1 pr-2 font-medium text-ac-fg">{`Week ${i + 1}`}</th>
                      {w.map((d, j) => (
                        <td key={j} className={d ? "py-1 pr-2 text-ac-fg" : "py-1 pr-2 text-ac-muted"}>
                          {d ? d.name : "Rest"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </div>
        ))
      )}
      {setting && (
        <SetRoster
          api={api}
          employeeId={employeeId}
          today={today}
          shifts={shifts}
          onClose={() => setSetting(false)}
          onSet={(warnings) => {
            setSetting(false);
            // The outcome is a toast (D-68), with the server's warnings (such as short notice).
            toasts.success({ title: "Roster set", description: ["Roster set.", ...warnings].join(" ") });
            reload();
          }}
        />
      )}
      {ending && (
        <EndRoster
          api={api}
          employeeId={employeeId}
          roster={ending}
          today={today}
          onClose={() => setEnding(null)}
          onEnded={() => {
            setEnding(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function nextMonday(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

function SetRoster({
  api,
  employeeId,
  today,
  shifts,
  onClose,
  onSet,
}: {
  api: ApiClient;
  employeeId: string;
  today: string;
  shifts: readonly Shift[];
  onClose: () => void;
  onSet: (warnings: string[]) => void;
}) {
  const [startsOn, setStartsOn] = useState(nextMonday(today));
  const [count, setCount] = useState(1);
  const [grid, setGrid] = useState<string[][]>(() => Array.from({ length: 4 }, () => Array<string>(7).fill("")));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const options = [{ value: "", label: "Rest day" }, ...shifts.filter((s) => s.active).map((s) => ({ value: s.id, label: `${s.name} (${s.startTime}–${s.endTime})` }))];

  async function submit() {
    setProblem(null);
    if (new Date(`${startsOn}T00:00:00Z`).getUTCDay() !== 1) {
      setProblem(MESSAGES.not_monday!);
      return;
    }
    const weeks = grid.slice(0, count).map((w) => w.map((d) => (d === "" ? null : d)));
    if (weeks.every((w) => w.every((d) => d === null))) {
      setProblem(MESSAGES.no_working_day!);
      return;
    }
    setBusy(true);
    const res = await setRoster(api, employeeId, { startsOn, weeks });
    setBusy(false);
    if (res.kind === "ok") onSet(res.data.warnings.map((w) => w.message));
    else setProblem(refusal(res));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Set a roster"
      description="Each day is a shift or a rest day; the weeks repeat from the start. The roster in force ends the day before. Less than 21 days' notice is allowed, with a warning."
      submitLabel="Set roster"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Starts on (a Monday)" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
      <SelectField
        label="Weeks in the rotation"
        value={String(count)}
        onChange={(e) => setCount(Number(e.target.value))}
        options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? "week" : "weeks"}` }))}
      />
      {grid.slice(0, count).map((w, i) => (
        <fieldset key={i} className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">{`Week ${i + 1}`}</legend>
          {DAYS.map((d, j) => (
            <SelectField
              key={d}
              label={`Week ${i + 1}, ${d}`}
              value={w[j]}
              options={options}
              onChange={(e) => setGrid((g) => g.map((x, k) => (k === i ? x.map((y, m) => (m === j ? e.target.value : y)) : x)))}
            />
          ))}
        </fieldset>
      ))}
    </FormDialog>
  );
}

function EndRoster({
  api,
  employeeId,
  roster,
  today,
  onClose,
  onEnded,
}: {
  api: ApiClient;
  employeeId: string;
  roster: Roster;
  today: string;
  onClose: () => void;
  onEnded: () => void;
}) {
  const [endsOn, setEndsOn] = useState(roster.startsOn > today ? roster.startsOn : today);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setProblem(null);
    if (endsOn < roster.startsOn) {
      setProblem(MESSAGES.invalid!);
      return;
    }
    setBusy(true);
    const res = await endRoster(api, employeeId, roster.id, endsOn);
    setBusy(false);
    if (res.kind === "ok") onEnded();
    else setProblem(refusal(res));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="End the roster"
      description="From the day after, the shift assignment or the branch's shift applies again."
      submitLabel="End roster"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Last day" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} required />
    </FormDialog>
  );
}
