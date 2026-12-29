"use client";
// Approval reminders, escalation and delegation screens (IMP-159; owner decision 2026-12-16 item 14,
// BR-APR-001). Admin › Approvals: the working days before a reminder and before escalation to HR,
// and whether approvers may delegate, an org admin's or HR's company setting (versioned, audited,
// lockable by an org admin in Admin › Policy settings). The approvals page: the approver's own
// delegations, given and received. Reminders and escalations are in-app notifications only.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Lock, Save } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { runToast, toasts } from "@/components/app/toast";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  cancelDelegation,
  createDelegation,
  getApprovalSettings,
  listDelegates,
  listDelegations,
  saveApprovalSettings,
  type ApprovalDelegation,
} from "./approvals-client";
import {
  daysWords,
  delegationError,
  delegationProblem,
  delegationStatusLabel,
  settingsError,
  type DelegationDraft,
} from "./approvals-logic";
import { plainSource } from "@/lib/plain-source";

// Outcomes are toasts (D-68); a refusal that blocks the settings form stays inline beside it.
function Problem({ problem }: { problem: string | null }) {
  return problem ? (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
      {problem}
    </p>
  ) : null;
}

type Draft = { reminderWorkingDays: string; escalationWorkingDays: string; delegationEnabled: boolean; hrStepWorkFromHome: boolean; hrStepCorrections: boolean };

