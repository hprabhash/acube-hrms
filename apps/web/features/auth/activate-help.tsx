// How a new joiner activates their account. Activation is the invitation link HR sends
// (16-03-c1); invitations last 7 days (owner approval A12). The design's five-step wizard
// (Activate.dc.html: verify, password, details, bank and IDs, documents) needs onboarding
// self-service that is not built yet, so this page explains the real steps (IMP-074, KL-100).
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { FormTile, Notice } from "./form-parts";

const STEPS = [
  { title: "Open your invitation email", body: "Your HR team sends it to your email address." },
  { title: "Choose a password", body: "The link opens a page where you set the password for your ACUBE account." },
  { title: "You're signed in", body: "Next time, sign in with your email or employee ID and that password." },
];

export function ActivateHelp() {
  return (
    <div className="grid gap-[14px]">
      <div>
        <FormTile>
          <UserPlus size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Activate your account</h1>
        <p className="mt-[3px] text-[13px] text-ac-muted">New joiners activate from the invitation their HR team emails them.</p>
      </div>
      <ol aria-label="How to activate" className="m-0 grid list-none gap-2.5 p-0">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-[10px] border border-ac-border bg-ac-card p-3">
            <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-ac-primary-soft text-[12px] font-semibold text-ac-primary-soft-fg num">
              {i + 1}
            </span>
            <span className="grid gap-0.5">
              <span className="text-[13px] font-semibold text-ac-fg">{s.title}</span>
              <span className="text-[12.5px] leading-[18px] text-ac-muted">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
      <Notice tone="info" title="No email yet?" live={false}>
        The link works once and expires 7 days after it was sent. If it has expired or never arrived, ask your HR team to send a new
        invitation.
      </Notice>
      <Link href="/sign-in" data-submit="" className="inline-flex h-10 items-center justify-center rounded-lg bg-ac-primary text-[14px] font-semibold text-ac-primary-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        Go to sign in
      </Link>
    </div>
  );
}
