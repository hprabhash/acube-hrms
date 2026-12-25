"use client";
// My profile › Separation (IMP-126 point 11; Profile.dc.html L1636-1673, L2668-2696): the status
// card, the six steps, the terms and the clearance, from GET /me/exit. The employee submits a
// resignation in the design's centred dialog and withdraws it while it is submitted (IMP-124: once
// the manager has accepted, HR cancels instead). Deviations (recorded in IMP-126 as built): the
// terms come from the company's exit settings (BR-EXT-001, provisional) instead of the design's
// fixed 60 days, buyout and leave rules; the words say who acts next (a submitted resignation
// notifies the manager and HR, IMP-135); the clearance shows each team's real state;
// "Withdraw resignation" shows only to the employee while it can be withdrawn.
import { useId, useRef, useState, type FormEvent } from "react";
import { Check, CircleCheck, Clock, Send, Undo2 } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { useFocusAfter } from "@/components/app/focus-after";
import {
  buttonClass,
  cardClass,
  ErrorState,
  LoadingRows,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  FlashMessage,
  Problem,
  type Flash,
} from "@/features/announcements/announcement-parts";
import { SOFT } from "@/features/helpdesk/helpdesk-parts";
import {
  getMyExit,
  resign,
  withdrawResignation,
  type Exit,
  type ExitTerms,
  type MyExit,
} from "./exits-client";
import {
  FieldError,
  fieldInput,
  fieldLabel,
  Req,
  Segmented,
} from "./exit-forms";
import {
  CLEARANCE_WORDS,
  dayWords,
  exitRefusal,
  isOpen,
  REASONS,
  resignErrors,
  resignServerErrors,
  separationSteps,
  TEAMS,
  type ResignDraft,
  type ResignErrors,
} from "./exits-logic";
import { Busy } from "@/components/app/busy";

const tierWords = (t: ExitTerms["tier"]) =>
  t === "probation" ? "on probation" : "confirmed";

function statusTitle(x: Exit): string {
  switch (x.status) {
    case "submitted":
      return "Resignation submitted · awaiting manager acceptance";
    case "accepted":
      return "Resignation accepted · awaiting HR's confirmation";
    case "confirmed":
    case "clearing":
      return `On notice · last working day ${dayWords(x.finalLastWorkingDay ?? x.requestedLastWorkingDay)}`;
    case "settling":
      return "Final settlement in progress";
    default:
      return "Separation complete";
  }
}

function statusText(x: Exit): string {
  const asked = `Proposed last working day ${dayWords(x.requestedLastWorkingDay)}.${x.reason ? ` Reason: ${x.reason}.` : ""}`;
  switch (x.status) {
    case "submitted":
      return `${asked} ${x.manager ? `${x.manager.displayName} accepts it in their approvals` : "Your manager accepts it in their approvals"}; HR then confirms the terms.`;
    case "accepted":
      return `${asked} HR confirms the type and the final last working day next.`;
    case "confirmed":
    case "clearing":
      return "Hand over your work and return what you hold. IT, finance, your manager and HR each clear their part before you leave.";
    case "settling":
      return "Payroll is preparing your full & final settlement.";
    default:
      return "Your full & final settlement is done.";
  }
}

