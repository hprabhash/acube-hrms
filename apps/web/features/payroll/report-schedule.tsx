"use client";
// UX-D-032 (PayrollReports.dc.html L2348, the header's "Schedule email", lucide mail; owner decision
// D-81 (2)): the payroll report on screen emailed to the person who schedules it, weekly on a weekday
// or monthly on a day (1 to 28), as a link to sign in and open it, never the figures. The API refuses
// someone who does not read the report for every branch; the worker stops sending if they lose it.
// The person's schedules are read when the dialog opens, so the page asks nothing more on load.
import { useState } from "react";
import { Mail } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Busy, buttonClass, FormDialog, SelectField } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { call, failMessage, type Fail } from "@/lib/api-result";
import { dayWords } from "@/features/exits/exits-logic";

type Report = Schemas["PayrollReportName"];
type Schedule = Schemas["PayrollReportSchedule"];
type Frequency = Schedule["frequency"];

export const listReportSchedules = (api: ApiClient) => call<Schemas["PayrollReportScheduleList"]>(() => api.GET("/payroll/report-schedules"));
export const setReportSchedule = (api: ApiClient, report: Report, body: Schemas["PayrollReportSchedulePut"]) =>
  call<Schedule>(() => api.PUT("/payroll/report-schedules/{report}", { params: { path: { report } }, body }));
export const removeReportSchedule = (api: ApiClient, report: Report) =>
  call<undefined>(() => api.DELETE("/payroll/report-schedules/{report}", { params: { path: { report } } }));

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** "Emailed every Monday", or "Emailed on the 2nd of each month". */
export function scheduleWords(s: Pick<Schedule, "frequency" | "weekday" | "monthDay">): string {
  return s.frequency === "weekly" ? `Emailed every ${WEEKDAYS[(s.weekday ?? 1) - 1]}` : `Emailed on the ${ordinal(s.monthDay ?? 1)} of each month`;
}

function refusal(f: Fail): string {
  if (f.kind === "forbidden") return "Only people who read this report for every branch can schedule it.";
  return failMessage(f);
}

export function ScheduleEmailButton({ api, report, reportLabel }: { api: ApiClient; report: Report; reportLabel: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [current, setCurrent] = useState<Schedule | null>(null);
  const [emailReady, setEmailReady] = useState(true);
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [weekday, setWeekday] = useState(1);
  const [monthDay, setMonthDay] = useState(1);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    setLoading(true);
    const r = await listReportSchedules(api);
    setLoading(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't read your schedules", description: failMessage(r) });
    const s = r.data.data.find((x) => x.report === report) ?? null;
    setCurrent(s);
    setEmailReady(r.data.emailReady);
    setFrequency(s?.frequency ?? "monthly");
    setWeekday(s?.weekday ?? 1);
    setMonthDay(s?.monthDay ?? 1);
    setProblem(null);
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await setReportSchedule(api, report, frequency === "weekly" ? { frequency, weekday } : { frequency, monthDay });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(refusal(r));
    setOpen(false);
    toasts.success({ title: "Email scheduled", description: `${scheduleWords(r.data)}. The first goes on ${dayWords(r.data.nextRunOn)}.` });
  }

  async function stop() {
    setBusy(true);
    setProblem(null);
    const r = await removeReportSchedule(api, report);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok" && r.kind !== "not_found") return setProblem(refusal(r));
    setOpen(false);
    toasts.success({ title: "Emails stopped", description: `${reportLabel} is no longer emailed to you.` });
  }

  return (
    <>
      <button type="button" className={buttonClass} disabled={loading} onClick={() => void start()}>
        <Busy busy={loading} label="Opening" icon={Mail}>
          Schedule email
        </Busy>
      </button>
      {open && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setOpen(false)}
          title={`Schedule email: ${reportLabel}`}
          description="On the day, you get an email with a link to sign in and open this report. It holds no figures, and it stops if you can no longer read the report."
          submitLabel="Save schedule"
          busy={busy}
          problem={problem}
          onSubmit={() => void save()}
        >
          {current && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg-2">
              <span>{`${scheduleWords(current)}. Next on ${dayWords(current.nextRunOn)}.`}</span>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => void stop()}>
                Stop emails
              </button>
            </div>
          )}
          {!emailReady && (
            <p className="text-[12.5px] text-ac-warning">
              Your company does not send email yet, so you get the reminder in ACUBE until it does.
            </p>
          )}
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-medium text-ac-fg">How often</legend>
            <div className="flex flex-wrap gap-4">
              {(["weekly", "monthly"] as const).map((f) => (
                <label key={f} className="flex items-center gap-2 text-[13px] text-ac-fg">
                  <input type="radio" name="frequency" className="size-4 accent-ac-primary" checked={frequency === f} onChange={() => setFrequency(f)} />
                  {f === "weekly" ? "Weekly" : "Monthly"}
                </label>
              ))}
            </div>
          </fieldset>
          {frequency === "weekly" ? (
            <SelectField
              label="Day of the week"
              value={String(weekday)}
              options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))}
              onChange={(e) => setWeekday(Number(e.target.value))}
            />
          ) : (
            <SelectField
              label="Day of the month"
              hint="Up to the 28th, so every month has it."
              value={String(monthDay)}
              options={Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) }))}
              onChange={(e) => setMonthDay(Number(e.target.value))}
            />
          )}
        </FormDialog>
      )}
    </>
  );
}
