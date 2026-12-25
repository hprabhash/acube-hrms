"use client";
// "Raise a ticket" (Tickets.dc.html L1375-1439, drawerVals L2170-2205, form L2332-2335): the kit's
// right-hand drawer with Team and Priority as the design's joined choice control (.seg; UX-E-208),
// the subject and the details. "Attach a screenshot or file" (L2333; UX-E-203) queues the chosen
// files: an attachment goes to a ticket's ID (Z-44b), so they are uploaded and attached once the
// ticket is raised (file-queue.tsx). If a file then fails, the ticket stays raised: the drawer says
// which file and why, and offers to attach again or to finish without it. The
// "Urgent tickets also page the on-call person" note is dropped: paging is not built (KL-109). The checks are the
// design's required fields (L2176) plus the lengths the API refuses.
import { useId, useRef, useState, type FormEvent } from "react";
import { Check, Paperclip } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { buttonClass, inputClass, primaryClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn } from "@/components/app/use-load";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Problem, segOptionClass, segTrackClass } from "@/features/announcements/announcement-parts";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { raiseTicket, type Category, type Priority, type TicketDetail } from "./helpdesk-client";
import { CATEGORIES, CATEGORY_WORDS, formErrors, plural, PRIORITIES, PRIORITY, serverErrors, toInput, type Draft, type DraftErrors, type DraftField } from "./helpdesk-logic";
import { FileQueue, sendQueue, TICKET_FILE_LIMIT, useFileQueue } from "./file-queue";
import { Busy } from "@/components/app/busy";

export type Preset = { category: Category; subject: string };

const label = "text-[13px] font-semibold text-ac-fg";
const field = cn(inputClass, "h-[38px] bg-ac-surface-2");
const Req = () => (
  <span aria-hidden="true" className="text-ac-error">
    {" *"}
  </span>
);

function Segmented<T extends string>({ labelId, values, words, value, onChange, invalid, describedBy, disabled }: { labelId: string; values: readonly T[]; words: (v: T) => string; value: T | null; onChange: (v: T) => void; invalid: boolean; describedBy?: string; disabled?: boolean }) {
  return (
    <RadioGroup
      aria-labelledby={labelId}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      className={cn(segTrackClass, "grid w-full grid-cols-2 min-[420px]:grid-cols-4")}
    >
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cn(segOptionClass(value === v), "disabled:opacity-60")}
        >
          {words(v)}
        </button>
      ))}
    </RadioGroup>
  );
}

