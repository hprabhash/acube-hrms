"use client";
// Notifications (01-05; NOTIF-001; IMP-136 point 7; Notifications.dc.html L1068-1112): the header
// with "Preferences" and "Mark all as read", one card with the filter tabs (the design's All,
// Unread, Approvals, Payroll and System, plus Announcements and Help desk, which fit the wrapping
// tab bar), the rows grouped Today, Yesterday and Earlier in the company's time zone, each with
// its time, its call to action (which also marks it read) and "Mark as read" while unread. Paged
// with "Show more" (the design draws one page). Opening a notification goes to its screen, where
// the server checks again; a link that would leave the site is never offered.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Bell, Book, Calendar, Check, CircleCheckBig, ClipboardList, Clock, IndianRupee, Laptop, LifeBuoy, Megaphone, ShieldCheck, SlidersHorizontal, Star, User, type LucideIcon } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, ErrorState, PageHeader } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { safePath } from "@/features/dashboard/dashboard-logic";
import { announceChange, CHANGED, countUnread, listNotifications, markAllRead, markRead, type Notification, type UnreadCount } from "./notifications-client";
import { categoryLabel, ctaLabel, groupByDay, markedMessage, notificationRefusal, subjectIcon, TABS, todayIn, whenLabel, type Category, type SubjectIcon, type Tab } from "./notifications-logic";

// Tones per category (L2039): approvals primary-soft, payroll success-soft, system surface-2;
// announcements and help desk take the kit's warning and info tones.
const TONE: Record<string, { icon: LucideIcon; cls: string }> = {
  approvals: { icon: CircleCheckBig, cls: "bg-ac-primary-soft text-ac-primary-soft-fg" },
  payroll: { icon: IndianRupee, cls: "bg-ac-success-soft text-ac-success" },
  system: { icon: Bell, cls: "bg-ac-surface-2 text-ac-fg-2" },
  announcements: { icon: Megaphone, cls: "bg-ac-warning-soft text-ac-warning" },
  helpdesk: { icon: LifeBuoy, cls: "bg-ac-info-soft text-ac-info" },
};

// The design's subject icons (UX-A-041); the tone stays the category's.
const SUBJECT: Record<SubjectIcon, LucideIcon> = {
  sheet: ClipboardList,
  cal: Calendar,
  clock: Clock,
  laptop: Laptop,
  book: Book,
  rupee: IndianRupee,
  approve: CircleCheckBig,
  shield: ShieldCheck,
  star: Star,
  user: User,
};

const isCategory = (t: Tab): t is Category => t !== "all" && t !== "unread";

