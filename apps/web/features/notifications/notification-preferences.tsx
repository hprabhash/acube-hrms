"use client";
// My profile › Notifications (NOTIF-003; IMP-136 point 8). The design links "Preferences" to the
// profile but draws no section there, so this is a project addition in the kit's table and switch:
// one row per category, in-app always on (locked), email per category saved at once; and one
// locked row for the mandatory emails (security alerts, sign-in invitations, password resets
// and exit decisions), which are sent whatever the choice. A refused save puts the switch back.
import { useEffect, useId, useState } from "react";
import { Lock } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { cardClass, ErrorState, LoadingRows } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { FlashMessage, type Flash } from "@/features/announcements/announcement-parts";
import { getPreferences, setEmailPreferences, type EmailPreference } from "./notifications-client";
import { CATEGORIES, categoryLabel, notificationRefusal, type Category } from "./notifications-logic";

const th = "px-4 py-2.5 text-left text-[12px] font-semibold text-ac-muted";
const td = "px-4 py-3 align-middle";

export function NotificationPreferences({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getPreferences(api), [api]);
  const [email, setEmail] = useState<Record<string, boolean> | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState<Category | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (state.kind === "ok") setEmail(Object.fromEntries(state.data.email.map((e) => [e.category, e.enabled])));
  }, [state]);

  async function toggle(category: Category, enabled: boolean) {
    setFlash(null);
    setProblem(null);
    setSaving(category);
    setEmail((x) => ({ ...x, [category]: enabled }));
    const r = await setEmailPreferences(api, [{ category, enabled } as EmailPreference]);
    setSaving(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setEmail((x) => ({ ...x, [category]: !enabled }));
      return setProblem(notificationRefusal(r));
    }
    setEmail(Object.fromEntries(r.data.email.map((e) => [e.category, e.enabled])));
    setFlash({ title: `${categoryLabel(category)} emails turned ${enabled ? "on" : "off"}` });
  }

  return (
    <section aria-labelledby={titleId} className={cn(cardClass, "min-w-0 overflow-hidden")}>
      <div className="grid gap-0.5 border-b border-ac-border px-5 py-4">
        <h2 id={titleId} className="text-[15px] font-semibold text-ac-fg">
          Notifications
        </h2>
        <p className="text-[13px] text-ac-muted">
          In-app notifications are always on. Choose which categories also come by email, to your sign-in address, where your company has set up email delivery.
        </p>
      </div>
      {(flash || problem) && (
        <div className="border-b border-ac-border px-5 py-3">
          {flash && <FlashMessage flash={flash} />}
          {problem && (
            <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              {problem}
            </p>
          )}
        </div>
      )}
      {state.kind === "loading" || (state.kind === "ok" && !email) ? (
        <div className="p-5">
          <LoadingRows rows={3} label="Loading preferences" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={notificationRefusal(state)} onRetry={reload} />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Notification preferences" className="w-full min-w-[420px] text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={th}>
                  Category
                </th>
                <th scope="col" className={cn(th, "w-24 text-center")}>
                  In app
                </th>
                <th scope="col" className={cn(th, "w-24 text-center")}>
                  Email
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {CATEGORIES.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className={cn(td, "text-left font-medium text-ac-fg")}>
                    {c.label}
                  </th>
                  <td className={cn(td, "text-center")}>
                    <Switch checked disabled aria-label={`${c.label}, in app`} />
                  </td>
                  <td className={cn(td, "text-center")}>
                    <Switch
                      checked={email?.[c.id] ?? true}
                      disabled={saving === c.id}
                      aria-label={`${c.label}, email`}
                      onCheckedChange={(v) => void toggle(c.id, v)}
                    />
                  </td>
                </tr>
              ))}
              <tr>
                <th scope="row" className={cn(td, "text-left font-medium text-ac-fg")}>
                  Security and sign-in
                  <span className="ml-2 inline-flex items-center gap-1 rounded border border-ac-border px-1.5 py-0.5 text-[11px] font-medium text-ac-muted">
                    <Lock aria-hidden="true" className="size-3" />
                    Required
                  </span>
                  <span className="mt-0.5 block text-[12px] font-normal text-ac-muted">Security alerts, invitations, password resets and exit decisions are always sent.</span>
                </th>
                <td className={cn(td, "text-center")}>
                  <Switch checked disabled aria-label="Security and sign-in, in app" />
                </td>
                <td className={cn(td, "text-center")}>
                  <Switch checked disabled aria-label="Security and sign-in, email" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