export function ApprovalSettingsForm({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getApprovalSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading the approval settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "approvals") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const d: Draft = draft ?? {
    reminderWorkingDays: String(s.reminderWorkingDays),
    escalationWorkingDays: String(s.escalationWorkingDays),
    delegationEnabled: s.delegationEnabled,
    hrStepWorkFromHome: s.hrStepWorkFromHome ?? false,
    hrStepCorrections: s.hrStepCorrections ?? false,
  };

  async function save() {
    setProblem(null);
    const e = settingsError(d);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await saveApprovalSettings(
      api,
      {
        reminderWorkingDays: Number(d.reminderWorkingDays),
        escalationWorkingDays: Number(d.escalationWorkingDays),
        delegationEnabled: d.delegationEnabled,
        hrStepWorkFromHome: d.hrStepWorkFromHome,
        hrStepCorrections: d.hrStepCorrections,
      },
      state.kind === "ok" ? (state.etag ?? s.version) : s.version,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      toasts.success({ title: "Settings saved", description: "Approval settings saved. The next hourly run of reminders uses them." });
      return reload();
    }
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const f of Object.keys(r.fields)) fe[f] = "Check this value.";
      setErrors(fe);
    }
    setProblem(failMessage(r));
    if (r.kind === "stale") {
      setDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="as-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="as-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Reminders, escalation and delegation
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
        <p className="text-[12px] text-ac-muted">
          Reminder: {daysWords(s.reminderWorkingDays)}. Escalation to HR: {daysWords(s.escalationWorkingDays)}. Working days follow the
          company&apos;s weekly offs and company-wide holidays. Reminders and escalations arrive as in-app notifications.
        </p>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      <Problem problem={problem} />
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Remind the approver after (working days)"
            inputMode="numeric"
            value={d.reminderWorkingDays}
            disabled={!editable || busy}
            hint="0 turns reminders off."
            error={errors.reminderWorkingDays}
            onChange={(e) => setDraft({ ...d, reminderWorkingDays: e.target.value })}
          />
          <TextField
            label="Escalate to HR after (working days)"
            inputMode="numeric"
            value={d.escalationWorkingDays}
            disabled={!editable || busy}
            hint="0 turns escalation off. Bank and PAN changes go only to bank details holders."
            error={errors.escalationWorkingDays}
            onChange={(e) => setDraft({ ...d, escalationWorkingDays: e.target.value })}
          />
        </div>
        <label className="flex items-start gap-2 text-[13px] text-ac-fg">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-ac-primary"
            checked={d.delegationEnabled}
            disabled={!editable || busy}
            onChange={(e) => setDraft({ ...d, delegationEnabled: e.target.checked })}
          />
          <span>
            Let approvers delegate their approvals for a date range
            <span className="block text-[12px] text-ac-muted">Bank and PAN changes are never delegated.</span>
          </span>
        </label>
        {/* Z-31a (D-21): HR's second step; leave types set theirs in Leave › Policy. */}
        <fieldset className="grid gap-2">
          <legend className="text-[13px] font-medium text-ac-fg">HR&apos;s second step</legend>
          <p className="text-[12px] text-ac-muted">
            After the approver, an HR holder for all branches decides too. One person never decides both steps. Leave types set theirs in Leave
            › Policy.
          </p>
          {(
            [
              ["hrStepWorkFromHome", "HR decides work from home as a second step"],
              ["hrStepCorrections", "HR decides attendance corrections as a second step"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-start gap-2 text-[13px] text-ac-fg">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-ac-primary"
                checked={d[k]}
                disabled={!editable || busy}
                onChange={(e) => setDraft({ ...d, [k]: e.target.checked })}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…" icon={Save}>
                Save
              </Busy>
            </button>
            {draft && (
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setDraft(null)}>
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

type Loaded = { list: readonly ApprovalDelegation[]; enabled: boolean; delegates: readonly { id: string; displayName: string }[] };

async function loadDelegations(api: ApiClient): Promise<Result<Loaded>> {
  const [l, d] = await Promise.all([listDelegations(api), listDelegates(api)]);
  if (l.kind !== "ok") return l;
  return { kind: "ok", data: { list: l.data.data, enabled: l.data.delegationEnabled, delegates: d.kind === "ok" ? d.data.data : [] } };
}

const EMPTY: DelegationDraft = { toUserId: "", startDate: "", endDate: "", reason: "" };

/** The approver's delegations on the approvals page: given (cancel before the start) and received. */
export function MyDelegations({ api, meId, today }: { api: ApiClient; meId: string; today: string }) {
  const [state, reload] = useLoad(() => loadDelegations(api), [api]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DelegationDraft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dialogProblem, setDialogProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading your delegations" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const { list, enabled, delegates } = state.data;

  async function create() {
    setDialogProblem(null);
    const e = delegationError(draft, today);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy("create");
    const r = await createDelegation(api, { toUserId: draft.toUserId, startDate: draft.startDate, endDate: draft.endDate, reason: draft.reason.trim() });
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setOpen(false);
      setDraft(EMPTY);
      // Undo cancels the delegation just made (the same call as its Cancel button).
      const made = r.data;
      toasts.success({
        title: "Approvals delegated",
        description: `${made.to.displayName} decides your approvals from ${dayLabel(made.startDate)} to ${dayLabel(made.endDate)}.`,
        actions: [{ label: "Undo", onClick: () => void undoCreate(made) }],
      });
      return reload();
    }
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const f of Object.keys(r.fields)) fe[f] = "Check this value.";
      setErrors(fe);
    }
    setDialogProblem(delegationProblem(r) ?? failMessage(r));
  }

  async function undoCreate(d: ApprovalDelegation) {
    await runToast(() => cancelDelegation(api, d.id), {
      loading: { title: "Undoing the delegation…" },
      done: (r) => {
        if (r.kind === "signed_out") {
          goToSignIn();
          return null;
        }
        return r.kind === "ok"
          ? { phase: "success", title: "Delegation undone", description: `${d.to.displayName} no longer decides for you.` }
          : { phase: "error", title: "Couldn't undo the delegation", description: delegationProblem(r) ?? failMessage(r) };
      },
    });
    reload();
  }

  async function cancel(d: ApprovalDelegation) {
    setBusy(d.id);
    const r = await cancelDelegation(api, d.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    // Z-31c (KL-133): a running delegation is ended early; one not yet started is cancelled.
    if (r.kind === "ok")
      toasts.success(
        d.status === "active"
          ? { title: "Delegation ended", description: `Delegation ended. ${d.to.displayName} no longer decides for you.` }
          : { title: "Delegation cancelled", description: "Delegation cancelled." },
      );
    else toasts.error({ title: d.status === "active" ? "Couldn't end the delegation" : "Couldn't cancel the delegation", description: delegationProblem(r) ?? failMessage(r) });
    reload();
  }

  const shown = list.filter((d) => d.status !== "cancelled" && d.status !== "ended");
  return (
    <section aria-labelledby="dl-h" className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="dl-h" className="text-[15px] font-semibold text-ac-fg">
            Delegation
          </h2>
          <p className="text-[12px] text-ac-muted">
            While you are away, someone else who decides approvals can decide yours. You can still decide them too. Bank and PAN changes stay with
            you.
          </p>
        </div>
        {enabled && (
          <button
            type="button"
            className={buttonClass}
            onClick={() => {
              setDraft(EMPTY);
              setErrors({});
              setDialogProblem(null);
              setOpen(true);
            }}
          >
            Delegate approvals
          </button>
        )}
      </div>
      {!enabled && <p className="text-[13px] text-ac-muted">Your company has turned delegation off.</p>}
      {shown.length === 0 ? (
        enabled && <EmptyState title="No delegations">Delegate your approvals before you go on leave.</EmptyState>
      ) : (
        <ul aria-label="Your delegations" className="grid gap-2">
          {shown.map((d) => {
            const given = d.from.id === meId;
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ac-border px-3 py-2">
                <div className="grid min-w-0 gap-0.5">
                  <p className="text-[13px] font-medium break-words text-ac-fg">
                    {given ? `${d.to.displayName} decides for you` : `You decide for ${d.from.displayName}`}
                  </p>
                  <p className="text-[12px] break-words text-ac-muted">
                    {dayLabel(d.startDate)} to {dayLabel(d.endDate)} · {d.reason}
                  </p>
                  {given && d.delegateCanDecide === false && (
                    <p className="text-[12px] font-medium break-words text-ac-warning">
                      {d.to.displayName} no longer decides approvals, so this delegation has no effect.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={d.status === "active" ? "active" : "pending"} label={delegationStatusLabel(d.status)} />
                  {given && d.status === "scheduled" && (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy === d.id}
                      aria-label={`Cancel the delegation to ${d.to.displayName} from ${dayLabel(d.startDate)}`}
                      onClick={() => void cancel(d)}
                    >
                      <Busy busy={busy === d.id} label="Cancelling…">
                        Cancel
                      </Busy>
                    </button>
                  )}
                  {given && d.status === "active" && (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy === d.id}
                      aria-label={`End the delegation to ${d.to.displayName} now`}
                      onClick={() => void cancel(d)}
                    >
                      <Busy busy={busy === d.id} label="Ending…">
                        End now
                      </Busy>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Delegate approvals"
        description="They see and decide the requests that come to you, for these days only."
        submitLabel="Delegate"
        busy={busy === "create"}
        problem={dialogProblem}
        onSubmit={() => void create()}
      >
        <SelectField
          label="Delegate to"
          value={draft.toUserId}
          error={errors.toUserId}
          onChange={(e) => setDraft({ ...draft, toUserId: e.target.value })}
          options={[{ value: "", label: delegates.length ? "Choose a person" : "Nobody else decides approvals" }, ...delegates.map((p) => ({ value: p.id, label: p.displayName }))]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="From" type="date" min={today} value={draft.startDate} error={errors.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
          <TextField label="Until" type="date" min={draft.startDate || today} value={draft.endDate} error={errors.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
        </div>
        <TextField label="Reason" maxLength={500} value={draft.reason} error={errors.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
      </FormDialog>
    </section>
  );
}
