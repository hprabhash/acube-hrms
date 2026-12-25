"use client";
// Z-27f (owner decision D-14 (3)): HR's former-employee access, on the exit sheet's Full & final tab.
// Once the last working day has ended, HR invites the leaver at their personal email to read their
// own payslips, tax declaration, letters and settlement statement for the months the exit settings
// give; the access closes by itself, and HR may end it early. Sending again replaces the earlier
// invitation within the same window.
import { useId, useState, type FormEvent } from "react";
import type { ApiClient } from "@acube/api-client";
import { Send } from "lucide-react";
import { Busy, buttonClass, primaryClass, TextField } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { dateWords } from "@/features/payroll/settlement-logic";
import { endFormerAccess, grantFormerAccess, type Exit, type FormerAccess } from "./exits-client";

/** The access is offered from the day after the final last working day of a confirmed exit. */
export function formerAccessDue(exit: Exit, today: string): boolean {
  const confirmed = !["submitted", "accepted", "withdrawn", "cancelled"].includes(exit.status);
  return confirmed && !!exit.finalLastWorkingDay && today > exit.finalLastWorkingDay;
}

const REFUSALS: Record<string, string> = {
  email_taken: "This email belongs to another account. Ask the person for another one.",
  not_due: "Former-employee access is given after the last working day of a confirmed exit.",
  window_passed: "The months of former-employee access after the last working day have passed.",
  mailer_unavailable: "Email can't be sent yet. Ask an org admin to set up email sending.",
  not_open: "No former-employee access is open.",
};

function refusal(f: Fail): string {
  if (f.kind === "conflict" && f.code && REFUSALS[f.code]) return REFUSALS[f.code]!;
  if (f.kind === "invalid") return "Enter a valid email.";
  return failMessage(f);
}

/** A short date from an instant (endedAt), as the UTC date the API gave. */
const day = (iso: string) => dateWords(iso.slice(0, 10));

export function FormerAccessSection({ api, exit }: { api: ApiClient; exit: Exit }) {
  const id = useId();
  const [access, setAccess] = useState<FormerAccess | undefined>(exit.formerAccess);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return setError("Enter their personal email.");
    setBusy(true);
    const r = await grantFormerAccess(api, exit.id, email.trim());
    setBusy(false);
    if (r.kind === "ok") {
      setAccess(r.data);
      setEmail("");
      return setError(undefined);
    }
    if (r.kind === "signed_out") return goToSignIn();
    setError(refusal(r));
  }

  async function end() {
    setBusy(true);
    const r = await endFormerAccess(api, exit.id);
    setBusy(false);
    if (r.kind === "ok") return setAccess(r.data), setError(undefined);
    if (r.kind === "signed_out") return goToSignIn();
    setError(refusal(r));
  }

  const open = access?.open;
  return (
    <section aria-labelledby={id} className="grid gap-2 text-[13px]">
      <h3 id={id} className="text-[13px] font-semibold text-ac-fg">
        Former-employee access
      </h3>
      {open && access ? (
        <>
          <p className="text-ac-fg-2">
            {access.accepted ? `Signed in at ${access.email}.` : `Invited at ${access.email}; not signed in yet.`} {`Open to ${dateWords(access.lastDay)}.`}
          </p>
          <button type="button" className={buttonClass + " h-8 w-fit"} disabled={busy} onClick={end}>
            <Busy busy={busy} label="Ending access…">
              End access
            </Busy>
          </button>
          {error && (
            <p role="alert" className="text-[12px] text-ac-error">
              {error}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-ac-fg-2">
            {access?.endedAt
              ? `Ended on ${day(access.endedAt)}. `
              : access
                ? `Closed on ${dateWords(access.lastDay)}. `
                : "Their sign-in ended on their last working day. "}
            They can be invited at a personal email to read their payslips, tax declaration, letters and settlement statement, and nothing else.
          </p>
          <form onSubmit={send} noValidate className="flex flex-wrap items-end gap-2">
            <TextField
              label="Personal email"
              type="email"
              autoComplete="off"
              value={email}
              error={error}
              onChange={(e) => setEmail(e.target.value)}
              className="min-w-64"
            />
            <button type="submit" className={primaryClass + " h-8"} disabled={busy}>
              <Busy busy={busy} label="Sending the invitation…" icon={Send}>
                Send the invitation
              </Busy>
            </button>
          </form>
        </>
      )}
    </section>
  );
}
