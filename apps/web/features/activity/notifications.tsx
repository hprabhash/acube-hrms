"use client";
// Notifications (01-05; NOTIF-001, NOTIF-003): the header bell with the unread count, the
// inbox with an unread filter and mark-read, and the preferences. Security notifications are
// the only types sent today and are mandatory (design r1), so every preference is on and
// locked. Opening a notification goes to its screen, where the server checks again; nothing
// in a notification acts on its own.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, ShieldAlert } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { tdClass, thClass } from "@/features/employees/employees";
import { countUnread, listNotifications, listPreferences, markRead, type Notification } from "./activity-client";
import { safePath } from "@/features/dashboard/dashboard-logic";

// The titles of the security notification types (migration 00009's catalogue).
const TYPE_LABELS: Record<string, string> = {
  "security.approval_requested": "A security change needs approval",
  "security.approval_decided": "A security request was decided",
  "security.access_removed": "Access was removed from an account",
  "security.grant_removed_at_acceptance": "A role was not activated when an invitation was accepted",
  "security.action_refused": "A restricted security action was refused",
  "security.second_admin_update": "Second administrator request updated",
  "security.clearance_pending": "Recovery protection remains until the email is verified",
  "security.clearance_repeated": "Recovery clearance was started again",
  "security.clearance_completed": "Recovery protection was cleared",
  "security.clearance_restart_required": "Recovery clearance must restart",
  "security.suspension_requested": "A company suspension was requested",
};
export const typeLabel = (t: string) => TYPE_LABELS[t] ?? t;

/** "Just now", minutes or hours ago within a day, otherwise the date. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

// Sent when a notification is marked read, so the bell counts again.
const CHANGED = "acube:notifications-changed";
const announceChange = () => window.dispatchEvent(new Event(CHANGED));

export function NotificationBell({ api }: { api: ApiClient }) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    const count = () => void countUnread(api).then((r) => live && r.kind === "ok" && setUnread(r.data.unread));
    count();
    window.addEventListener(CHANGED, count);
    return () => {
      live = false;
      window.removeEventListener(CHANGED, count);
    };
  }, [api]);
  return (
    <Link
      href="/notifications"
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] border border-transparent text-ac-fg-2 outline-none transition-colors hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
    >
      <Bell aria-hidden="true" className="size-4" strokeWidth={1.75} />
      {/* The design's unread dot (Main.dc.html); the count is in the link's name. */}
      {unread > 0 && (
        <span
          data-unread-dot
          aria-hidden="true"
          className="absolute top-1.5 right-[7px] size-[7px] rounded-full bg-ac-primary shadow-[0_0_0_2px_var(--ac-card)]"
        />
      )}
    </Link>
  );
}

