"use client";
// Projects › Settings (Z-52c; KL-121; IMP-371): the project manager dashboard's working week, leave
// day, utilisation bands and approval wait (IMP-131), and the resource planner's target,
// over-allocation and bench thresholds (IMP-140). Both are one company record, the projects policy
// area: versioned, audited and lockable by an org admin in Admin › Policy settings. The lock is shown
// before a save and the form is read-only while it holds. Read by projects.master.view holders;
// changed by all-branch holders of projects.master.manage. The API checks again.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import { Busy, ErrorState, LoadingRows, TextField, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  getPlannerSettings,
  getProjectSettings,
  savePlannerSettings,
  saveProjectSettings,
} from "./projects-client";

type Draft<K extends string> = Record<K, string>;
type Check = (v: string) => boolean;

const whole = (min: number, max: number): Check => (v) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;
const halves = (min: number, max: number): Check => (v) => {
  const n = Number(v.trim());
  return v.trim() !== "" && Number.isFinite(n) && n >= min && n <= max && Number.isInteger(n * 2);
};

const DASHBOARD = [
  { key: "weeklyHours", label: "Working week (hours)", hint: "1 to 100, in half hours. Capacity for utilisation.", check: halves(1, 100), error: "Enter 1 to 100 hours, in half hours." },
  { key: "leaveDayHours", label: "Leave day (hours)", hint: "0.5 to 24. An approved leave day takes this from the week.", check: halves(0.5, 24), error: "Enter 0.5 to 24 hours, in half hours." },
  { key: "underUtilisationPercent", label: "Flag utilisation below (%)", hint: "1 to 99.", check: whole(1, 99), error: "Enter a whole number from 1 to 99." },
  { key: "overUtilisationPercent", label: "Flag utilisation above (%)", hint: "101 to 300.", check: whole(101, 300), error: "Enter a whole number from 101 to 300." },
  { key: "approvalWaitDays", label: "Flag approvals waiting more than (days)", hint: "1 to 30.", check: whole(1, 30), error: "Enter a whole number of days from 1 to 30." },
] as const;
const PLANNER = [
  { key: "targetPercent", label: "Planned utilisation target (%)", hint: "1 to 100.", check: whole(1, 100), error: "Enter a whole number from 1 to 100." },
  { key: "overAllocatedAbovePercent", label: "Over-allocated above (%)", hint: "100 to 300. A person's total allocation above this.", check: whole(100, 300), error: "Enter a whole number from 100 to 300." },
  { key: "benchBelowPercent", label: "On the bench below (%)", hint: "1 to 99. A person's total allocation below this.", check: whole(1, 99), error: "Enter a whole number from 1 to 99." },
] as const;

type Field = (typeof DASHBOARD)[number] | (typeof PLANNER)[number];
type DashKey = (typeof DASHBOARD)[number]["key"];
type PlanKey = (typeof PLANNER)[number]["key"];

function errorsOf<K extends string>(fields: readonly Field[], d: Draft<K>): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const f of fields) if (!f.check(d[f.key as K] ?? "")) out[f.key as K] = f.error;
  return out;
}
/** The dashboard card's field errors, as the API's ranges (422 on each field). */
export const projectSettingsErrors = (d: Draft<DashKey>) => errorsOf(DASHBOARD, d);
/** The planner card's field errors, as the API's ranges. */
export const plannerErrors = (d: Draft<PlanKey>) => errorsOf(PLANNER, d);

export function ProjectSettingsView({ api, canManage, canViewPlanner }: { api: ApiClient; canManage: boolean; canViewPlanner: boolean }) {
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  // One record: a save on either card bumps the version both use, so each save reloads both.
  const [tick, setTick] = useState(0);
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "projects") : undefined;
  const lock = setting?.lock ?? null;
  const editable = canManage && !lock;
  return (
    <div className="grid gap-6">
      {lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      <SettingsCard
        id="dash"
        title="Project manager dashboard"
        intro="The working week and leave day give each person's capacity; the bands and the wait decide what the dashboard flags."
        fields={DASHBOARD}
        what="dashboard settings"
        load={() => getProjectSettings(api)}
        save={(body, version) => saveProjectSettings(api, body as never, version)}
        editable={editable}
        tick={tick}
        onSaved={() => setTick((t) => t + 1)}
      />
      {canViewPlanner && (
        <SettingsCard
          id="plan"
          title="Resource planner"
          intro="The target is the planned utilisation to aim for; people above the over-allocation line or below the bench line are flagged."
          fields={PLANNER}
          what="planner settings"
          load={() => getPlannerSettings(api)}
          save={(body, version) => savePlannerSettings(api, body as never, version)}
          editable={editable}
          tick={tick}
          onSaved={() => setTick((t) => t + 1)}
        />
      )}
    </div>
  );
}

type Loaded = { source: string; isDefault: boolean; version: string } & Record<string, unknown>;

function SettingsCard({
  id,
  title,
  intro,
  fields,
  what,
  load,
  save,
  editable,
  tick,
  onSaved,
}: {
  id: string;
  title: string;
  intro: string;
  fields: readonly Field[];
  what: string;
  load: () => Promise<Result<Loaded>>;
  save: (body: Record<string, number>, version: string) => Promise<Result<Loaded>>;
  editable: boolean;
  tick: number;
  onSaved: () => void;
}) {
  const [state, reload] = useLoad(load, [tick]);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const label = what.charAt(0).toUpperCase() + what.slice(1);
  const body = (() => {
    if (state.kind === "loading") return <LoadingRows rows={3} label={`Loading the ${what}`} />;
    if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
    const s = state.data;
    const etag = state.etag ?? s.version;
    const d = draft ?? Object.fromEntries(fields.map((f) => [f.key, String(s[f.key] ?? "")]));
    const off = !editable || busy;
    async function submit() {
      setMessage(null);
      setProblem(null);
      const e = errorsOf(fields, d) as Record<string, string>;
      setErrors(e);
      if (Object.keys(e).length > 0) return;
      setBusy(true);
      const r = await save(Object.fromEntries(fields.map((f) => [f.key, Number(d[f.key]!.trim())])), etag);
      setBusy(false);
      if (r.kind === "signed_out") return goToSignIn();
      if (r.kind === "ok") {
        setDraft(null);
        setMessage(`${label} saved.`);
        return onSaved();
      }
      if (r.kind === "invalid") setErrors(Object.fromEntries(Object.keys(r.fields).map((k) => [k.replace(/^\//, ""), "Check this value."])));
      setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked these settings." : failMessage(r));
      if (r.kind === "stale" || r.kind === "conflict") {
        setDraft(null);
        reload();
      }
    }
    return (
      <>
        <p className="text-[12px] text-ac-muted">
          {s.isDefault ? "Provisional default" : "Company setting"}. Source: {s.source}.
        </p>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (editable && !busy) void submit();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <TextField
                key={f.key}
                label={f.label}
                hint={f.hint}
                inputMode="decimal"
                value={d[f.key] ?? ""}
                disabled={off}
                error={errors[f.key]}
                onChange={(e) => setDraft({ ...d, [f.key]: e.target.value })}
              />
            ))}
          </div>
          {editable && (
            <div className="flex justify-end">
              <button type="submit" className={primaryClass} disabled={busy}>
                <Busy busy={busy} label="Saving…">
                  {`Save ${what}`}
                </Busy>
              </button>
            </div>
          )}
        </form>
      </>
    );
  })();
  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id={`${id}-h`} className="text-[15px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="text-[12px] text-ac-muted">{intro}</p>
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      {body}
    </section>
  );
}
