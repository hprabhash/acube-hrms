"use client";
// Shifts & rules (IMP-147, ATT-004; BR-ATT-001 provisional defaults, decisions L196): the
// company's shifts, the attendance rules, the state limits with their sources, the branches'
// shifts and the women's night-work safeguards; and an employee's shift with its history and
// night-work consent. The API refuses what the defaults do not allow; the words here say why.
// IMP-157: the half-day threshold and the "Absent?" flag are editable, with their source and an org admin's lock (IMP-152).
import { useEffect, useState } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Check, Lock, Plus } from "lucide-react";
import { Busy, EmptyState, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { AttendancePolicySetting } from "./attendance-policy";
import { listBranches } from "@/features/organization/org-client";
import { RecordEditor, type FieldSpec, type Values } from "@/features/organization/record-editor";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { closedLine, dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { todayIn } from "@/features/notifications/notifications-logic";
import {
  assignShift,
  confirmSafeguards,
  createShift,
  getAttendanceSettings,
  getNightConsent,
  getOvertimeEligibility,
  hours,
  listShiftAssignments,
  listShifts,
  recordNightConsent,
  recordOvertimeEligibility,
  setBranchShift,
  shortDay,
  updateRules,
  updateShift,
} from "./attendance-client";
import { hm, thresholdMinutes } from "./flags-logic";
import { AttendanceDevices } from "./devices";
import { BranchGeofences } from "./geofences";
import { Rosters } from "./rosters";
import { SAFEGUARD_ITEMS, WEEK_OPTIONS, safeguardLabel, shiftBody, shiftSub, shiftTime, type SafeguardItem, type Shift } from "./shifts-logic";

const sectionClass = cn(cardClass, "grid content-start gap-3 p-5 min-w-0");
const rowClass = "flex items-center gap-3 border-t border-ac-border py-3 text-[13px] first:border-t-0 first:pt-0";
const smallButton = cn(buttonClass, "h-8 px-3 text-[12px]");

const SHIFT_INVALID: Record<string, Record<string, string>> = {
  endTime: {
    spread_over: "A shift may span at most 12 hours from start to end (provisional default, BR-ATT-001).",
    invalid: "The end must differ from the start.",
  },
  startTime: { daily_cap: "This shift is longer than the daily limit of a state where it is used (provisional default, BR-ATT-001)." },
  breakMinutes: { invalid: "The break must be shorter than the shift." },
  coreStart: { required: "A flexi shift needs its core hours." },
  coreEnd: { invalid: "The core hours must end after they start." },
  netHours: { required: "A flexi shift needs its hours a day.", invalid: "The hours a day cannot be more than the shift's span." },
  weekdays: { required: "Choose the days the shift works." },
};

/** A rule change an org admin's lock refuses (IMP-152). */
const RULE_CONFLICTS = { setting_locked: "The attendance rules are locked by an org admin. Ask an org admin to unlock them in Admin › Policy settings." };

/** The API names the flexi hours netMinutes; the form asks for hours. */
async function onForm<T>(r: Promise<Result<T>>): Promise<Result<T>> {
  const x = await r;
  if (x.kind !== "invalid" || !("netMinutes" in x.fields)) return x;
  const { netMinutes, ...rest } = x.fields;
  return { kind: "invalid", fields: { ...rest, netHours: netMinutes! } };
}

function Heading({ id, title, action }: { id: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 id={id} className="flex-1 text-[15px] font-semibold text-ac-fg">
        {title}
      </h2>
      {action}
    </div>
  );
}

/**
 * canSeeBranches (organization.structure.view): the branches are listed with their shift; without
 * it they are not read, and each shift still names the branches it is the default for.
 */
// Whole hours, else hours and minutes (Z-32g1).
const hoursOf = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} m`);

export function ShiftsAndRules({
  api,
  canManage,
  canSeeBranches = true,
  today: todayProp,
}: {
  api: ApiClient;
  canManage: boolean;
  canSeeBranches?: boolean;
  /** The company's today (YYYY-MM-DD); India's by default, as the server's. */
  today?: string;
}) {
  const today = todayProp ?? todayIn("Asia/Kolkata");
  const [dated, setDated] = useState("");
  const [shifts, reloadShifts] = useLoad(() => listShifts(api), [api]);
  const [settings, reloadSettings] = useLoad(() => getAttendanceSettings(api), [api]);
  const [editing, setEditing] = useState<{ mode: "add" } | { mode: "edit"; shift: Shift } | null>(null);
  const [policy] = useLoad(() => listPolicySettings(api), [api]);
  const [rule, setRule] = useState<"grace" | "half" | "absent" | "early" | "missed" | "window" | "review" | "overtime" | "otpay" | null>(null);
  if (shifts.kind === "loading" || settings.kind === "loading") return <LoadingRows label="Loading shifts and rules" />;
  if (shifts.kind !== "ok") return <ErrorState message={failMessage(shifts)} onRetry={reloadShifts} />;
  if (settings.kind !== "ok") return <ErrorState message={failMessage(settings)} onRetry={reloadSettings} />;
  const st = settings.data;
  const list = shifts.data.data;
  // An org admin's lock (IMP-152) keeps the rules read-only; the API refuses a change anyway.
  const area = policy.kind === "ok" ? policy.data.data.find((a) => a.area === "attendance") : undefined;
  const editRules = canManage && !area?.lock;
  // Z-52b (KL-121): a rule change may be dated ahead; the screen says when it applies.
  const datedRules = editRules && area?.schedulable ? { today, closedThrough: area.closedThrough } : undefined;
  const rulesFrom = (from: string) => (body: Schemas["AttendanceSettingsPut"]) => updateRules(api, st.version, body, from);
  const rulesSaved = (_: Schemas["AttendanceSettings"], from: string) => {
    setDated(from);
    reloadSettings();
  };
  const closed = area ? closedLine(area.closedThrough) : null;
  const edit = editing?.mode === "edit" ? editing.shift : null;
  const fields: FieldSpec[] = [
    { name: "name", label: "Name", required: true, maxLength: 60 },
    {
      name: "kind",
      label: "Kind",
      kind: "select",
      createOnly: true,
      options: [
        { value: "fixed", label: "Fixed hours" },
        { value: "flexi", label: "Flexi, with core hours" },
      ],
    },
    { name: "startTime", label: "Start", required: true, inputType: "time" },
    { name: "endTime", label: "End", required: true, inputType: "time", hint: "An end before the start is the next day." },
    { name: "breakMinutes", label: "Break (minutes)", inputType: "number" },
    { name: "weekdays", label: "Week", kind: "select", options: WEEK_OPTIONS },
    { name: "coreStart", label: "Core start", inputType: "time", hint: "Flexi shifts only." },
    { name: "coreEnd", label: "Core end", inputType: "time", hint: "Flexi shifts only." },
    { name: "netHours", label: "Hours a day", inputType: "number", hint: "Flexi shifts only, such as 8." },
    ...(edit
      ? [
          {
            name: "status",
            label: "Status",
            kind: "select" as const,
            options: [
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive: kept where used, not assigned anew" },
            ],
          },
        ]
      : []),
  ];
  const initial: Values = edit
    ? {
        name: edit.name,
        kind: edit.kind,
        startTime: edit.startTime,
        endTime: edit.endTime,
        breakMinutes: String(edit.breakMinutes),
        weekdays: [...edit.weekdays].sort().join(","),
        coreStart: edit.coreStart ?? "",
        coreEnd: edit.coreEnd ?? "",
        netHours: edit.kind === "flexi" ? String(edit.netMinutes / 60) : "",
        status: edit.active ? "active" : "inactive",
      }
    : { name: "", kind: "fixed", startTime: "", endTime: "", breakMinutes: "60", weekdays: "1,2,3,4,5", coreStart: "", coreEnd: "", netHours: "" };
  return (
    <div className="grid gap-5">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section aria-labelledby="shifts-h" className={sectionClass}>
          <Heading
            id="shifts-h"
            title="Shifts"
            action={
              canManage && (
                <button type="button" className={primaryClass} onClick={() => setEditing({ mode: "add" })}>
                  <Plus aria-hidden="true" className="size-4" />
                  Add shift
                </button>
              )
            }
          />
          {list.length === 0 ? (
            <EmptyState title="No shifts yet">Add the company&apos;s shifts, such as General 09:00 to 18:00.</EmptyState>
          ) : (
            <ul className="grid">
              {list.map((s) => (
                <li key={s.id} className={rowClass}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex items-center gap-2 font-semibold text-ac-fg">
                      {s.name}
                      {!s.active && <StatusPill status="inactive" />}
                    </span>
                    <span className="text-[12px] text-ac-muted">
                      {shiftSub(s)}
                      {s.branches.length > 0 && ` · Default for ${s.branches.map((b) => b.name).join(", ")}`}
                      {s.source && ` · ${s.source}`}
                    </span>
                  </span>
                  <span className="font-semibold text-ac-fg tabular-nums">{shiftTime(s)}</span>
                  {canManage && (
                    <button type="button" className={smallButton} aria-label={`Edit ${s.name}`} onClick={() => setEditing({ mode: "edit", shift: s })}>
                      Edit
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="rules-h" className={sectionClass}>
          <Heading id="rules-h" title="Attendance rules" />
          {area?.lock && (
            <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
              <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {lockLine(area.lock)}. An org admin unlocks it in Admin › Policy settings.
            </p>
          )}
          <ul className="grid">
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Late mark</span>
                <span className="text-[12px] text-ac-muted">After a {st.graceMinutes}-minute grace · recorded only, never leave or pay</span>
              </span>
              <span className="font-semibold text-ac-fg">{st.graceMinutes} min</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("grace")}>
                  Change grace
                </button>
              )}
            </li>
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Half day</span>
                <span className="text-[12px] text-ac-muted">
                  {st.halfDayMinutes > 0 ? `Under ${hm(st.halfDayMinutes)} worked · flagged for HR` : "Off · no half-day flags"}
                </span>
              </span>
              <span className="font-semibold text-ac-fg tabular-nums">{st.halfDayMinutes > 0 ? hm(st.halfDayMinutes) : "Off"}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("half")}>
                  Change half day
                </button>
              )}
            </li>
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Absent?</span>
                <span className="text-[12px] text-ac-muted">
                  {st.absentFlagEnabled ? "No check-in and no leave · flagged for HR to confirm as loss of pay" : "Off · days without a check-in are not flagged"}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{st.absentFlagEnabled ? "On" : "Off"}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("absent")}>
                  Change Absent?
                </button>
              )}
            </li>
            {/* Z-32a (D-22b (1), (2)): early leave is a mark only; a missed check-out is flagged after the days set. */}
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Early leave</span>
                <span className="text-[12px] text-ac-muted">
                  {st.earlyLeaveMinutes > 0
                    ? `Checked out over ${st.earlyLeaveMinutes} minutes before the shift ends · recorded only, never leave or pay`
                    : "Off · no early-leave marks"}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{st.earlyLeaveMinutes > 0 ? `${st.earlyLeaveMinutes} min` : "Off"}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("early")}>
                  Change early leave
                </button>
              )}
            </li>
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Missed check-out</span>
                <span className="text-[12px] text-ac-muted">
                  {`A check-in without a check-out asks for a correction · flagged for HR after ${st.missedCheckOutFlagDays} working ${st.missedCheckOutFlagDays === 1 ? "day" : "days"}`}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{`${st.missedCheckOutFlagDays} d`}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("missed")}>
                  Change missed check-out
                </button>
              )}
            </li>
            {/* KL-119 (D-22b (3); IMP-388): how far back an employee may ask for a correction. */}
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Correction window</span>
                <span className="text-[12px] text-ac-muted">
                  {`An employee may ask to correct a day up to ${st.correctionDays} ${st.correctionDays === 1 ? "day" : "days"} back · never in a month whose payroll is approved`}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{`${st.correctionDays} d`}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("window")}>
                  Change correction window
                </button>
              )}
            </li>
            {/* Z-32e (KL-126): flags are raised when read, so the worker reminds HR monthly to read and decide them. */}
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Flags review reminder</span>
                <span className="text-[12px] text-ac-muted">
                  {st.flagReviewDay > 0
                    ? `Attendance managers are reminded on day ${st.flagReviewDay} of each month to decide last month's flags`
                    : "Off · no monthly reminder to decide flags"}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{st.flagReviewDay > 0 ? `Day ${st.flagReviewDay}` : "Off"}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("review")}>
                  Change flags review reminder
                </button>
              )}
            </li>
            {/* Z-32g1 (D-22b (5)): overtime counted and reported; paid only for eligible people (later units). */}
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Overtime</span>
                <span className="text-[12px] text-ac-muted">
                  {`Counted beyond each day's state cap or beyond ${hoursOf(st.overtimeWeeklyMinutes)} in a week, whichever is more · paid only when HR marks someone eligible`}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{`${hoursOf(st.overtimeWeeklyMinutes)} / week`}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("overtime")}>
                  Change overtime
                </button>
              )}
            </li>
            {/* Z-32g3 (D-22b (5)): the overtime pay rate, provisional defaults (research 2026-12-15 2.2). */}
            <li className={rowClass}>
              <span className="grid flex-1 gap-0.5">
                <span className="font-semibold text-ac-fg">Overtime pay</span>
                <span className="text-[12px] text-ac-muted">
                  {`Approved overtime is paid at ${st.overtimeRatePercent}% of the hourly rate: the month's wages ÷ ${st.overtimeDayDivisor} days ÷ ${hoursOf(st.overtimeDailyMinutes)} · provisional defaults for the adviser`}
                </span>
              </span>
              <span className="font-semibold text-ac-fg">{`${st.overtimeRatePercent}%`}</span>
              {editRules && (
                <button type="button" className={smallButton} onClick={() => setRule("otpay")}>
                  Change overtime pay
                </button>
              )}
            </li>
            {(
              [
                ["Geofence", "Not used (BR-DATA-001)"],
                ["Work from home", "Requested and approved like leave · counts as present"],
              ] as const
            ).map(([k, sub]) => (
              <li key={k} className={rowClass}>
                <span className="grid flex-1 gap-0.5">
                  <span className="font-semibold text-ac-fg">{k}</span>
                  <span className="text-[12px] text-ac-muted">{sub}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-ac-muted">
            Flags are never automatic: nothing is deducted until HR confirms a flag as loss of pay. Source: {st.source}.
          </p>
          {closed && <p className="text-[12px] text-ac-muted">{closed}</p>}
          {dated && (
            <p role="status" className="text-[12px] text-ac-fg-2">
              {`Saved. The change applies from ${dayLabel(dated)}; today's rules stay until then. Admin › Policy settings lists it.`}
            </p>
          )}
        </section>
      </div>
      <StateLimits rules={st.rules} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {canSeeBranches ? (
          <BranchShifts api={api} shifts={list} canManage={canManage} onChanged={reloadShifts} />
        ) : (
          <p className={cn(sectionClass, "text-[13px] text-ac-muted")}>
            Each shift names the branches it is the default for. Branches are listed here for people who can see the organisation.
          </p>
        )}
        <Safeguards key={st.version} api={api} settings={st} canManage={canManage} onSaved={reloadSettings} />
        {/* UX-C-032 (D-82): the attendance policy the attendance pages link; locked with the area. */}
        <AttendancePolicySetting key={`policy-${st.policyDocument?.id ?? "none"}`} api={api} settings={st} canManage={editRules} onSaved={reloadSettings} />
      </div>
      {/* Z-33a (D-22): the optional geofence per branch, off by default. */}
      <BranchGeofences api={api} canManage={canManage} />
      {/* Z-33b (D-22): the biometric device base, off by default. */}
      <AttendanceDevices api={api} settings={st} canManage={canManage} onSettingsSaved={reloadSettings} />
      <RecordEditor<Shift>
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={edit ? `Edit ${edit.name}` : "Add shift"}
        submitLabel={edit ? "Save" : "Add shift"}
        fields={fields}
        initial={initial}
        editing={edit !== null}
        conflictField="name"
        check={(v) => ({
          coreStart: v.kind === "flexi" && (!v.coreStart || !v.coreEnd) ? "A flexi shift needs its core hours." : undefined,
          netHours: v.kind === "flexi" && !(Number(v.netHours) > 0) ? "A flexi shift needs its hours a day." : undefined,
        })}
        invalidMessages={SHIFT_INVALID}
        save={(v) => onForm(edit ? updateShift(api, edit.id, edit.version, shiftBody({ ...v, kind: edit.kind }, true)) : createShift(api, shiftBody(v, false) as Schemas["ShiftCreate"]))}
        onSaved={reloadShifts}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "grace"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the grace minutes"
        submitLabel="Save"
        fields={[{ name: "graceMinutes", label: "Grace minutes", required: true, inputType: "number", hint: "0 to 120. Provisional default 15 (BR-ATT-001)." }]}
        initial={{ graceMinutes: String(st.graceMinutes) }}
        editing
        conflictField="graceMinutes"
        check={(v) => ({ graceMinutes: /^\d+$/.test(v.graceMinutes ?? "") && Number(v.graceMinutes) <= 120 ? undefined : "Give 0 to 120 minutes." })}
        invalidMessages={{ graceMinutes: { out_of_range: "Give 0 to 120 minutes." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: Number(v.graceMinutes) })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "half"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the half-day threshold"
        submitLabel="Save"
        fields={[
          {
            name: "halfDayHours",
            label: "Half day below (hours)",
            required: true,
            hint: "A working day with less worked is flagged for HR. Up to 12, in quarter hours; 0 turns it off. Provisional default 4.5 (owner decision 2026-12-16).",
          },
        ]}
        initial={{ halfDayHours: String(st.halfDayMinutes / 60) }}
        editing
        conflictField="halfDayHours"
        check={(v) => ({ halfDayHours: thresholdMinutes(v.halfDayHours ?? "") === null ? "Give 0 to 12 hours, in quarter hours, such as 4.5." : undefined })}
        invalidMessages={{ halfDayMinutes: { out_of_range: "Give 0 to 12 hours, in quarter hours, such as 4.5." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, halfDayMinutes: thresholdMinutes(v.halfDayHours ?? "") ?? 0 })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "absent"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the Absent? flag"
        submitLabel="Save"
        fields={[
          {
            name: "absent",
            label: "Absent? flags",
            kind: "select",
            options: [
              { value: "on", label: "On: a past working day without a check-in or leave is flagged for HR" },
              { value: "off", label: "Off: such days are not flagged" },
            ],
          },
        ]}
        initial={{ absent: st.absentFlagEnabled ? "on" : "off" }}
        editing
        conflictField="absent"
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, absentFlagEnabled: v.absent === "on" })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "early"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the early-leave minutes"
        submitLabel="Save"
        fields={[
          {
            name: "earlyLeaveMinutes",
            label: "Early leave after (minutes before the end)",
            required: true,
            inputType: "number",
            hint: "A check-out more than this before the shift ends marks the day. 0 to 240; 0 turns it off. Default 15 (owner decision D-22b).",
          },
        ]}
        initial={{ earlyLeaveMinutes: String(st.earlyLeaveMinutes) }}
        editing
        conflictField="earlyLeaveMinutes"
        check={(v) => ({ earlyLeaveMinutes: /^\d+$/.test(v.earlyLeaveMinutes ?? "") && Number(v.earlyLeaveMinutes) <= 240 ? undefined : "Give 0 to 240 minutes." })}
        invalidMessages={{ earlyLeaveMinutes: { out_of_range: "Give 0 to 240 minutes." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, earlyLeaveMinutes: Number(v.earlyLeaveMinutes) })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "missed"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the missed check-out days"
        submitLabel="Save"
        fields={[
          {
            name: "missedCheckOutFlagDays",
            label: "Flag for HR after (working days)",
            required: true,
            inputType: "number",
            hint: "A day still without a check-out or a correction after this many working days is flagged for HR, decided like Absent?. 1 to 30. Default 3 (owner decision D-22b).",
          },
        ]}
        initial={{ missedCheckOutFlagDays: String(st.missedCheckOutFlagDays) }}
        editing
        conflictField="missedCheckOutFlagDays"
        check={(v) => ({
          missedCheckOutFlagDays:
            /^\d+$/.test(v.missedCheckOutFlagDays ?? "") && Number(v.missedCheckOutFlagDays) >= 1 && Number(v.missedCheckOutFlagDays) <= 30
              ? undefined
              : "Give 1 to 30 working days.",
        })}
        invalidMessages={{ missedCheckOutFlagDays: { out_of_range: "Give 1 to 30 working days." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, missedCheckOutFlagDays: Number(v.missedCheckOutFlagDays) })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "window"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the correction window"
        submitLabel="Save"
        fields={[
          {
            name: "correctionDays",
            label: "Corrections go back at most (days)",
            required: true,
            inputType: "number",
            hint: "An employee may ask to correct a day at most this many days back, and never in a month whose payroll is approved. 1 to 60. Default 60 (owner decision D-22b).",
          },
        ]}
        initial={{ correctionDays: String(st.correctionDays) }}
        editing
        conflictField="correctionDays"
        check={(v) => ({
          correctionDays: /^\d+$/.test(v.correctionDays ?? "") && Number(v.correctionDays) >= 1 && Number(v.correctionDays) <= 60 ? undefined : "Give 1 to 60 days.",
        })}
        invalidMessages={{ correctionDays: { out_of_range: "Give 1 to 60 days." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, correctionDays: Number(v.correctionDays) })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "otpay"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the overtime pay rate"
        submitLabel="Save"
        fields={[
          {
            name: "rate",
            label: "Rate (% of the hourly rate)",
            required: true,
            inputType: "number",
            hint: "100 to 400. Default 200, twice the rate (OSH Code s.27).",
          },
          {
            name: "divisor",
            label: "Days in the month's rate",
            required: true,
            inputType: "number",
            hint: "The daily rate is the month's wages divided by this. 20 to 31. Default 26 (OSH Central Rules r.69(3)).",
          },
          { name: "hours", label: "Normal daily hours", required: true, inputType: "number", hint: "The hourly rate is the daily rate divided by these. 6 to 12. Default 8." },
        ]}
        initial={{ rate: String(st.overtimeRatePercent), divisor: String(st.overtimeDayDivisor), hours: String(st.overtimeDailyMinutes / 60) }}
        editing
        conflictField="rate"
        check={(v) => {
          const whole = (x: string | undefined, lo: number, hi: number) => /^\d+$/.test(x ?? "") && Number(x) >= lo && Number(x) <= hi;
          return {
            rate: whole(v.rate, 100, 400) ? undefined : "Give 100 to 400 percent.",
            divisor: whole(v.divisor, 20, 31) ? undefined : "Give 20 to 31 days.",
            hours: /^\d+(\.5)?$/.test(v.hours ?? "") && Number(v.hours) >= 6 && Number(v.hours) <= 12 ? undefined : "Give 6 to 12 hours, in half hours.",
          };
        }}
        invalidMessages={{
          overtimeRatePercent: { out_of_range: "Give 100 to 400 percent." },
          overtimeDayDivisor: { out_of_range: "Give 20 to 31 days." },
          overtimeDailyMinutes: { out_of_range: "Give 6 to 12 hours, in half hours." },
        }}
        save={(v, from) =>
          rulesFrom(from)({
            graceMinutes: st.graceMinutes,
            overtimeRatePercent: Number(v.rate),
            overtimeDayDivisor: Number(v.divisor),
            overtimeDailyMinutes: Math.round(Number(v.hours) * 60),
          })
        }
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "overtime"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the weekly overtime limit"
        submitLabel="Save"
        fields={[
          {
            name: "hours",
            label: "Overtime after (hours a week)",
            required: true,
            inputType: "number",
            hint: "A week counts the hours beyond this, or beyond each day's state cap, whichever is more. 10 to 72 hours. Default 48 (owner decision D-22b; research 2026-12-15).",
          },
        ]}
        initial={{ hours: String(st.overtimeWeeklyMinutes / 60) }}
        editing
        conflictField="hours"
        check={(v) => ({
          hours: /^\d+$/.test(v.hours ?? "") && Number(v.hours) >= 10 && Number(v.hours) <= 72 ? undefined : "Give 10 to 72 hours.",
        })}
        invalidMessages={{ overtimeWeeklyMinutes: { out_of_range: "Give 10 to 72 hours." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, overtimeWeeklyMinutes: Number(v.hours) * 60 })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
      <RecordEditor<Schemas["AttendanceSettings"]>
        open={rule === "review"}
        onOpenChange={(o) => !o && setRule(null)}
        title="Change the flags review reminder"
        submitLabel="Save"
        fields={[
          {
            name: "flagReviewDay",
            label: "Remind on day of the month (0 turns it off)",
            required: true,
            inputType: "number",
            hint: "On this day every attendance manager is reminded once, in the app and by email, to decide last month's flags. Payroll counts only the flags decided when it runs. 1 to 28. Default 1.",
          },
        ]}
        initial={{ flagReviewDay: String(st.flagReviewDay) }}
        editing
        conflictField="flagReviewDay"
        check={(v) => ({
          flagReviewDay:
            /^\d+$/.test(v.flagReviewDay ?? "") && Number(v.flagReviewDay) <= 28 ? undefined : "Give a day from 1 to 28, or 0 to turn the reminder off.",
        })}
        invalidMessages={{ flagReviewDay: { out_of_range: "Give a day from 1 to 28, or 0 to turn the reminder off." } }}
        save={(v, from) => rulesFrom(from)({ graceMinutes: st.graceMinutes, flagReviewDay: Number(v.flagReviewDay) })}
        conflictMessages={RULE_CONFLICTS}
        dated={datedRules}
        onSaved={rulesSaved}
      />
    </div>
  );
}

function StateLimits({ rules }: { rules: readonly Schemas["StateRule"][] }) {
  return (
    <section aria-labelledby="limits-h" className={sectionClass}>
      <Heading id="limits-h" title="State limits" />
      <p className="text-[13px] text-ac-muted">
        The most a shift may be worked in a day, and the hours in which women&apos;s night work needs consent and safeguards, by the branch&apos;s state. Shifts may
        span at most 12 hours. These are provisional defaults; the owner changes them in a new version.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <caption className="sr-only">State limits (provisional defaults, BR-ATT-001)</caption>
          <thead className="text-[12px] text-ac-muted">
            <tr>
              <th scope="col" className="py-2 pr-4 font-medium">State</th>
              <th scope="col" className="py-2 pr-4 font-medium">Daily limit</th>
              <th scope="col" className="py-2 pr-4 font-medium">Night hours</th>
              <th scope="col" className="py-2 font-medium">Source</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.stateCode} className="border-t border-ac-border">
                <th scope="row" className="py-2 pr-4 font-semibold text-ac-fg">{r.name}</th>
                <td className="py-2 pr-4 tabular-nums">{hours(r.dailyCapMinutes)}</td>
                <td className="py-2 pr-4 tabular-nums">
                  {r.nightStart}–{r.nightEnd}
                </td>
                <td className="py-2 text-[12px] text-ac-muted">{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BranchShifts({ api, shifts, canManage, onChanged }: { api: ApiClient; shifts: readonly Shift[]; canManage: boolean; onChanged: () => void }) {
  const [branches, reload] = useLoad(() => listBranches(api), [api]);
  // A refusal shows on the branch row just changed, not above the list (UX-F-047).
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const active = shifts.filter((s) => s.active);
  return (
    <section aria-labelledby="branch-shifts-h" className={sectionClass}>
      <Heading id="branch-shifts-h" title="Branch shifts" />
      {branches.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading branches" />
      ) : branches.kind !== "ok" ? (
        <ErrorState message={failMessage(branches)} onRetry={reload} />
      ) : (
        <>
      <p className="text-[13px] text-ac-muted">The shift of a branch&apos;s people who have none of their own. Without one, nobody there is marked late.</p>
      <ul className="grid">
        {branches.data
          .filter((b) => b.status === "active")
          .map((b) => (
            <li key={b.id} className={cn(rowClass, "flex-wrap")}>
              <span className="grid min-w-0 flex-1 basis-48 gap-0.5">
                <span className="font-semibold text-ac-fg">{b.name}</span>
                <span className="text-[12px] text-ac-muted">{b.state ? `${b.state}${b.stateCode ? "" : " · state limits not set: company values"}` : "State not set: company values"}</span>
              </span>
              <label className="sr-only" htmlFor={`bs-${b.id}`}>
                Shift for {b.name}
              </label>
              <select
                id={`bs-${b.id}`}
                className="h-8 w-full min-w-0 truncate rounded-md border border-ac-border-strong bg-ac-card px-2 text-[13px] text-ac-fg disabled:opacity-70 sm:w-56"
                disabled={!canManage}
                value={b.defaultShiftId ?? ""}
                onChange={async (e) => {
                  setProblem(null);
                  const r = await setBranchShift(api, b.id, e.target.value || null);
                  if (r.kind === "ok") {
                    reload();
                    onChanged();
                  } else
                    setProblem({
                      id: b.id,
                      text:
                        r.kind === "invalid" && r.fields.shiftId === "daily_cap"
                          ? `That shift is longer than the daily limit for ${b.state ?? "this branch"} (provisional default, BR-ATT-001).`
                          : failMessage(r),
                    });
                }}
              >
                <option value="">No shift</option>
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({shiftTime(s)})
                  </option>
                ))}
              </select>
              {problem?.id === b.id && (
                <p role="alert" className="basis-full text-[13px] text-ac-error">
                  {problem.text}
                </p>
              )}
            </li>
          ))}
      </ul>
        </>
      )}
    </section>
  );
}

function Safeguards({ api, settings, canManage, onSaved }: { api: ApiClient; settings: Schemas["AttendanceSettings"]; canManage: boolean; onSaved: () => void }) {
  const g = settings.safeguards;
  const [checked, setChecked] = useState<Set<SafeguardItem>>(() => new Set(g.items));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <section aria-labelledby="guards-h" className={sectionClass}>
      <Heading id="guards-h" title="Night-work safeguards" />
      <p className="text-[13px] text-ac-muted">{g.rule}</p>
      <p className="text-[13px] font-semibold text-ac-fg">
        {g.complete ? "Complete" : "Not complete"}
        {g.confirmedBy && g.confirmedAt ? (
          <span className="block font-normal text-ac-muted">
            Confirmed by {g.confirmedBy} on {shortDay(g.confirmedAt.slice(0, 10))}
          </span>
        ) : (
          <span className="block font-normal text-ac-muted">Not confirmed yet</span>
        )}
      </p>
      <fieldset className="grid gap-2">
        <legend className="sr-only">Safeguards in place</legend>
        {SAFEGUARD_ITEMS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="size-4 accent-[var(--ac-primary)]"
              disabled={!canManage}
              checked={checked.has(k)}
              onChange={(e) => {
                const next = new Set(checked);
                if (e.target.checked) next.add(k);
                else next.delete(k);
                setChecked(next);
              }}
            />
            {safeguardLabel(k)}
          </label>
        ))}
      </fieldset>
      {problem && (
        <p role="alert" className="text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      {canManage && (
        <button
          type="button"
          className={cn(primaryClass, "justify-self-start")}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(null);
            const r = await confirmSafeguards(api, SAFEGUARD_ITEMS.filter((k) => checked.has(k)));
            setBusy(false);
            if (r.kind === "ok") onSaved();
            else setProblem(failMessage(r));
          }}
        >
          <Busy busy={busy} label="Confirming…" icon={Check}>
            Confirm safeguards
          </Busy>
        </button>
      )}
    </section>
  );
}

