// Z-13 (KL-68): on every page, a privileged person without two-step is asked to set it up.
// Their roles give them no permission until the session is two-step verified (11.5), so the
// prompt says why the features are missing.
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { primaryClass } from "@/components/app/classes";

export function TwoStepPrompt({ required, enabled }: { required: boolean; enabled: boolean }) {
  if (!required || enabled) return null;
  return (
    <section
      aria-labelledby="two-step-prompt-h"
      className="mx-4 mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-ac-warning/40 bg-ac-warning-soft px-4 py-3 md:mx-6"
    >
      <ShieldAlert size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-ac-warning" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 id="two-step-prompt-h" className="text-[14px] font-semibold text-ac-fg">
          Set up two-step verification
        </h2>
        <p className="text-[13px] text-ac-fg-2">Your role needs it before you can use administrator, HR or payroll features.</p>
      </div>
      <Link href="/setup/two-step" className={primaryClass}>
        Set it up now
      </Link>
    </section>
  );
}