export function NotificationsPanel({ api, now }: { api: ApiClient; now?: Date }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [state, reload] = useLoad(() => listNotifications(api, { unreadOnly }), [api, unreadOnly]);
  const [more, setMore] = useState<{ items: Notification[]; cursor: string | null } | null>(null);
  const [readNow, setReadNow] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => setMore(null), [state]);

  async function loadMore(cursor: string) {
    const r = await listNotifications(api, { unreadOnly, cursor });
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    setMore((m) => ({ items: [...(m?.items ?? []), ...r.data.data], cursor: r.data.nextCursor }));
  }
  async function read(n: Notification) {
    setProblem(null);
    const r = await markRead(api, n.id);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    setReadNow((x) => ({ ...x, [n.id]: new Date().toISOString() }));
    announceChange();
    reload();
  }

  const items = state.kind === "ok" ? [...state.data.data, ...(more?.items ?? [])] : [];
  const cursor = state.kind === "ok" ? (more ? more.cursor : state.data.nextCursor) : null;
  return (
    <section aria-labelledby="inbox-title" className={cn(cardClass, "overflow-hidden")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-4 py-3">
        <h2 id="inbox-title" className="sr-only">
          Inbox
        </h2>
        <div role="group" aria-label="Show notifications" className="inline-flex gap-1">
          {[
            { value: false, label: "All" },
            { value: true, label: "Unread" },
          ].map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={unreadOnly === f.value}
              onClick={() => setUnreadOnly(f.value)}
              className={cn(
                "h-8 rounded-md px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                unreadOnly === f.value ? "bg-ac-primary font-semibold text-ac-primary-fg" : "text-ac-muted hover:text-ac-fg",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {problem && (
        <p role="alert" className="border-b border-ac-border px-4 py-2 text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      {state.kind === "loading" ? (
        <div className="p-4">
          <LoadingRows label="Loading notifications" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-4">
          <ErrorState message={failMessage(state)} onRetry={reload} />
        </div>
      ) : items.length === 0 ? (
        <div className="p-4">
          {unreadOnly ? (
            <EmptyState title="You're all caught up">Nothing unread.</EmptyState>
          ) : (
            <EmptyState title="No notifications yet">Approvals, decisions and security alerts appear here.</EmptyState>
          )}
        </div>
      ) : (
        <>
          <ul aria-label="Notifications" className="divide-y divide-ac-border">
            {items.map((n) => {
              const unread = !n.readAt && !readNow[n.id];
              return (
                <li key={n.id} className={cn("flex items-start gap-3 px-4 py-3.5", unread && "bg-ac-primary-soft/40")}>
                  <span aria-hidden="true" className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-ac-primary text-ac-primary-fg">
                    <ShieldAlert className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold break-words text-ac-fg">
                      {unread && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </p>
                    {n.body && <p className="text-[13px] break-words text-ac-muted">{n.body}</p>}
                    <p className="mt-0.5 text-[12px] text-ac-muted">
                      <time dateTime={n.createdAt}>{relativeTime(n.createdAt, now)}</time>
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    {unread && (
                      <button type="button" className={buttonClass} aria-label={`Mark read: ${n.title}`} onClick={() => void read(n)}>
                        Mark read
                      </button>
                    )}
                    {safePath(n.linkPath) && (
                      <Link href={safePath(n.linkPath)!} className={buttonClass} onClick={() => unread && void markRead(api, n.id).then(announceChange)}>
                        Open
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {cursor && (
            <div className="border-t border-ac-border px-4 py-3">
              <button type="button" className={buttonClass} onClick={() => void loadMore(cursor)}>
                Show more
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Preferences({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listPreferences(api), [api]);
  return (
    <section aria-labelledby="prefs-title" className={cn(cardClass, "overflow-hidden")}>
      <div className="border-b border-ac-border px-4 py-3">
        <h2 id="prefs-title" className="text-[15px] font-semibold text-ac-fg">
          Notification preferences
        </h2>
        <p className="text-[13px] text-ac-muted">Security alerts are required and can&apos;t be turned off. Email delivery arrives later.</p>
      </div>
      {state.kind === "loading" ? (
        <div className="p-4">
          <LoadingRows rows={2} label="Loading preferences" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-4">
          <ErrorState message={failMessage(state)} onRetry={reload} />
        </div>
      ) : (
        <table aria-label="Notification preferences" className="w-full text-[13px]">
          <thead className="bg-ac-muted-bg">
            <tr>
              <th scope="col" className={thClass}>
                Type
              </th>
              <th scope="col" className={cn(thClass, "text-center whitespace-nowrap")}>
                In app
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ac-border">
            {state.data.map((p) => {
              const label = typeLabel(p.notificationType);
              return (
                <tr key={`${p.notificationType}/${p.channel}`}>
                  <td className={tdClass}>
                    <span className="text-ac-fg">{label}</span>
                    {p.mandatory && <span className="ml-2 rounded border border-ac-border px-1.5 py-0.5 text-[11px] text-ac-muted">Required</span>}
                  </td>
                  <td className={cn(tdClass, "text-center")}>
                    <input type="checkbox" checked={p.enabled} disabled={p.mandatory} readOnly aria-label={`${label}, in app`} className="size-4 accent-ac-primary" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
