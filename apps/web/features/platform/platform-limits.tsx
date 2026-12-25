"use client";
// Z-50a (owner decision D-33; IMP-359): a company's trial and seats in its sheet. Platform
// administrators set them by hand with a reason (there is no billing in the product, X-24): the
// trial's last day (30 days from today suggested), and the seat limit (blank for none). The
// server works out the state: the trial, 14 days of grace, then read-only.
import { fullLoad } from "@/lib/full-load";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";
import { Busy, buttonClass, inputClass, primaryClass, TextField } from "@/components/app/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { LimitsInput, LimitsResult, Tenant, TenantLimits } from "./platform-client";
import { dateOnly } from "./platform-parts";

export interface LimitsActions {
  getLimits(id: string): Promise<LimitsResult>;
  setLimits(id: string, input: LimitsInput): Promise<LimitsResult>;
}

function dayAfter(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

/** The state in words: the trial, grace, read-only or none. */
export function planLine(l: TenantLimits): string {
  if (l.state === "trial" && l.trialEndsOn) return `Trial until ${dateOnly(l.trialEndsOn)}`;
  if (l.state === "grace" && l.graceEndsOn) return `Trial ended; read-only after ${dateOnly(l.graceEndsOn)}`;
  if (l.state === "read_only" && l.graceEndsOn) return `Read-only since ${dateOnly(dayAfter(l.graceEndsOn))}`;
  return "No trial";
}

export function seatsLine(l: TenantLimits): string {
  return l.seatLimit == null ? `${l.seatsUsed} seats used, no limit` : `${l.seatsUsed} of ${l.seatLimit} seats used`;
}

/** Thirty days from today in India's calendar, as the suggested trial end. */
function suggestedEnd(): string {
  return new Date(Date.now() + 30 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function TrialSeats({ company, actions }: { company: Tenant; actions: LimitsActions }) {
  const [limits, setLimitsState] = useState<TenantLimits | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  useEffect(() => {
    let live = true;
    void actions.getLimits(company.id).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setLimitsState(r.limits);
      else if (r.kind === "signed_out") fullLoad("/platform/sign-in");
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [actions, company.id]);

  return (
    <section aria-labelledby={titleId} className="grid gap-2 rounded-lg border border-ac-border p-3">
      <h3 id={titleId} className="text-[13px] font-semibold text-ac-fg">
        Trial and seats
      </h3>
      {failed ? (
        <p className="text-[12px] text-ac-muted">The trial and seats couldn&apos;t be loaded.</p>
      ) : !limits ? (
        // The shape of the two lines and the button that replace it (UX-F-044).
        <div role="status" aria-label="Loading the trial and seats" className="grid gap-2">
          <Skeleton className="h-4 w-3/5 rounded" />
          <Skeleton className="h-4 w-2/5 rounded" />
          <Skeleton className="h-8 w-28 rounded-xs" />
        </div>
      ) : (
        <>
          <p className={cn("text-[13px]", limits.state === "read_only" ? "text-ac-error" : limits.state === "grace" ? "text-ac-warning" : "text-ac-fg")}>{planLine(limits)}</p>
          <p className="text-[13px] text-ac-fg-2">{seatsLine(limits)}</p>
          <div>
            <button type="button" className={buttonClass} onClick={() => setOpen(true)}>
              Change trial and seats
            </button>
          </div>
        </>
      )}
      {open && limits && (
        <LimitsDialog
          company={company}
          limits={limits}
          run={actions.setLimits}
          onClose={() => setOpen(false)}
          onDone={(l) => {
            setLimitsState(l);
            setOpen(false);
          }}
        />
      )}
    </section>
  );
}

function LimitsDialog({
  company,
  limits,
  run,
  onClose,
  onDone,
}: {
  company: Tenant;
  limits: TenantLimits;
  run: LimitsActions["setLimits"];
  onClose: () => void;
  onDone: (l: TenantLimits) => void;
}) {
  const [trial, setTrial] = useState(limits.trialEndsOn ?? suggestedEnd());
  const [seats, setSeats] = useState(limits.seatLimit == null ? "" : String(limits.seatLimit));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ seats?: string; reason?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const s = seats.trim();
    const n = s === "" ? null : Number(s);
    const next: typeof errors = {};
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 1_000_000)) next.seats = "Give a whole number from 1 to 1,000,000, or leave it blank for no limit.";
    if (!reason.trim()) next.reason = "Give a reason.";
    setErrors(next);
    if (next.seats || next.reason) {
      if (next.reason && !next.seats) reasonRef.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const out = await run(company.id, { trialEndsOn: trial || null, seatLimit: n, reason: reason.trim() });
    setBusy(false);
    if (out.kind === "ok") return onDone(out.limits);
    if (out.kind === "signed_out") return fullLoad("/platform/sign-in");
    setProblem(
      out.kind === "invalid"
        ? "Not saved. The trial can end at most ten years from today."
        : out.kind === "not_found"
          ? "This company no longer exists."
          : "Something went wrong. Nothing was changed; try again.",
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>{`Trial and seats for ${company.name}`}</DialogTitle>
        <DialogDescription>
          After the trial&apos;s last day the company has 14 days of grace, then becomes read-only until you extend or clear the trial. Clear the date when the company converts. Data is never deleted.
        </DialogDescription>
        <form noValidate onSubmit={submit} className="grid gap-4">
          <TextField label="Trial ends on" type="date" value={trial} onChange={(e) => setTrial(e.target.value)} disabled={busy} hint="Leave it blank for no trial." />
          <TextField
            label="Seat limit"
            inputMode="numeric"
            value={seats}
            onChange={(e) => setSeats(e.target.value)}
            disabled={busy}
            error={errors.seats}
            hint={`Employees on probation, active or on notice. ${limits.seatsUsed} now. Blank for no limit.`}
          />
          <div className="grid gap-1.5">
            <Label htmlFor={id} className="text-[13px] text-ac-fg">
              Reason
            </Label>
            <textarea
              ref={reasonRef}
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              disabled={busy}
              aria-invalid={errors.reason ? true : undefined}
              aria-describedby={`${id}-h${errors.reason ? ` ${id}-e` : ""}`}
              className={cn(inputClass, "h-auto py-2")}
            />
            <p id={`${id}-h`} className="text-[12px] text-ac-muted">
              Recorded in the platform audit log. Don&apos;t include anyone&apos;s name or contact details. {reason.length}/500
            </p>
            {errors.reason && (
              <p id={`${id}-e`} className="text-[12px] text-ac-error">
                {errors.reason}
              </p>
            )}
          </div>
          {problem && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
