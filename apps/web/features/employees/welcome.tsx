"use client";
// Z-51f (KL-100; IMP-363): "Get ready for day one", the 2026-12-12 design's Activate wizard after
// the invitation. Its first two steps, confirming it is you and creating a password, are the
// invitation itself (16-03-c1), so they show as done. The other three use the self-service already
// built, under the same rules as My profile:
// - About you: contact details, changed by the person (audited);
// - Bank and IDs: a bank account or PAN goes to HR as a request (Z-41e; never written directly),
//   and Aadhaar's last 4 digits with consent (IMP-170);
// - Documents: the person's own uploads (my documents).
// Every step can be left for later; nothing here is required to sign in.
import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { DocumentsPanel } from "@/features/files/documents";
import { AadhaarCard } from "./aadhaar";
import { getMyProfile, type MyProfile } from "./employees-client";
import { BankChangeDrawer, ContactCard, PanChangeDialog } from "./profile-changes";

const STEPS = [
  { key: "verify", label: "Confirm it's you" },
  { key: "pass", label: "Create password" },
  { key: "about", label: "About you" },
  { key: "bank", label: "Bank and IDs" },
  { key: "docs", label: "Documents" },
] as const;
type Open = (typeof STEPS)[number]["key"];

export function WelcomeSteps({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state, reload] = useLoad(() => getMyProfile(api), [api]);
  const [step, setStep] = useState<Open>("about");
  const [saved, setSaved] = useState<{ data: MyProfile; etag?: string } | null>(null);
  const [drawer, setDrawer] = useState<"bank" | "pan" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your details" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const current = saved ?? { data: state.data, etag: state.etag };
  const employee = current.data.employee;
  if (!employee)
    return (
      <EmptyState title="You're all set">
        Your account is not linked to an employee record, so there is nothing to fill in here.{" "}
        <Link href="/" className="font-medium text-ac-link underline-offset-2 hover:underline">
          Go to my dashboard
        </Link>
      </EmptyState>
    );
  const at = STEPS.findIndex((s) => s.key === step);
  const first = employee.preferredName ?? employee.firstName;
  const go = (n: number) => {
    setMessage(null);
    setStep(STEPS[n]!.key);
  };

  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid gap-1">
        <p className="text-[12px] font-semibold tracking-[.14em] text-ac-muted uppercase">Welcome aboard</p>
        <h1 className="text-[24px] leading-8 font-bold text-ac-fg">{`Hi ${first}, let's get you ready for day one.`}</h1>
        <p className="max-w-[72ch] text-[13px] text-ac-muted">
          A few details HR needs before you start. You can stop at any step and finish later from My profile.
        </p>
      </div>
      <ol aria-label="Steps" className="m-0 flex list-none flex-wrap gap-2 p-0">
        {STEPS.map((s, i) => {
          const done = i < 2;
          return (
            <li
              key={s.key}
              aria-current={s.key === step ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px]",
                s.key === step ? "border-ac-primary bg-ac-primary-soft font-semibold text-ac-fg" : "border-ac-border text-ac-fg-2",
              )}
            >
              <span aria-hidden="true" className="grid size-5 place-items-center rounded-full bg-ac-hover text-[11px] font-semibold">
                {done ? <Check className="size-3" /> : i + 1}
              </span>
              {s.label}
              {done && <span className="sr-only">Done</span>}
            </li>
          );
        })}
      </ol>
      {message && (
        <p role="status" className="rounded-lg border border-ac-success/40 bg-ac-success-soft px-3 py-2 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      <section aria-labelledby="welcome-step-h" className="grid min-w-0 gap-4">
        <h2 id="welcome-step-h" className="text-[18px] font-semibold text-ac-fg">
          {`Step ${at + 1} of ${STEPS.length}: ${STEPS[at]!.label}`}
        </h2>
        {step === "about" && (
          <ContactCard
            api={api}
            profile={current.data}
            etag={current.etag}
            onSaved={(data, etag) => {
              setSaved({ data, etag });
              setMessage("Contact details saved.");
            }}
          />
        )}
        {step === "bank" && (
          <>
            <div className={cn(cardClass, "grid gap-3 px-5 py-4")}>
              <p className="m-0 text-[13px] text-ac-fg-2">
                Your salary account and PAN go to HR, who check them before payroll uses them. You'll see the request on My profile.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} onClick={() => setDrawer("bank")}>
                  Give your bank account
                </button>
                <button type="button" className={buttonClass} onClick={() => setDrawer("pan")}>
                  Give your PAN
                </button>
              </div>
            </div>
            <AadhaarCard api={api} scope={{ kind: "me" }} timeZone={timeZone} />
          </>
        )}
        {step === "docs" && <DocumentsPanel api={api} scope={{ kind: "me" }} canUpload timeZone={timeZone} />}
      </section>
      <div className="flex flex-wrap items-center gap-2 border-t border-ac-border pt-4">
        {at > 2 && (
          <button type="button" className={buttonClass} onClick={() => go(at - 1)}>
            Back
          </button>
        )}
        <Link href="/" className="text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
          Do this later
        </Link>
        <span className="flex-1" />
        {at < STEPS.length - 1 ? (
          <button type="button" className={primaryClass} onClick={() => go(at + 1)}>
            Next
          </button>
        ) : (
          <Link href="/" className={primaryClass}>
            Finish and go to my dashboard
          </Link>
        )}
      </div>
      {drawer === "bank" && <BankChangeDrawer api={api} onClose={() => setDrawer(null)} onDone={(t) => { setDrawer(null); setMessage(t); }} />}
      {drawer === "pan" && <PanChangeDialog api={api} onClose={() => setDrawer(null)} onDone={(t) => { setDrawer(null); setMessage(t); }} />}
    </div>
  );
}