export function NotificationsPage({ api, timeZone, now }: { api: ApiClient; timeZone: string; now?: Date }) {
  const [tab, setTab] = useState<Tab>("all");
  const query = { unreadOnly: tab === "unread", category: isCategory(tab) ? tab : undefined };
  const [state, reload] = useLoad(() => listNotifications(api, query), [api, tab]);
  const [more, setMore] = useState<{ items: Notification[]; cursor: string | null } | null>(null);
  const [readNow, setReadNow] = useState<Record<string, true>>({});
  // The count read: undefined until its first answer, null if that could not be read.
  const [count, setCount] = useState<UnreadCount | null | undefined>(undefined);
  const unread = count?.unread ?? null;
  const [busy, setBusy] = useState(false);
  const today = todayIn(timeZone, now);
  const tabsId = useId();
  const [loadingMore, setLoadingMore] = useState(false);
  const paging = useRef(false);
  const shownTab = useRef(tab);
  useEffect(() => {
    shownTab.current = tab;
  }, [tab]);

  // A new answer starts the list again, without the pages added to the last one. Reset while
  // rendering (the answer last shown is kept), so old pages are never drawn under a new answer.
  const [shown, setShown] = useState<unknown>(state);
  if (shown !== state) {
    setShown(state);
    setMore(null);
  }
  useEffect(() => {
    let live = true;
    // A count that cannot be read keeps the last one read.
    const read = () => void countUnread(api).then((r) => live && setCount((c) => (r.kind === "ok" ? r.data : (c ?? null))));
    read();
    window.addEventListener(CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(CHANGED, read);
    };
  }, [api]);

  const items = state.kind === "ok" ? [...state.data.data, ...(more?.items ?? [])] : [];
  const cursor = state.kind === "ok" ? (more ? more.cursor : state.data.nextCursor) : null;
  const isUnread = (n: Notification) => !n.readAt && !readNow[n.id];
  // The visible rows count too, so a failed count read never hides the action (Codex Medium).
  const anyUnread = items.some(isUnread) || (isCategory(tab) ? cursor !== null : (unread ?? 0) > 0);

  // One page at a time, and a page for a tab no longer shown is dropped (Codex Medium).
  async function loadMore(at: string) {
    if (paging.current) return;
    paging.current = true;
    setLoadingMore(true);
    const forTab = tab;
    const r = await listNotifications(api, { ...query, cursor: at });
    paging.current = false;
    setLoadingMore(false);
    if (shownTab.current !== forTab) return;
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't show more", description: notificationRefusal(r) });
    setMore((m) => ({ items: [...(m?.items ?? []), ...r.data.data], cursor: r.data.nextCursor }));
  }

  // Outcomes are toasts (D-68). Mark all as read has no Undo: the client has no way to mark unread.
  async function read(n: Notification) {
    setReadNow((x) => ({ ...x, [n.id]: true }));
    const r = await markRead(api, n.id);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setReadNow(({ [n.id]: _, ...rest }) => rest);
      return void toasts.error({ title: "Couldn't mark it as read", description: notificationRefusal(r) });
    }
    announceChange();
  }

  async function readAll() {
    setBusy(true);
    const r = await markAllRead(api, isCategory(tab) ? tab : undefined);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't mark all as read", description: notificationRefusal(r) });
    toasts.success({ title: markedMessage(r.data.marked) });
    setReadNow((x) => ({ ...x, ...Object.fromEntries(items.map((n) => [n.id, true])) }));
    announceChange();
    reload();
  }

  return (
    <div className="grid content-start gap-5">
      <PageHeader
        title="Notifications"
        description="Updates about your requests, approvals, payroll and the system."
        actions={
          <>
            <Link href="/me/profile/notifications" className={cn(buttonClass, "h-8 rounded-md")}>
              <SlidersHorizontal aria-hidden="true" className="size-4" strokeWidth={1.75} />
              Preferences
            </Link>
            <button
              type="button"
              className={cn(buttonClass, "h-8 rounded-md")}
              disabled={!anyUnread || busy}
              aria-busy={busy || undefined}
              aria-label={isCategory(tab) ? `Mark all as read in ${categoryLabel(tab)}` : undefined}
              onClick={() => void readAll()}
            >
              <Check aria-hidden="true" className="size-4" strokeWidth={1.75} />
              Mark all as read
            </button>
          </>
        }
      />
      <section aria-label="Notifications" className={cn(cardClass, "overflow-hidden shadow-xs")}>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-ac-border px-4 py-3">
          <FilterTabs id={tabsId} tab={tab} unread={unread} byCategory={count?.byCategory} counting={count === undefined} onPick={(t) => setTab(t)} />
        </div>
        <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
          {state.kind === "loading" ? (
            <div role="status" aria-label="Loading notifications" className="grid gap-px">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex gap-3.5 border-t border-ac-border px-5 py-3.5 first:border-t-0">
                  <Skeleton className="size-[34px] rounded-lg bg-ac-hover" />
                  <div className="grid flex-1 gap-2">
                    <Skeleton className="h-3.5 w-2/3 bg-ac-hover" />
                    <Skeleton className="h-3 w-1/3 bg-ac-hover" />
                  </div>
                </div>
              ))}
            </div>
          ) : state.kind !== "ok" ? (
            <div className="p-4">
              <ErrorState message={notificationRefusal(state)} onRetry={reload} />
            </div>
          ) : items.length === 0 ? (
            <div className="px-4 py-12 text-center text-ac-muted">
              <p className="text-[13px] font-semibold text-ac-fg">You&apos;re all caught up</p>
              <p className="mt-0.5 text-[12px]">New notifications will appear here.</p>
            </div>
          ) : (
            <>
              {groupByDay(items, today, timeZone).map((g) => (
                <Group key={g.label} label={g.label}>
                  {g.items.map((n) => (
                    <Row key={n.id} n={n} unread={isUnread(n)} when={whenLabel(n.createdAt, today, timeZone)} onRead={() => void read(n)} />
                  ))}
                </Group>
              ))}
              {cursor && (
                <div className="border-t border-ac-border px-5 py-3">
                  <button type="button" className={cn(buttonClass, "h-8")} disabled={loadingMore} aria-busy={loadingMore || undefined} onClick={() => void loadMore(cursor)}>
                    <Busy busy={loadingMore} label="Loading…">
                      Show more
                    </Busy>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

/**
 * The design's tablist (L1084-1088): roving focus, arrows, Home and End; a tab is chosen on focus.
 * UX-A-042: the design draws a figure on every tab, each the number of notifications in it. The
 * API counts the unread ones, in all and per category, and gives no totals, so a category tab
 * shows its unread figure when the count read gives it, with the unread dot of the rows beside it
 * and "unread" in its name, and All shows none. The figures' place is kept while the first count
 * is read, so the tabs do not move when it arrives.
 */
function FilterTabs({
  id,
  tab,
  unread,
  byCategory,
  counting,
  onPick,
}: {
  id: string;
  tab: Tab;
  unread: number | null;
  /** The unread notifications of each category; left out by an API that does not count them. */
  byCategory?: UnreadCount["byCategory"];
  /** The first count read has not answered yet. */
  counting: boolean;
  onPick: (t: Tab) => void;
}) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  function onKey(e: KeyboardEvent) {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === "ArrowRight" ? (at + 1) % TABS.length : e.key === "ArrowLeft" ? (at - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    const next = TABS[to]!.id;
    onPick(next);
    refs.current[next]?.focus();
  }
  return (
    <div role="tablist" aria-label="Filter" className="flex flex-wrap gap-1" onKeyDown={onKey}>
      {TABS.map((t) => {
        const on = t.id === tab;
        const mine = isCategory(t.id) ? byCategory?.[t.id] : undefined;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            id={`${id}-${t.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${id}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(t.id)}
            className={cn(
              "inline-flex h-[30px] items-center gap-1.5 rounded-md border px-2.5 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "border-ac-border-strong font-semibold text-ac-fg" : "border-transparent font-medium text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
            )}
          >
            {t.label}
            {t.id === "unread" && unread !== null && <span className="text-[11px] text-ac-muted tabular-nums">{unread}</span>}
            {mine !== undefined ? (
              <>
                <span aria-hidden="true" data-unread="" className="inline-flex min-w-4 items-center gap-1 text-[11px] text-ac-muted tabular-nums">
                  <span className={cn("size-[5px] shrink-0 rounded-full bg-ac-primary", mine === 0 && "invisible")} />
                  {mine}
                </span>
                <span className="sr-only">{`, ${mine} unread`}</span>
              </>
            ) : (
              counting && isCategory(t.id) && <span aria-hidden="true" data-unread-space="" className="min-w-4" />
            )}
          </button>
        );
      })}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div>
      <div id={id} className="px-5 pt-2.5 pb-1.5 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
        {label}
      </div>
      <ul aria-labelledby={id} className="m-0 list-none p-0">
        {children}
      </ul>
    </div>
  );
}

function Row({ n, unread, when, onRead }: { n: Notification; unread: boolean; when: string; onRead: () => void }) {
  const tone = TONE[n.category] ?? TONE.system!;
  const subject = subjectIcon(n.linkPath);
  const Icon = subject ? SUBJECT[subject] : tone.icon;
  const href = safePath(n.linkPath);
  return (
    <li className={cn("flex items-start gap-3.5 border-t border-ac-border px-5 py-3.5", unread && "bg-ac-surface-2")}>
      <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-lg", tone.cls)}>
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cn("min-w-0 text-[13px] break-words text-ac-fg", unread ? "font-semibold" : "font-medium")}>{n.title}</span>
          {unread && (
            <span className="relative size-[7px] shrink-0 rounded-full bg-ac-primary">
              <span className="sr-only">Unread</span>
            </span>
          )}
        </div>
        {n.body && <p className="mt-0.5 text-[13px] break-words text-ac-fg-2">{n.body}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-ac-muted">
          <time dateTime={n.createdAt} className="tabular-nums">
            {when}
          </time>
          {href && (
            <Link
              href={href}
              onClick={() => unread && onRead()}
              className="rounded-sm font-semibold text-ac-link no-underline outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
            >
              {ctaLabel(href)}
            </Link>
          )}
          {unread && (
            <button
              type="button"
              aria-label={`Mark as read: ${n.title}`}
              onClick={onRead}
              className="h-6 rounded px-2 text-[12px] text-ac-muted outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
            >
              Mark as read
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
