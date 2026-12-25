"use client";
// Settings › Notifications (IMP-136 point 8; Settings.dc.html L2153-2160, rows from L1180, save bar
// L1213). The company's email switch per category (off stops that category's emails for
// everyone; mandatory emails still go out), saved together from the sticky bar; and "Outgoing
// email" as it really is: "Console (demo)" when the demo prints emails to the server console, or
// "Not configured". Never "Connected": no email provider is connected (KL-28). The design's
// "In-app notifications" switch is not built (in-app is always on, IMP-135), nor its digest and
// reminder switches (no scheduled sends exist). All-branch organization.settings.manage only.
import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { getSettings, updateSettings, type EmailPreference, type NotificationSettings } from "./notifications-client";
import { CATEGORIES, notificationRefusal } from "./notifications-logic";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";

type OnMap = Record<string, boolean>;
const asMap = (s: NotificationSettings): OnMap => Object.fromEntries(s.categories.map((c) => [c.category, c.enabled]));

export function NotificationSettingsForm({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock shows before a save and makes the switches read-only.
  const lock = useAreaLock(api, "notifications");
  const [saved, setSaved] = useState<NotificationSettings | null>(null);
  const [on, setOn] = useState<OnMap>({});
  // Z-40e1 (D-30 (2)): the company's switch for scheduled report attachments.
  const [attach, setAttach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const descId = useId();

  // Each answer replaces what is saved and the switches. Copied while rendering (the answer last
  // copied is kept), so the form is drawn with it at once.
  const [from, setFrom] = useState<unknown>(null);
  if (state.kind === "ok" && from !== state) {
    setFrom(state);
    setSaved(state.data);
    setOn(asMap(state.data));
    setAttach(state.data.reportAttachments);
  }

  const changed = useMemo(() => (saved ? saved.categories.filter((c) => on[c.category] !== c.enabled).map((c) => ({ category: c.category, enabled: on[c.category]! })) : []), [saved, on]);
  const attachChanged = saved != null && attach !== saved.reportAttachments;
  const count = changed.length + (attachChanged ? 1 : 0);
  const dirty = count > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (state.kind === "loading" || (state.kind === "ok" && !saved)) return <LoadingRows rows={3} label="Loading notification settings" />;
  if (state.kind !== "ok") return <ErrorState message={notificationRefusal(state)} onRetry={reload} />;
  if (!saved) return null;

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await updateSettings(api, {
      ...(changed.length > 0 ? { categories: changed as EmailPreference[] } : {}),
      ...(attachChanged ? { reportAttachments: attach } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(notificationRefusal(r));
    setSaved(r.data);
    setOn(asMap(r.data));
    setAttach(r.data.reportAttachments);
    // The outcome is a toast (D-68); a refused save stays beside the form.
    toasts.success({ title: "Notification settings saved", description: "They apply to the next emails." });
  }

  const demo = saved.outgoingEmail.delivery === "console";
  return (
    <form
      noValidate
      className="grid content-start gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !busy && !lock) void save();
      }}
    >
      <AreaLockNote lock={lock} />
      <fieldset className={cn(cardClass, "min-w-0")} aria-describedby={descId}>
        <legend className="sr-only">Email by category</legend>
        <div className="grid gap-0.5 border-b border-ac-border px-5 py-4">
          <span aria-hidden="true" className="text-[15px] font-semibold text-ac-fg">
            Email by category
          </span>
          <span id={descId} className="text-[13px] text-ac-muted">
            Off stops that category&apos;s emails for everyone. Mandatory emails still go out, and in-app notifications are always on.
          </span>
        </div>
        <ul className="divide-y divide-ac-border">
          {CATEGORIES.map((c) => (
            <li key={c.id} className="flex items-center gap-4 px-5 py-3.5">
              <label htmlFor={`${descId}-${c.id}`} className="min-w-0 flex-1 cursor-pointer text-[13px] font-medium text-ac-fg">
                Email for {c.label}
              </label>
              <Switch id={`${descId}-${c.id}`} checked={on[c.id] ?? true} disabled={busy || !!lock} onCheckedChange={(v) => setOn((x) => ({ ...x, [c.id]: v }))} />
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset className={cn(cardClass, "min-w-0")}>
        <legend className="sr-only">Scheduled reports</legend>
        <div className="flex items-center gap-4 px-5 py-4">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <label htmlFor={`${descId}-attach`} className="cursor-pointer text-[13px] font-medium text-ac-fg">
              Attach files to scheduled report emails
            </label>
            <span className="text-[12px] text-ac-muted">
              Only for reports of counts, hours and rates, never of people or pay. Each file is made under the recipient&apos;s own access. Off, every scheduled report is a link.
            </span>
          </div>
          <Switch id={`${descId}-attach`} checked={attach} disabled={busy || !!lock} onCheckedChange={setAttach} />
        </div>
      </fieldset>
      <fieldset className={cn(cardClass, "min-w-0")}>
        <legend className="sr-only">Outgoing email</legend>
        <div className="flex flex-wrap items-center gap-4 px-5 py-4">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-ac-surface-2 text-ac-fg-2">
            <Mail className="size-4" strokeWidth={1.75} />
          </span>
          <div className="grid min-w-[200px] flex-1 gap-0.5">
            <span className="text-[13px] font-semibold text-ac-fg">Outgoing email</span>
            <span className="text-[12px] text-ac-muted">
              {demo
                ? "Emails are printed to the server console for the demo. No email provider is connected."
                : "No email is sent: email delivery isn't set up for this company. In-app notifications still arrive."}
            </span>
          </div>
          <span
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap",
              demo ? "bg-ac-info-soft text-ac-info" : "bg-ac-hover text-ac-fg-2",
            )}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {demo ? "Console (demo)" : "Not configured"}
          </span>
          <Link href="/admin/integrations/email-templates" className={cn(buttonClass, "h-8")}>
            Edit email templates
          </Link>
        </div>
      </fieldset>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-ac-border bg-ac-card px-4 py-3 shadow-xs">
        {/* The refusal sits in the sticky footer, by the button just pressed (UX-F-047). */}
        {problem && (
          <p role="alert" className="basis-full rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
            {problem}
          </p>
        )}
        <p className="mr-auto text-[12px] text-ac-muted">{dirty ? `${count} unsaved ${count === 1 ? "change" : "changes"}` : "Changes are audited as notification.settings_updated"}</p>
        <button type="button" className={buttonClass} disabled={!dirty || busy} onClick={() => (setOn(asMap(saved)), setAttach(saved.reportAttachments), setProblem(null))}>
          Discard
        </button>
        <button type="submit" className={primaryClass} disabled={!dirty || busy || !!lock}>
          <Busy busy={busy} label="Saving…">
            Save changes
          </Busy>
        </button>
      </div>
    </form>
  );
}
