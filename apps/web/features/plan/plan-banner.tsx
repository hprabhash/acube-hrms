// Z-50b (owner decision D-33; IMP-360): the company's trial and seat notices for those who see the
// organization's settings, on every page, as the two-step prompt is. Server-rendered from the plan.
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlanNotice } from "./plan-logic";

const TONE = {
  info: { box: "border-ac-info/40 bg-ac-info-soft", icon: "text-ac-info", Icon: Info },
  warning: { box: "border-ac-warning/40 bg-ac-warning-soft", icon: "text-ac-warning", Icon: TriangleAlert },
  error: { box: "border-ac-error/40 bg-ac-error-soft", icon: "text-ac-error", Icon: CircleAlert },
} as const;

export function PlanBanner({ notices }: { notices: readonly PlanNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="grid gap-2 px-4 pt-4 md:px-6">
      {notices.map((n) => {
        const t = TONE[n.tone];
        return (
          <section key={n.title} aria-label={n.title} className={cn("flex items-start gap-3 rounded-xl border px-4 py-3", t.box)}>
            <t.Icon size={18} strokeWidth={1.75} aria-hidden className={cn("mt-0.5 shrink-0", t.icon)} />
            <div className="grid min-w-0 gap-0.5">
              <h2 className="text-[14px] font-semibold text-ac-fg">{n.title}</h2>
              <p className="text-[13px] text-ac-fg-2">{n.detail}</p>
            </div>
          </section>
        );
      })}
    </div>
  );
}