export function RaiseTicketForm({
  api,
  preset,
  onClose,
  onDone,
  putFetch,
}: {
  api: ApiClient;
  preset: Preset;
  onClose: () => void;
  onDone: (d: TicketDetail) => void;
  /** For tests: the PUT of an attachment to its signed URL. */
  putFetch?: typeof fetch;
}) {
  // Preset as the design opens it: the entry point's team, Normal, and a topic in the subject.
  const [draft, setDraft] = useState<Draft>({ category: preset.category, priority: "normal", subject: preset.subject, details: "" });
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<DraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The ticket, once raised while files were still to attach: its fields are closed from then on.
  const [raised, setRaised] = useState<TicketDetail | null>(null);
  const queue = useFileQueue();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const base = useId();
  const id = (f: string) => `${base}-${f}`;
  const errors = formErrors(draft);
  const shown: DraftErrors = { ...(tried ? errors : {}), ...server };
  const set = (d: Partial<Draft>) => {
    setDraft((x) => ({ ...x, ...d }));
    setServer({});
  };

  // Sends the queued files to the ticket. With none left failing the drawer is done; otherwise it
  // stays, with each file's reason in the queue.
  async function attach(to: TicketDetail) {
    setBusy(true);
    setProblem(null);
    const out = await sendQueue(api, to.ticket.id, queue.items, queue.patch, putFetch);
    setBusy(false);
    if (out.signedOut) return goToSignIn();
    const now = out.detail ?? to;
    if (out.failed === 0) return onDone(now);
    setRaised(now);
    setProblem(`${now.ticket.number} is raised, but ${plural(out.failed, "file")} couldn't be attached. Attach again, or add ${out.failed === 1 ? "it" : "them"} later from the ticket's Details.`);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (raised) return attach(raised);
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return focusFirstError();
    setBusy(true);
    const r = await raiseTicket(api, toInput(draft));
    setBusy(false);
    if (r.kind === "ok") return queue.items.length ? attach(r.data) : onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = serverErrors(r.fields);
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(failMessage(r));
  }

  const err = (k: DraftField) =>
    shown[k] ? (
      <p id={id(`${k}-e`)} role="alert" className="text-[12px] text-ac-error">
        {shown[k]}
      </p>
    ) : null;
  const aria = (k: DraftField) => ({
    "aria-invalid": shown[k] ? (true as const) : undefined,
    "aria-describedby": shown[k] ? id(`${k}-e`) : undefined,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && (raised ? onDone(raised) : onClose())}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-0.5 border-b border-ac-border px-5 pt-5 pr-12 pb-3.5">
          <DialogTitle>Raise a ticket</DialogTitle>
          <DialogDescription>We&apos;ll route it to the right team</DialogDescription>
        </div>
        <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 pt-[18px] pb-5">
            <div className="grid gap-1.5">
              <span id={id("category-l")} className={label}>
                Team
                <Req />
              </span>
              <Segmented
                labelId={id("category-l")}
                values={CATEGORIES}
                words={(c) => CATEGORY_WORDS[c]}
                value={draft.category}
                onChange={(category) => set({ category })}
                invalid={!!shown.category}
                describedBy={shown.category ? id("category-e") : undefined}
                disabled={!!raised}
              />
              {err("category")}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={id("subject")} className={label}>
                Subject
                <Req />
              </label>
              <input id={id("subject")} autoComplete="off" maxLength={150} placeholder="One line that sums it up" value={draft.subject} onChange={(e) => set({ subject: e.target.value })} disabled={!!raised} {...aria("subject")} className={field} />
              {err("subject")}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={id("details")} className={label}>
                Details
                <Req />
              </label>
              <textarea
                id={id("details")}
                rows={3}
                maxLength={5000}
                placeholder="What happened, since when, and what you've tried"
                value={draft.details}
                onChange={(e) => set({ details: e.target.value })}
                disabled={!!raised}
                {...aria("details")}
                className={cn(field, "h-auto min-h-[84px] resize-y py-2 leading-normal")}
              />
              {err("details")}
            </div>
            <div className="grid gap-1.5">
              <span id={id("priority-l")} className={label}>
                Priority
                <Req />
              </span>
              <Segmented
                labelId={id("priority-l")}
                values={PRIORITIES}
                words={(p: Priority) => PRIORITY[p][0]}
                value={draft.priority}
                onChange={(priority) => set({ priority })}
                invalid={!!shown.priority}
                describedBy={shown.priority ? id("priority-e") : undefined}
                disabled={!!raised}
              />
              {err("priority")}
            </div>
            {/* "Attach a screenshot or file" (L2333; UX-E-203): queued, sent once the ticket exists. */}
            <FileQueue
              label="Attach a screenshot or file"
              items={queue.items}
              room={TICKET_FILE_LIMIT - queue.items.length}
              disabled={busy}
              onAdd={queue.add}
              onRemove={queue.remove}
            />
          </div>
          {/* The refusal sits over the footer, by the button just pressed (UX-F-047). */}
          {problem && (
            <div className="px-5 pb-3">
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ac-border bg-ac-card/90 py-3 pr-4 pl-5">
            {raised ? (
              <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={() => onDone(raised)}>
                Done
              </button>
            ) : (
              <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={onClose}>
                Cancel
              </button>
            )}
            <button type="submit" className={cn(primaryClass, "h-8 px-3.5")} disabled={busy || (!!raised && !queue.items.some((q) => q.state === "failed"))}>
              {raised ? (
                <Busy busy={busy} label="Attaching the files" icon={Paperclip} iconClassName="size-3.5">
                  Attach again
                </Busy>
              ) : (
                <Busy busy={busy} label={queue.items.length ? "Submitting the ticket and attaching the files" : "Submitting…"} icon={Check} iconClassName="size-3.5" iconStroke={2.25}>
                  Submit ticket
                </Busy>
              )}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
