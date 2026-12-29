"use client";
// Admin › Policy settings (IMP-152; owner directives of 2026-12-16). Every settings area the caller
// may see: its version, from when it applies, its source and who changed it; statutory areas
// marked "Owner-approved; awaiting adviser confirmation" (D-10); the org admin's lock with who and why; the line for closed
// payroll months (a change applies after them, never rewriting them); the history; and, for org
// admins, Lock and Unlock with a reason. No design exists for this page (IMP-074): it uses the
// shared card, pill and dialog patterns. The server decides every right; the page only says them.
import { useId, useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Busy, ErrorState, FormDialog, LoadingRows, NoAccess, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import {
  cancelScheduledChange,
  listPolicySettingVersions,
  listPolicySettings,
  listScheduledChanges,
  lockPolicySetting,
  unlockPolicySetting,
  type PolicySetting,
  type PolicySettingVersion,
  type ScheduledPolicyChange,
} from "./policy-settings-client";
import { appliesFrom, changedLine, closedLine, dayLabel, fieldLabel, lockLine, reasonError, valueWords, versionRows } from "./policy-settings-logic";
import { plainSource } from "@/lib/plain-source";

const PILL = "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold whitespace-nowrap";

export function PolicySettingsPage({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state, reload] = useLoad(() => listPolicySettings(api), [api]);
  const [list, setList] = useState<PolicySetting[] | null>(null);
  const [locking, setLocking] = useState<{ area: PolicySetting; lock: boolean } | null>(null);
  const [history, setHistory] = useState<PolicySetting | null>(null);
  const [ahead, setAhead] = useState<PolicySetting | null>(null);

  // Each load that arrives replaces the list; compared while rendering, not in an effect.
  const [seeded, setSeeded] = useState<typeof state | null>(null);
  if (seeded !== state) {
    setSeeded(state);
    if (state.kind === "ok") setList(Array.from(state.data.data));
  }

  if (state.kind === "loading" || (state.kind === "ok" && !list)) return <LoadingRows rows={4} label="Loading policy settings" />;
  if (state.kind === "forbidden") return <NoAccess what="policy settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  if (!list) return null;

  function done(updated: PolicySetting, lock: boolean) {
    setList((l) => l && l.map((x) => (x.area === updated.area ? updated : x)));
    setLocking(null);
    // The outcome is a toast (D-68). No Undo: locking and unlocking each need their own reason.
    toasts.success(
      lock
        ? { title: `${updated.title} locked`, description: "Its owners see it read-only until an org admin unlocks it." }
        : { title: `${updated.title} unlocked`, description: "Its owners can change it again. The lock stays in the history." },
    );
  }

  return (
    <div className="grid gap-4">
      <p className="m-0 max-w-[72ch] text-[13px] leading-normal text-ac-fg-2">
        Each change is kept as a new version with who made it. A change never rewrites a closed payroll month: it applies from the day after.
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] gap-4">
        {list.map((p) => (
          <AreaCard
            key={p.area}
            area={p}
            timeZone={timeZone}
            onLock={(lock) => setLocking({ area: p, lock })}
            onHistory={() => setHistory(p)}
            onAhead={() => setAhead(p)}
          />
        ))}
      </div>
      {locking && (
        <LockDialog
          area={locking.area}
          lock={locking.lock}
          onClose={() => setLocking(null)}
          send={(reason) => (locking.lock ? lockPolicySetting : unlockPolicySetting)(api, locking.area.area, reason)}
          onDone={(updated) => done(updated, locking.lock)}
        />
      )}
      {history && <HistoryDialog api={api} area={history} timeZone={timeZone} onClose={() => setHistory(null)} />}
      {ahead && <AheadDialog api={api} area={ahead} timeZone={timeZone} onClose={() => setAhead(null)} />}
    </div>
  );
}