export function MySeparation({
  api,
  today,
}: {
  api: ApiClient;
  today: string;
}) {
  const [state, reload] = useLoad(() => getMyExit(api), [api]);
  const [fresh, setFresh] = useState<{ of: unknown; data: MyExit } | null>(
    null,
  );
  const data =
    fresh && fresh.of === state
      ? fresh.data
      : state.kind === "ok"
        ? state.data
        : null;
  const [resigning, setResigning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const focusAfter = useFocusAfter();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const ids = useId();

  if (!data) {
    if (state.kind === "loading")
      return <LoadingRows rows={4} label="Loading your separation" />;
    if (state.kind === "not_found")
      return (
        <ErrorState message="Separation is for people with an employee record." />
      );
    return (
      <ErrorState
        message={`Your separation could not be loaded. ${failMessage(state as Fail)}`}
        onRetry={reload}
      />
    );
  }

  // A withdrawn or cancelled exit is history: the page reads as none in progress.
  const e = data.exit;
  const x =
    e && (isOpen(e.status) || e.status === "settled" || e.status === "closed")
      ? e
      : null;
  const terms = data.terms;

  async function withdraw() {
    setBusy(true);
    setFlash(null);
    setProblem(null);
    const r = await withdrawResignation(api);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(exitRefusal(r));
    setFresh({ of: state, data: { exit: r.data, terms } });
    setFlash({
      title: "Resignation withdrawn",
      detail: "You stay in your role. You can resign again here later.",
    });
    focusAfter(() => [titleRef.current]);
    reload();
  }

  const steps = separationSteps(x, terms.noticeDays);
  const notice = x
    ? `${x.noticeDays} days`
    : `${terms.noticeDays} days (${tierWords(terms.tier)})`;
  const byNotice = dayWords(
    x ? x.policyLastWorkingDay : terms.policyLastWorkingDay,
  );

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      {flash && <FlashMessage flash={flash} />}
      {problem && <Problem>{problem}</Problem>}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-5 min-[980px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
          <section
            aria-labelledby={`${ids}-status`}
            className={cn(cardClass, "flex items-start gap-4 p-5 shadow-xs")}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-xl",
                x ? SOFT.warning : SOFT.success,
              )}
            >
              {x ? (
                <Clock className="size-5" strokeWidth={1.9} />
              ) : (
                <CircleCheck className="size-5" strokeWidth={1.9} />
              )}
            </span>
            <div className="grid min-w-0 flex-1 gap-1">
              <h2
                id={`${ids}-status`}
                ref={titleRef}
                tabIndex={-1}
                className="text-[15px] leading-[22px] font-semibold break-words text-ac-fg outline-none"
              >
                {x ? statusTitle(x) : "No separation in progress"}
              </h2>
              <p className="text-[13px] leading-[1.55] break-words text-ac-fg-2">
                {x
                  ? statusText(x)
                  : "You're an active, confirmed employee. If you decide to resign, submit it here so your manager and HR are notified and the exit steps are tracked."}
              </p>
              {(!x || x.status === "submitted") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {x ? (
                    <button
                      type="button"
                      className={cn(buttonClass, "h-8 border-ac-border-strong")}
                      disabled={busy}
                      onClick={() => void withdraw()}
                    >
                      <Busy busy={busy} label="Withdrawing…" icon={Undo2} iconClassName="size-[15px]">
                        Withdraw resignation
                      </Busy>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={cn(buttonClass, "h-8 border-ac-border-strong")}
                      onClick={() => setResigning(true)}
                    >
                      <Send aria-hidden="true" className="size-[15px]" />
                      Submit resignation
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
          <section
            aria-labelledby={`${ids}-flow`}
            className={cn(cardClass, "px-5 py-[18px] shadow-xs")}
          >
            <h2
              id={`${ids}-flow`}
              className="mb-3.5 text-[15px] leading-[22px] font-semibold text-ac-fg"
            >
              {x ? "Separation progress" : "How separation works"}
            </h2>
            <ol aria-labelledby={`${ids}-flow`}>
              {steps.map((s, i) => (
                <li key={s.label} className="flex gap-3">
                  <span
                    data-state={s.state}
                    className="flex flex-col items-center"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-[22px] shrink-0 place-items-center rounded-full border-[1.5px] text-[11px] font-bold",
                        s.state === "done"
                          ? "border-ac-success bg-ac-success text-white"
                          : s.state === "current"
                            ? "border-ac-warning bg-ac-warning-soft text-ac-warning"
                            : "border-dashed border-ac-border-strong text-ac-muted",
                      )}
                    >
                      {s.state === "done" ? (
                        <Check className="size-3" strokeWidth={3} />
                      ) : (
                        i + 1
                      )}
                    </span>
                    {i < steps.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "my-[3px] min-h-3.5 w-0.5 flex-1 rounded-sm",
                          s.state === "done" ? "bg-ac-success" : "bg-ac-border",
                        )}
                      />
                    )}
                  </span>
                  <div className="grid min-w-0 pb-3.5">
                    <span
                      className={cn(
                        "text-[13px] font-semibold",
                        s.state === "todo" ? "text-ac-fg-2" : "text-ac-fg",
                      )}
                    >
                      <span data-step>{s.label}</span>
                      <span className="sr-only">
                        {s.state === "done"
                          ? ", done"
                          : s.state === "current"
                            ? ", in progress"
                            : ""}
                      </span>
                    </span>
                    <span className="text-[12px] text-ac-muted">{s.sub}</span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
          <section
            aria-labelledby={`${ids}-terms`}
            className={cn(cardClass, "grid gap-3 px-5 py-[18px] shadow-xs")}
          >
            <h2
              id={`${ids}-terms`}
              className="text-[15px] leading-[22px] font-semibold text-ac-fg"
            >
              Separation terms
            </h2>
            <dl className="grid gap-2.5 text-[13px]">
              {(
                [
                  ["Notice period", notice],
                  ["Last working day by notice", byNotice],
                  ...(x?.finalLastWorkingDay
                    ? [
                        [
                          "Final last working day",
                          dayWords(x.finalLastWorkingDay),
                        ] as const,
                      ]
                    : []),
                  [
                    "Notice shortfall",
                    terms.shortfallRecovered
                      ? "Recovered from your final settlement, with your consent"
                      : "Not recovered",
                  ],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-ac-muted">{k}</dt>
                  <dd className="text-right font-semibold text-ac-fg tabular-nums">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-[12px] text-ac-muted">{`Source: ${terms.source}. Provisional until the owner approves it.`}</p>
          </section>
          <section
            aria-labelledby={`${ids}-clear`}
            className={cn(cardClass, "grid gap-2.5 px-5 py-[18px] shadow-xs")}
          >
            <h2
              id={`${ids}-clear`}
              className="text-[15px] leading-[22px] font-semibold text-ac-fg"
            >
              Exit clearance
            </h2>
            {x && x.clearance.length ? (
              <ul className="grid gap-2.5">
                {TEAMS.map(([team, label, sub]) => {
                  const it = x.clearance.find((c) => c.team === team);
                  if (!it) return null;
                  const [word, tone] = CLEARANCE_WORDS[it.state];
                  return (
                    <li
                      key={team}
                      className="flex items-start gap-2.5 text-[13px]"
                    >
                      <span className="grid min-w-0 flex-1">
                        <span className="text-ac-fg">{`${label} · ${sub}`}</span>
                      </span>
                      <span
                        className={cn(
                          "max-w-[50%] rounded px-1.5 py-0.5 text-right text-[11.5px] font-semibold break-words",
                          SOFT[tone],
                        )}
                      >
                        {it.state === "flagged" && it.note
                          ? `${word}: ${it.note}`
                          : word}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[13px] text-ac-muted">
                Once HR confirms your last working day, IT, finance, your
                manager and HR each clear their part: devices, dues, handover
                and the No Dues certificate.
              </p>
            )}
          </section>
        </div>
      </div>
      {resigning && (
        <ResignForm
          api={api}
          today={today}
          terms={terms}
          onClose={() => setResigning(false)}
          onDone={(next) => {
            setResigning(false);
            setFresh({ of: state, data: { exit: next, terms } });
            setFlash({
              title: "Resignation submitted",
              detail: "Track the steps on this tab.",
            });
            focusAfter(() => [titleRef.current]);
            reload();
          }}
        />
      )}
    </div>
  );
}

function ResignForm({
  api,
  today,
  terms,
  onClose,
  onDone,
}: {
  api: ApiClient;
  today: string;
  terms: ExitTerms;
  onClose: () => void;
  onDone: (x: Exit) => void;
}) {
  // The design presets "Career growth" (L2675).
  const [draft, setDraft] = useState<
    ResignDraft & { buyout: boolean; consent: boolean }
  >({
    lwd: "",
    reason: "Career growth",
    note: "",
    buyout: false,
    consent: false,
  });
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<ResignErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const base = useId();
  const id = (f: string) => `${base}-${f}`;
  const errors = resignErrors(draft, today);
  const shown: ResignErrors = { ...(tried ? errors : {}), ...server };
  const set = (d: Partial<typeof draft>) => {
    setDraft((x) => ({ ...x, ...d }));
    setServer({});
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return focusFirstError();
    setBusy(true);
    const r = await resign(api, {
      reason: draft.reason,
      requestedLastWorkingDay: draft.lwd,
      note: draft.note.trim() || null,
      recoveryConsent: terms.shortfallRecovered && draft.consent,
      buyoutRequested: draft.buyout,
    });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = resignServerErrors(r.fields);
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(exitRefusal(r));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <div className="grid gap-0.5">
          <DialogTitle>Submit resignation</DialogTitle>
          <DialogDescription>
            Sent to your manager with a copy to HR
          </DialogDescription>
        </div>
        <form ref={formRef} noValidate onSubmit={submit} className="grid gap-4">
          {problem && <Problem>{problem}</Problem>}
          <div className="grid gap-1.5">
            <label htmlFor={id("lwd")} className={fieldLabel}>
              Proposed last working day
              <Req />
            </label>
            <input
              id={id("lwd")}
              type="date"
              min={today}
              value={draft.lwd}
              onChange={(e) => set({ lwd: e.target.value })}
              aria-invalid={shown.lwd ? true : undefined}
              aria-describedby={shown.lwd ? id("lwd-e") : undefined}
              className={fieldInput}
            />
            <FieldError id={id("lwd-e")}>{shown.lwd}</FieldError>
          </div>
          <div className="grid gap-1.5">
            <span id={id("reason-l")} className={fieldLabel}>
              Reason
              <Req />
            </span>
            <Segmented
              labelId={id("reason-l")}
              values={REASONS}
              words={(r) => r}
              value={draft.reason as (typeof REASONS)[number]}
              onChange={(reason) => set({ reason })}
              invalid={!!shown.reason}
              describedBy={shown.reason ? id("reason-e") : undefined}
              columns="grid-cols-2 min-[420px]:grid-cols-3"
            />
            <FieldError id={id("reason-e")}>{shown.reason}</FieldError>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={id("note")} className={fieldLabel}>
              Message to your manager
            </label>
            <textarea
              id={id("note")}
              rows={3}
              maxLength={2000}
              value={draft.note}
              onChange={(e) => set({ note: e.target.value })}
              aria-invalid={shown.note ? true : undefined}
              aria-describedby={shown.note ? id("note-e") : undefined}
              className={cn(
                fieldInput,
                "h-auto min-h-[84px] resize-y py-2 leading-normal",
              )}
            />
            <FieldError id={id("note-e")}>{shown.note}</FieldError>
          </div>
          <label
            htmlFor={id("buyout")}
            className="flex cursor-pointer items-center gap-3 rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2.5"
          >
            <span className="flex-1 text-[13px] text-ac-fg">
              Request notice period buyout
            </span>
            <Switch
              id={id("buyout")}
              checked={draft.buyout}
              onCheckedChange={(v) => set({ buyout: v })}
            />
          </label>
          {terms.shortfallRecovered && (
            <div className="grid gap-1.5">
              <label
                htmlFor={id("consent")}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2.5"
              >
                <span className="flex-1 text-[13px] text-ac-fg">
                  Recover any notice shortfall from my final settlement
                </span>
                <Switch
                  id={id("consent")}
                  checked={draft.consent}
                  onCheckedChange={(v) => set({ consent: v })}
                  aria-describedby={id("consent-h")}
                />
              </label>
              <p id={id("consent-h")} className="text-[12px] text-ac-muted">
                If you leave before your notice ends. Without your consent, a
                shortfall is shown as owed instead.
              </p>
            </div>
          )}
          <p className="text-[12px] text-ac-muted">{`Notice period is ${terms.noticeDays} days as ${terms.tier === "probation" ? "an employee on probation" : "a confirmed employee"}: your last working day by notice is ${dayWords(terms.policyLastWorkingDay)}.`}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={cn(buttonClass, "h-8")}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={cn(primaryClass, "h-8 px-3.5")}
              disabled={busy}
            >
              <Busy busy={busy} label="Submitting resignation…" icon={Check} iconClassName="size-3.5" iconStroke={2.25}>
                Submit resignation
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
