"use client";

// D-52 part 2 (IMP-394): in a company's sheet, the platform team turns the company's IP allow-list
// off with a reason. This is the recovery for a company whose org admins are all outside the list.
// The platform never sees the ranges, and learns only whether the list was on. The ranges are kept,
// and the company's audit log shows the switch-off with the reason.
import { fullLoad } from "@/lib/full-load";
import { useId, useState, type FormEvent } from "react";
import { Network } from "lucide-react";
import { buttonClass, Busy, dangerClass, inputClass } from "@/components/app/kit";
import { Label } from "@/components/ui/label";
import type { NetworkOffResult } from "./platform-client";

const PROBLEM: Partial<Record<NetworkOffResult["kind"], string>> = {
  not_enabled: "The company's IP allow-list is already off. Nothing changed.",
  invalid: "Give a reason of 3 to 500 characters.",
  not_found: "This company no longer exists.",
};

export function NetworkRecovery({ companyName, run }: { companyName: string; run: (reason: string) => Promise<NetworkOffResult> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const reasonId = useId();
  const trimmed = reason.trim();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (trimmed.length < 3 || busy) return;
    setBusy(true);
    setProblem(null);
    const out = await run(trimmed);
    setBusy(false);
    if (out.kind === "ok") {
      setDone(true);
      setOpen(false);
      setReason("");
      return;
    }
    if (out.kind === "signed_out") return fullLoad("/platform/sign-in");
    setProblem(PROBLEM[out.kind] ?? "Something went wrong. Try again.");
  }

  return (
    <div className="grid gap-2 rounded-lg border border-ac-border p-3">
      <p className="text-[13px] font-semibold text-ac-fg">Network access recovery</p>
      <p className="text-[12px] text-ac-muted">
        If the company&apos;s org admins can no longer sign in from any address on its IP allow-list, turn the list off. The ranges are kept, and the company&apos;s audit log
        records the reason.
      </p>
      {done && (
        <p role="status" className="text-[12px] text-ac-fg-2">
          The IP allow-list is off. People can sign in from any network until an org admin turns it on again.
        </p>
      )}
      {!open ? (
        <div>
          <button type="button" className={buttonClass} onClick={() => (setOpen(true), setDone(false), setProblem(null))}>
            <Network aria-hidden="true" className="size-4" />
            Turn off IP allow-list
          </button>
        </div>
      ) : (
        <form className="grid gap-2" onSubmit={submit}>
          <Label htmlFor={reasonId}>Reason</Label>
          <textarea
            id={reasonId}
            className={`${inputClass} min-h-[72px] py-2`}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${reasonId}-hint`}
          />
          <p id={`${reasonId}-hint`} className="text-[12px] text-ac-muted">
            For example, the company asked after moving office. 3 to 500 characters.
          </p>
          {problem && (
            <p role="alert" className="text-[12px] text-ac-danger">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={dangerClass} disabled={busy || trimmed.length < 3}>
              <Busy busy={busy} label="Turning off…">
                Turn off for {companyName}
              </Busy>
            </button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => (setOpen(false), setReason(""), setProblem(null))}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