function AreaCard({
  area: p,
  timeZone,
  onLock,
  onHistory,
  onAhead,
}: {
  area: PolicySetting;
  timeZone: string;
  onLock: (lock: boolean) => void;
  onHistory: () => void;
  onAhead: () => void;
}) {
  const id = useId();
  const closed = closedLine(p.closedThrough, p.area);
  return (
    <article aria-labelledby={`${id}-title`} className={cn(cardClass, "flex flex-col gap-3 p-4 shadow-xs")}>
      <div className="flex flex-wrap items-start gap-2">
        <h2 id={`${id}-title`} className="min-w-0 flex-1 text-[14px] font-semibold text-ac-fg">
          {p.title}
        </h2>
        <span className={cn(PILL, p.lock ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-hover text-ac-fg-2")}>
          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
          {p.lock ? "Locked" : "Open"}
        </span>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-ac-muted">Current</dt>
        <dd className="m-0 text-ac-fg">{p.version === 0 ? "Built-in default" : `Version ${p.version}`}</dd>
        <dt className="text-ac-muted">Applies</dt>
        <dd className="m-0 text-ac-fg">{appliesFrom(p.effectiveFrom)}</dd>
        <dt className="text-ac-muted">Lock</dt>
        <dd className="m-0 text-ac-fg">{lockLine(p.lock)}</dd>
      </dl>
      <p className="m-0 text-[12px] text-ac-muted">{changedLine(p, timeZone)}</p>
      <p className="m-0 text-[12px] text-ac-muted">Source: {plainSource(p.source)}</p>
      {p.statutory && <p className="m-0 text-[12px] font-semibold text-ac-warning">Owner-approved; awaiting adviser confirmation</p>}
      {closed && <p className="m-0 text-[12px] text-ac-fg-2">{closed}</p>}
      {p.lock && !p.canLock && <p className="m-0 text-[12px] text-ac-fg-2">Read-only until an org admin unlocks it</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <button type="button" className={buttonClass} onClick={onHistory}>
          History
        </button>
        {p.schedulable && (
          <button type="button" className={buttonClass} onClick={onAhead}>
            Dated ahead
          </button>
        )}
        {p.canLock && (
          <button type="button" className={buttonClass} onClick={() => onLock(!p.lock)}>
            {p.lock ? "Unlock" : "Lock"}
          </button>
        )}
        {p.screenPath && (
          <Link href={p.screenPath} className="ml-auto text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
            Open settings
          </Link>
        )}
      </div>
    </article>
  );
}

function LockDialog({
  area,
  lock,
  onClose,
  send,
  onDone,
}: {
  area: PolicySetting;
  lock: boolean;
  onClose: () => void;
  send: (reason: string) => Promise<Result<PolicySetting>>;
  onDone: (updated: PolicySetting) => void;
}) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const error = reasonError(reason);
  const what = area.title.charAt(0).toLowerCase() + area.title.slice(1);
  async function submit() {
    setTried(true);
    setProblem(null);
    if (error) return;
    setBusy(true);
    const r = await send(reason.trim());
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "already_locked") return setProblem("Someone has locked it already. Close this and refresh.");
    if (r.kind === "conflict" && r.code === "not_locked") return setProblem("It is not locked any more. Close this and refresh.");
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${lock ? "Lock" : "Unlock"} ${what}?`}
      description={
        lock
          ? "Its owners see it read-only, and every change is refused, until an org admin unlocks it. The reason is shown to them and kept."
          : "Its owners can change it again. The lock and this reason stay in the record."
      }
      submitLabel={lock ? "Lock" : "Unlock"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} error={tried ? error : undefined} />
    </FormDialog>
  );
}

function HistoryDialog({ api, area, timeZone, onClose }: { api: ApiClient; area: PolicySetting; timeZone: string; onClose: () => void }) {
  const [state, reload] = useLoad(() => listPolicySettingVersions(api, area.area), [api, area.area]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle>{`${area.title}: history`}</DialogTitle>
        <DialogDescription>Every version, newest first, with its values, from when it applies and who made it.</DialogDescription>
        {state.kind === "loading" && <LoadingRows rows={3} label="Loading the history" />}
        {state.kind !== "loading" && state.kind !== "ok" && <ErrorState message={failMessage(state)} onRetry={reload} />}
        {state.kind === "ok" &&
          (state.data.data.length === 0 ? (
            <p className="m-0 text-[13px] text-ac-fg-2">No versions yet: the built-in defaults apply.</p>
          ) : (
            <ol className="m-0 grid list-none gap-3 p-0">
              {state.data.data.map((v) => (
                <VersionItem key={v.version} version={v} timeZone={timeZone} />
              ))}
            </ol>
          ))}
      </DialogContent>
    </Dialog>
  );
}

// Z-52a (KL-121): the area's changes dated ahead, the next first, and their owner's cancel.
const STATE_WORDS: Record<ScheduledPolicyChange["state"], string> = { pending: "Pending", applied: "Applied", cancelled: "Cancelled", blocked: "Not applied" };

function AheadDialog({ api, area, timeZone, onClose }: { api: ApiClient; area: PolicySetting; timeZone: string; onClose: () => void }) {
  const [state, reload] = useLoad(() => listScheduledChanges(api, area.area), [api, area.area]);
  const [busy, setBusy] = useState<string | null>(null);
  // A refusal shows on the change just cancelled, not above the list (UX-F-047).
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  async function cancel(c: ScheduledPolicyChange) {
    setBusy(c.id);
    setProblem(null);
    const r = await cancelScheduledChange(api, area.area, c.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok" && !(r.kind === "conflict" && r.code === "not_pending")) setProblem({ id: c.id, text: failMessage(r) });
    reload();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle>{`${area.title}: dated ahead`}</DialogTitle>
        <DialogDescription>
          Changes saved to apply from a later day. Each becomes a new version on its day, unless the area is locked by then.
        </DialogDescription>
        {state.kind === "loading" && <LoadingRows rows={2} label="Loading the changes dated ahead" />}
        {state.kind !== "loading" && state.kind !== "ok" && <ErrorState message={failMessage(state)} onRetry={reload} />}
        {state.kind === "ok" &&
          (state.data.data.length === 0 ? (
            <p className="m-0 text-[13px] text-ac-fg-2">Nothing is dated ahead. Choose a later day when saving on the settings screen.</p>
          ) : (
            <ol className="m-0 grid list-none gap-3 p-0">
              {state.data.data.map((c) => (
                <li key={c.id} className="grid gap-1.5 rounded-lg border border-ac-border p-3">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <strong className="text-[13px] text-ac-fg">From {dayLabel(c.applyOn)}</strong>
                    <span className={cn(PILL, c.state === "blocked" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-hover text-ac-fg-2")}>{STATE_WORDS[c.state]}</span>
                  </div>
                  <p className="m-0 text-[12px] text-ac-muted">
                    Scheduled by {c.createdBy}, {formatDateTime(c.createdAt, timeZone)}
                  </p>
                  {c.outcome && <p className="m-0 text-[12px] text-ac-fg-2">{c.outcome}</p>}
                  <dl className="m-0 grid grid-cols-[minmax(0,auto)_1fr] gap-x-3 gap-y-0.5 text-[12px]">
                    {Object.entries(c.changes).map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-ac-fg-2">{fieldLabel(k)}</dt>
                        <dd className="m-0 break-words text-ac-fg">{valueWords(v)}</dd>
                      </div>
                    ))}
                  </dl>
                  {c.canCancel && (
                    <div>
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy === c.id}
                        aria-label={`Cancel change from ${dayLabel(c.applyOn)}`}
                        onClick={() => void cancel(c)}
                      >
                        <Busy busy={busy === c.id} label="Cancelling the change…">
                          Cancel change
                        </Busy>
                      </button>
                      {problem?.id === c.id && (
                        <p role="alert" className="mt-2 text-[13px] text-ac-error">
                          {problem.text}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ))}
      </DialogContent>
    </Dialog>
  );
}

function VersionItem({ version: v, timeZone }: { version: PolicySettingVersion; timeZone: string }) {
  return (
    <li className="grid gap-1.5 rounded-lg border border-ac-border p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <strong className="text-[13px] text-ac-fg">Version {v.version}</strong>
        <span className="text-[12px] text-ac-muted">{appliesFrom(v.effectiveFrom)}</span>
      </div>
      <p className="m-0 text-[12px] text-ac-muted">{changedLine({ version: v.version, changedBy: v.changedBy, changedAt: v.changedAt }, timeZone)}</p>
      <p className="m-0 text-[12px] text-ac-muted">Source: {plainSource(v.source)}</p>
      <dl className="m-0 grid grid-cols-[minmax(0,auto)_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        {versionRows(v).map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-ac-fg-2">{r.label}</dt>
            <dd className="m-0 break-words text-ac-fg">{r.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
