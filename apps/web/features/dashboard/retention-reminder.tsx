"use client";
// Z-42 (owner decision D-19): while no data retention period is set, the dashboard reminds whoever
// holds the organization settings to review data retention with the legal adviser. Keeping
// everything is the safe default, so this is a reminder, never a warning; it says nothing once any
// period is set, and nothing to anyone else (the API checks the settings permission again).
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CalendarClock } from "lucide-react";
import { cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { getRetention } from "@/features/privacy/privacy-client";

/** onSettled: called once the answer is in (or at once when not shown), so the dashboard can show
 * the reminder together with the rows it sits among rather than move them (NFR-04a). */
export function RetentionReminder({ api, show, onSettled }: { api: ApiClient; show: boolean; onSettled?: () => void }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (!show) {
      onSettled?.();
      return;
    }
    let live = true;
    void getRetention(api).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setDue(r.data.categories.every((c) => c.kind !== "setting" || c.months == null));
      onSettled?.();
    });
    return () => {
      live = false;
    };
  }, [api, show, onSettled]);
  if (!show || !due) return null;
  return (
    <section aria-labelledby="retention-reminder-h" className={cn(cardClass, "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3")}>
      <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-ac-muted" />
      <div className="flex min-w-0 flex-[1_1_240px] flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 id="retention-reminder-h" className="text-[13px] font-semibold text-ac-fg">
          No data retention period is set
        </h2>
        <p className="text-[12px] text-ac-muted">
          Everything is kept until you set one. Review the periods with the legal adviser.
        </p>
      </div>
      <Link href="/admin/settings/retention" className="text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
        Review data retention
      </Link>
    </section>
  );
}