// ---- An employee's shift ----

const FROM_WORDS: Record<Schemas["ShiftAssignments"]["currentFrom"], string> = {
  assignment: "Assigned to this person",
  branch: "The branch's shift",
  none: "No shift: no late marks",
};

export function EmployeeShift({ api, employeeId, today, canManage }: { api: ApiClient; employeeId: string; today: string; canManage: boolean }) {
  const [assignments, reload] = useLoad(() => listShiftAssignments(api, employeeId), [api, employeeId]);
  const [consent, reloadConsent] = useLoad(() => getNightConsent(api, employeeId), [api, employeeId]);
  const [shifts, setShifts] = useState<readonly Shift[]>([]);
  const [changing, setChanging] = useState(false);
  const [consenting, setConsenting] = useState(false);
  // Z-32g2 (D-22b (5)): overtime is paid only for people HR marks eligible, with written consent.
  const [eligibility, reloadEligibility] = useLoad(() => getOvertimeEligibility(api, employeeId), [api, employeeId]);
  const [marking, setMarking] = useState(false);
  useEffect(() => {
    if (!canManage) return;
    void listShifts(api).then((r) => r.kind === "ok" && setShifts(r.data.data));
  }, [api, canManage]);
  // A reporting manager without attendance rights reads the month only.
  if (assignments.kind === "forbidden" || assignments.kind === "not_found") return null;
  if (assignments.kind === "loading") return <LoadingRows rows={2} label="Loading the shift" />;
  if (assignments.kind !== "ok") return <ErrorState message={failMessage(assignments)} onRetry={reload} />;
  const a = assignments.data;
  const c = consent.kind === "ok" ? consent.data : null;
  const open = c?.history.find((h) => h.revokedOn === null) ?? null;
  const last = c?.history[0] ?? null;
  const el = eligibility.kind === "ok" ? eligibility.data : null;
  const elOpen = el?.history.find((h) => h.endedOn === null) ?? null;
  const elLast = el?.history[0] ?? null;
  return (
    <section aria-labelledby="emp-shift-h" className={sectionClass}>
      <Heading
        id="emp-shift-h"
        title="Shift"
        action={
          canManage && (
            <button type="button" className={smallButton} onClick={() => setChanging(true)}>
              Change shift
            </button>
          )
        }
      />
      <p className="text-[13px] text-ac-fg">
        <span className="font-semibold">{a.current ? `${a.current.name} · ${a.current.startTime}–${a.current.endTime}` : "No shift"}</span>
        <span className="block text-ac-muted">{FROM_WORDS[a.currentFrom]}</span>
      </p>
      {a.data.length > 0 && (
        <table className="w-full text-left text-[13px]">
          <caption className="sr-only">Shift history</caption>
          <thead className="text-[12px] text-ac-muted">
            <tr>
              <th scope="col" className="py-1.5 pr-4 font-medium">Shift</th>
              <th scope="col" className="py-1.5 pr-4 font-medium">From</th>
              <th scope="col" className="py-1.5 font-medium">Until</th>
            </tr>
          </thead>
          <tbody>
            {a.data.map((x) => (
              <tr key={x.id} className="border-t border-ac-border">
                <td className="py-1.5 pr-4 text-ac-fg">{x.shift.name}</td>
                <td className="py-1.5 pr-4 tabular-nums">{shortDay(x.effectiveFrom)}</td>
                <td className="py-1.5 tabular-nums">{x.effectiveTo ? shortDay(x.effectiveTo) : "Open-ended"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-ac-border pt-3 text-[13px]">
        <span className="flex-1 text-ac-fg">
          {open
            ? `Night-work consent: in force since ${shortDay(open.givenOn)}`
            : last?.revokedOn
              ? `Night-work consent: revoked on ${shortDay(last.revokedOn)}`
              : "Night-work consent: not recorded"}
        </span>
        {canManage && c && (
          <button type="button" className={smallButton} onClick={() => setConsenting(true)}>
            {open ? "Revoke consent" : "Record consent"}
          </button>
        )}
      </div>
      {el && (
        <div className="flex flex-wrap items-center gap-2 border-t border-ac-border pt-3 text-[13px]">
          <span className="flex-1 text-ac-fg">
            {elOpen
              ? `Overtime pay: eligible since ${shortDay(elOpen.eligibleFrom)}, consent given ${shortDay(elOpen.consentOn)}`
              : elLast?.endedOn
                ? `Overtime pay: ended on ${shortDay(elLast.endedOn)}`
                : "Overtime pay: not eligible"}
          </span>
          {canManage && (
            <button type="button" className={smallButton} onClick={() => setMarking(true)}>
              {elOpen ? "End overtime eligibility" : "Mark overtime-eligible"}
            </button>
          )}
        </div>
      )}
      {/* Z-32h (D-22b (6)): weekly rotating rosters, before the assignment. */}
      <Rosters api={api} employeeId={employeeId} today={today} canManage={canManage} shifts={shifts} />
      <RecordEditor<Schemas["OvertimeEligibility"]>
        open={marking}
        onOpenChange={setMarking}
        title={elOpen ? "End overtime eligibility" : "Mark overtime-eligible"}
        submitLabel={elOpen ? "End eligibility" : "Mark eligible"}
        fields={
          elOpen
            ? [
                { name: "date", label: "Last eligible day", required: true, inputType: "date", hint: "Weeks starting after this day are not paid." },
                { name: "reason", label: "Reason", required: true, maxLength: 500, hint: "For example, consent withdrawn." },
              ]
            : [
                {
                  name: "date",
                  label: "Eligible from",
                  required: true,
                  inputType: "date",
                  hint: "Overtime is paid only with the employee's written consent and the manager's approval, for weeks starting on or after this day (owner decision D-22b).",
                },
                { name: "consentOn", label: "Written consent given on", required: true, inputType: "date", hint: "On or before the first eligible day." },
              ]
        }
        initial={{ date: today, consentOn: today, reason: "" }}
        editing={false}
        conflictField="date"
        check={(v) => ({
          consentOn: !elOpen && v.consentOn && v.date && v.consentOn > v.date ? "The consent must be given on or before the first eligible day." : undefined,
          reason: elOpen && (v.reason ?? "").trim().length < 3 ? "Give a reason of at least 3 characters." : undefined,
        })}
        conflictMessages={{
          already_eligible: "The employee is already marked overtime-eligible.",
          not_eligible: "The employee is not marked overtime-eligible.",
        }}
        invalidMessages={{
          consentOn: { after_start: "The consent must be given on or before the first eligible day." },
          date: { invalid: "The eligibility cannot end before it started." },
        }}
        save={(v) =>
          recordOvertimeEligibility(
            api,
            employeeId,
            elOpen
              ? { action: "end", date: v.date ?? today, reason: (v.reason ?? "").trim() }
              : { action: "mark", date: v.date ?? today, consentOn: v.consentOn ?? today },
          )
        }
        onSaved={reloadEligibility}
      />
      <RecordEditor<Schemas["ShiftAssignment"]>
        open={changing}
        onOpenChange={setChanging}
        title="Change shift"
        submitLabel="Change shift"
        fields={[
          { name: "shiftId", label: "Shift", kind: "select", required: true, options: [{ value: "", label: "Choose a shift" }, ...shifts.filter((s) => s.active).map((s) => ({ value: s.id, label: `${s.name} (${shiftTime(s)})` }))] },
          { name: "effectiveFrom", label: "From", required: true, inputType: "date", hint: "The current shift ends the day before." },
        ]}
        initial={{ shiftId: "", effectiveFrom: today }}
        editing={false}
        conflictField="shiftId"
        conflictMessages={{
          night_safeguards_missing:
            "This shift falls in the state's night hours: confirm the night safeguards (Attendance › Shifts & rules) and record the employee's written consent first.",
        }}
        invalidMessages={{
          effectiveFrom: { overlap: "The current shift starts on or after this date. Choose a later date." },
          shiftId: {
            daily_cap: "This shift is longer than the daily limit of the employee's state (provisional default, BR-ATT-001).",
            inactive: "This shift is inactive. Choose an active shift.",
            not_found: "The shift no longer exists. Choose another.",
          },
        }}
        save={(v) => assignShift(api, employeeId, { shiftId: v.shiftId ?? "", effectiveFrom: v.effectiveFrom ?? today })}
        onSaved={reload}
      />
      <RecordEditor<Schemas["NightConsent"]>
        open={consenting}
        onOpenChange={setConsenting}
        title={open ? "Revoke night-work consent" : "Record night-work consent"}
        submitLabel={open ? "Revoke consent" : "Record consent"}
        fields={[
          {
            name: "date",
            label: open ? "Revoked on" : "Given on",
            required: true,
            inputType: "date",
            hint: open ? "Night shifts in progress end on this date." : "The date of the employee's written consent.",
          },
        ]}
        initial={{ date: today }}
        editing={false}
        conflictField="date"
        conflictMessages={{
          already_given: "Written consent is already recorded.",
          not_given: "No written consent is in force.",
          night_assignment_scheduled: "A night shift starts on or after this date. Change that shift first.",
        }}
        save={(v) => recordNightConsent(api, employeeId, { action: open ? "revoke" : "give", date: v.date ?? today })}
        onSaved={() => {
          reloadConsent();
          reload();
        }}
      />
    </section>
  );
}
