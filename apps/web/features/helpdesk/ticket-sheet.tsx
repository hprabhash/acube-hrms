"use client";
// A ticket's record sheet (Tickets.dc.html L1440-1595, sheetVals L2323-2330): the head with the
// subject, status and "{category} • {priority} priority • Updated", the actions, the tabs and
// previous/next with Alt+↑/↓. From GET /tickets/{id}. The actions are the ones the API says the
// caller may do now (IMP-117 point 3): a requester replies, closes and reopens; a handler takes
// the ticket, asks the requester, replies, resolves and reopens. "Add a reply", "Ask requester"
// and "Resolve" open a message dialog (IMP-118 point 9). Project additions: the ticket number in
// the meta line, a Conversation tab with the thread, the question to answer instead of the
// design's fixed sentence, the reopen window, and the history under the design's three steps.
// The confirmations say who gets a notification (IMP-135: a handler's reply or question goes to the
// requester; the requester's reply to the assignee, else the team).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, LifeBuoy, Mail, Pause, Star, StickyNote, Undo2, User, X } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { useFocusAfter } from "@/components/app/focus-after";
import { buttonClass, ErrorState, FormDialog, inputClass, LoadingRows, primaryClass, TabCount, TabIcon, tabClass, tabStripClass } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toastFlash, Problem, type Flash } from "@/features/announcements/announcement-parts";
import { toasts } from "@/components/app/toast";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import {
  addTicketNote,
  askRequester,
  assignTicket,
  closeTicket,
  getTicket,
  rateTicket,
  reopenTicket,
  replyToTicket,
  resolveTicket,
  type TicketAction,
  type TicketDetail,
  type TicketMessage,
} from "./helpdesk-client";
import { TicketAttachments } from "./ticket-attachments";
import { FileQueue, sendQueue, TICKET_FILE_LIMIT, useFileQueue } from "./file-queue";
import {
  activityWords,
  CATEGORY_WORDS,
  firstName,
  isActive,
  messageError,
  PRIORITY,
  progressSteps,
  slaWords,
  statusWords,
  ticketRefusal,
  updatedWords,
  whenWords,
  type MessageKind,
  type Step,
  type Viewer,
} from "./helpdesk-logic";
import { SOFT, type Neighbour } from "./helpdesk-parts";

/** The sheet's status badge (L1450): 20px, rectangular, no dot. */
function SheetBadge({ status, viewer }: { status: TicketDetail["ticket"]["status"]; viewer: Viewer }) {
  const [label, tone] = statusWords(status, viewer);
  return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-[4px] px-1.5 text-[11.5px] font-semibold whitespace-nowrap", SOFT[tone])}>{label}</span>;
}

/** Who is told of a reply or a question (IMP-135; helpdesk.go AddTicketMessage, AskRequester). */
const toldOf = (viewer: Viewer, requester: string) => (viewer === "requester" ? "The help desk gets a notification." : `${firstName(requester)} gets a notification.`);

// ---- Steps (stepsSec L2254-2255, L2330; marks as the kit: done tick, now pause, todo dashed) ----

const STEP_WORD: Record<Step["state"], string> = { done: "done", current: "in progress", todo: "to do" };

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol aria-label="Progress" className="grid gap-1">
      {steps.map((s) => (
        <li key={s.label} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2", s.state === "current" && "bg-ac-surface-2")}>
          <span
            aria-hidden="true"
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-full",
              s.state === "done" ? "bg-ac-success-soft text-ac-success" : s.state === "current" ? "bg-ac-warning-soft text-ac-warning" : "border border-dashed border-ac-border-strong",
            )}
          >
            {s.state === "done" ? <Check className="size-3.5" strokeWidth={2.5} /> : s.state === "current" ? <Pause className="size-3" strokeWidth={2.5} /> : null}
          </span>
          <span className="grid min-w-0">
            <span className={cn("text-[13px] font-semibold break-words", s.state === "todo" ? "text-ac-muted" : "text-ac-fg")}>
              {s.label}
              <span className="sr-only">{`, ${STEP_WORD[s.state]}`}</span>
            </span>
            {s.sub && <span className="text-[12px] text-ac-muted">{s.sub}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className="break-words whitespace-pre-wrap text-ac-fg">{v}</dd>
    </div>
  );
}

// Z-44a (IMP-357): an internal note shows to handlers only; the API never sends it to the requester.
const KIND_WORD: Record<TicketMessage["kind"], string> = { reply: "Reply", question: "Question", resolution: "Resolution note", note: "Internal note" };
const KIND_TONE: Record<Exclude<TicketMessage["kind"], "reply">, string> = {
  question: "bg-ac-warning-soft text-ac-warning",
  resolution: "bg-ac-success-soft text-ac-success",
  note: "bg-ac-primary-soft text-ac-primary-soft-fg",
};

function Thread({ messages, timeZone }: { messages: readonly TicketMessage[]; timeZone: string }) {
  if (!messages.length) return <p className="text-[13px] text-ac-muted">No messages yet. Replies, questions and resolution notes show here.</p>;
  return (
    <ol className="grid gap-2.5">
      {messages.map((m) => (
        <li key={m.id}>
          <article aria-label={`${m.author.name} · ${KIND_WORD[m.kind]}`} className={cn("grid gap-1.5 rounded-[10px] border border-ac-border px-3.5 py-3", m.fromRequester ? "bg-ac-card" : "bg-ac-surface-2")}>
            <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
              <b className="text-[13px] font-semibold text-ac-fg">{m.author.name}</b>
              {m.kind !== "reply" && (
                <span className={cn("inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold", KIND_TONE[m.kind])}>{KIND_WORD[m.kind]}</span>
              )}
              <span className="ml-auto text-ac-muted tabular-nums">{whenWords(m.createdAt, timeZone)}</span>
            </header>
            <p className="text-[13px] break-words whitespace-pre-wrap text-ac-fg-2">{m.body}</p>
          </article>
        </li>
      ))}
    </ol>
  );
}

// ---- The sheet ----

type Tab = "details" | "conversation" | "activity";
type Modal = MessageKind | "rate" | null;

/** The buttons in the design's order for each side (L2324-2327). */
// Z-44a (IMP-357): "note" for handlers and "rate" for the requester, when the API offers them.
const ORDER: Record<Viewer, TicketAction[]> = { requester: ["reply", "rate", "close", "reopen"], handler: ["assign", "ask", "reply", "note", "resolve", "reopen"] };

/** The verb of an action, for a late refusal's toast ("Couldn't resolve HD-2026-0010"). */
const LATE_VERB: Record<TicketAction, string> = {
  assign: "assign",
  ask: "send the question on",
  reply: "send the reply on",
  resolve: "resolve",
  close: "close",
  reopen: "reopen",
  note: "add the note to",
  rate: "rate",
  attach: "attach the file to",
};

export function TicketSheet({
  api,
  id,
  timeZone,
  position,
  onMove,
  onClose,
  onChanged,
  onGoTo,
  putFetch,
}: {
  api: ApiClient;
  id: string;
  timeZone: string;
  position: { index: number; total: number; prev?: Neighbour; next?: Neighbour };
  onMove: (by: -1 | 1) => void;
  /** Opens a ticket of the list by id: the Open action of a late refusal's toast (D-74). */
  onGoTo?: (id: string) => void;
  onClose: () => void;
  /** The ticket changed: reload the list. */
  onChanged: () => void;
  /** For tests: the PUT of an attachment to its signed URL. */
  putFetch?: typeof fetch;
}) {
  const [state, reload] = useLoad(() => getTicket(api, id), [api, id]);
  // A change's answer shows at once; the reload follows.
  const [fresh, setFresh] = useState<{ of: unknown; data: TicketDetail } | null>(null);
  const loaded = fresh && fresh.of === state ? fresh.data : state.kind === "ok" ? state.data : null;
  // The sheet stays mounted on Previous and Next, and a load keeps its last answer until the new
  // one arrives. A ticket that is not this id's is not shown, so the ticket just left and its
  // actions are never drawn in the place of the one being opened.
  const d = loaded && loaded.ticket.id === id ? loaded : null;
  const [tab, setTab] = useState<Tab>("details");
  const [busy, setBusy] = useState<TicketAction | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const tabsId = useId();

  // Moving to another ticket starts on its details, with nothing said yet.
  useEffect(() => {
    setTab("details");
    setProblem(null);
  }, [id]);

  // An action can remove its own button ("Assign to me", "Close ticket", "Resolve"), so focus is
  // placed again once the answer is drawn: the same button if it is still there, else the first
  // action, else the title. The outcome is said by the status message or the alert.
  const focusAfter = useFocusAfter();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const refocus = (a: TicketAction) =>
    focusAfter(() => [actionsRef.current?.querySelector<HTMLElement>(`[data-act="${a}"]`), actionsRef.current?.querySelector<HTMLElement>("button"), titleRef.current]);

  // The ticket now open, for an action's answer that arrives after Previous or Next.
  const openId = useRef(id);
  useEffect(() => {
    openId.current = id;
  }, [id]);

  function done(a: TicketAction, next: TicketDetail, said: Flash) {
    // The sheet moved to another ticket while the action ran: the answer is said and the list is
    // read again, but the ticket now open keeps its own load and focus. Reading again from here
    // would read the ticket just left, and the sheet would wait on it for good.
    if (next.ticket.id !== openId.current) {
      toastFlash(said);
      onChanged();
      return;
    }
    setFresh({ of: state, data: next });
    setProblem(null);
    toastFlash(said);
    refocus(a);
    reload();
    onChanged();
  }

  async function run(a: TicketAction, act: () => Promise<Result<TicketDetail>>, said: (n: TicketDetail) => Flash) {
    const started = d?.ticket;
    setBusy(a);
    setProblem(null);
    const r = await act();
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    // D-74: refused after the sheet moved on: the refusal is about the ticket left, so it is said in
    // a toast that names it, with Open back to it, not in the pane of the ticket now open.
    if (r.kind !== "ok" && started && started.id !== openId.current) {
      toasts.error({
        title: `Couldn't ${LATE_VERB[a]} ${started.number}`,
        description: ticketRefusal(r),
        ...(onGoTo ? { actions: [{ label: "Open", onClick: () => onGoTo(started.id) }] } : {}),
      });
      return;
    }
    if (r.kind !== "ok") {
      refocus(a);
      return setProblem(ticketRefusal(r));
    }
    done(a, r.data, said(r.data));
  }

  function keys(e: KeyboardEvent) {
    if (!e.altKey) return;
    if (e.key === "ArrowUp" && position.index > 0) {
      e.preventDefault();
      onMove(-1);
    }
    if (e.key === "ArrowDown" && position.index < position.total - 1) {
      e.preventDefault();
      onMove(1);
    }
  }

  const viewer: Viewer = d?.viewerRole ?? "requester";
  const t = d?.ticket;

  // The sheet's buttons (L1455-1456; UX-E-210): 30px, 14px icons, weight 600. Below 900px the kit's
  // 44px touch area still applies (candidate accessibility.md).
  const sheetBtn = "h-[30px] font-semibold [&_svg]:size-3.5";
  function button(a: TicketAction): ReactNode {
    if (!t) return null;
    const common = { "data-act": a, type: "button" as const, disabled: busy !== null };
    switch (a) {
      case "assign":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => void run(a, () => assignTicket(api, t.id), () => ({ title: "Assigned to you" }))}>
            <User aria-hidden="true" className="size-4" />
            Assign to me
          </button>
        );
      case "ask":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => setModal("ask")}>
            <Mail aria-hidden="true" className="size-4" />
            Ask requester
          </button>
        );
      case "reply":
        return (
          <button {...common} key={a} className={cn(viewer === "requester" ? primaryClass : buttonClass, sheetBtn)} onClick={() => setModal("reply")}>
            <Mail aria-hidden="true" className="size-4" />
            Add a reply
          </button>
        );
      case "note":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => setModal("note")}>
            <StickyNote aria-hidden="true" className="size-4" />
            Add internal note
          </button>
        );
      case "rate":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => setModal("rate")}>
            <Star aria-hidden="true" className="size-4" />
            Rate the help
          </button>
        );
      case "resolve":
        return (
          <button {...common} key={a} className={cn(primaryClass, sheetBtn)} onClick={() => setModal("resolve")}>
            <Check aria-hidden="true" className="size-4" />
            Resolve
          </button>
        );
      case "close":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => void run(a, () => closeTicket(api, t.id), () => ({ title: `${t.number} closed` }))}>
            <X aria-hidden="true" className="size-4" />
            Close ticket
          </button>
        );
      case "reopen":
        return (
          <button {...common} key={a} className={cn(buttonClass, sheetBtn)} onClick={() => void run(a, () => reopenTicket(api, t.id), () => ({ title: `${t.number} reopened` }))}>
            <Undo2 aria-hidden="true" className="size-4" />
            Reopen
          </button>
        );
    }
  }

  let body: ReactNode;
  if (!d || !t) {
    body =
      state.kind === "loading" || state.kind === "ok" ? <LoadingRows rows={4} label="Loading the ticket" /> : <ErrorState message={`This ticket could not be loaded. ${failMessage(state as Fail)}`} onRetry={reload} />;
  } else if (tab === "details") {
    const question = [...d.messages].reverse().find((m) => m.kind === "question");
    body = (
      <>
        {viewer === "requester" && t.status === "waiting" && (
          <div className="grid gap-0.5 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2.5 text-[13px]">
            <b className="font-semibold text-ac-fg">Waiting for your reply</b>
            <span className="break-words text-ac-fg-2">
              {question ? `${firstName(question.author.name)} asked: “${question.body}” Reply so the ticket keeps moving.` : "Reply so the ticket keeps moving."}
            </span>
          </div>
        )}
        <section aria-labelledby={`${tabsId}-kv`} className="grid gap-1">
          <h3 id={`${tabsId}-kv`} className="text-[13px] font-semibold text-ac-fg">
            Request
          </h3>
          <dl className="text-[13px]">
            <Kv k="Description" v={t.details} />
            <Kv k="Requested by" v={t.branch?.name ? `${t.requester.name} · ${t.branch.name}` : t.requester.name} />
            <Kv k="Assigned to" v={t.assignee?.name ?? "Unassigned"} />
            <Kv k="SLA" v={slaWords(t)} />
            <Kv k="Raised" v={whenWords(t.createdAt, timeZone)} />
            {isActive(t.status) && <Kv k="Due" v={whenWords(t.sla.dueAt, timeZone)} />}
            {t.reopenUntil && <Kv k="Reopen until" v={whenWords(t.reopenUntil, timeZone)} />}
            {t.rating && <Kv k={viewer === "requester" ? "Your rating" : "Rating"} v={`${t.rating.score} of 5${t.rating.comment ? ` · ${t.rating.comment}` : ""}`} />}
          </dl>
        </section>
        <TicketAttachments api={api} detail={d} putFetch={putFetch} onAttached={(next) => done("attach", next, { title: "File attached" })} />
      </>
    );
  } else if (tab === "conversation") {
    body = <Thread messages={d.messages} timeZone={timeZone} />;
  } else {
    body = (
      <>
        <Steps steps={progressSteps(t)} />
        <section aria-labelledby={`${tabsId}-history`} className="grid gap-1.5">
          <h3 id={`${tabsId}-history`} className="text-[13px] font-semibold text-ac-fg">
            What happened
          </h3>
          <ol aria-label="History" className="grid gap-2 border-l border-ac-border pl-3">
            {d.activity.map((a, i) => (
              <li key={i} className="grid text-[13px]">
                <b className="font-medium text-ac-fg">{activityWords(a, viewer)}</b>
                <span className="text-[12px] text-ac-muted tabular-nums">{whenWords(a.at, timeZone)}</span>
              </li>
            ))}
          </ol>
        </section>
      </>
    );
  }

  const tabs: [Tab, string, number | null, TabIconName][] = [
    ["details", "Details", null, "info"],
    ["conversation", "Conversation", d ? d.messages.length : null, "chat"],
    ["activity", "Activity", d ? d.activity.length : null, "clock"],
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([x]) => x === tab);
    const n = tabs.length;
    const to = e.key === "ArrowRight" ? tabs[(i + 1) % n] : e.key === "ArrowLeft" ? tabs[(i - 1 + n) % n] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[n - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to[0]);
    document.getElementById(`${tabsId}-tab-${to[0]}`)?.focus();
  }

  const actions = t && d ? ORDER[viewer].filter((a) => d.actions.includes(a)) : [];

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent onKeyDown={keys} className={cn(drawerClass, "sm:max-w-[480px]")}>
          <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
            {/* The sheet head (L1448-1450; UX-E-209): a bordered neutral tile and a 20px rectangular
                status badge with no dot. */}
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-ac-border bg-ac-surface-2 text-ac-fg-2">
              <LifeBuoy className="size-[18px]" />
            </span>
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle ref={titleRef} tabIndex={-1} className="pr-0 break-words outline-none">
                  {t?.subject ?? "Ticket"}
                </DialogTitle>
                {t && <SheetBadge status={t.status} viewer={viewer} />}
              </div>
              <DialogDescription asChild>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {t ? (
                    <>
                      <span>{`${t.number} · ${CATEGORY_WORDS[t.category]} • ${PRIORITY[t.priority][0]} priority`}</span>
                      <span className="inline-flex h-[22px] items-center rounded-full bg-ac-surface-2 px-2 text-[11.5px] font-semibold text-ac-fg-2">{`Updated ${updatedWords(t.updatedAt, timeZone)}`}</span>
                    </>
                  ) : (
                    <Skeleton role="status" aria-label="Loading" className="h-4 w-64 max-w-full rounded" />
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
          {actions.length > 0 && (
            <div ref={actionsRef} role="group" aria-label="Actions" className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">
              {actions.map(button)}
            </div>
          )}
          <div role="tablist" aria-label="Ticket" onKeyDown={tabKeys} className={cn(tabStripClass, "mx-0 px-3")}>
            {tabs.map(([x, label, n, icon]) => (
              <button
                key={x}
                id={`${tabsId}-tab-${x}`}
                type="button"
                role="tab"
                aria-selected={tab === x}
                aria-controls={`${tabsId}-pane`}
                tabIndex={tab === x ? 0 : -1}
                onClick={() => setTab(x)}
                className={cn(tabClass(tab === x), "h-9")}
              >
                <TabIcon icon={icon} />
                {label}
                {n !== null && <TabCount n={n} />}
              </button>
            ))}
          </div>
          <div
            id={`${tabsId}-pane`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-${tab}`}
            tabIndex={0}
            className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
          >
            {problem && <Problem>{problem}</Problem>}
            {body}
          </div>
          {/* Previous and Next (.shnav L1589-1592; UX-E-204): cards naming the neighbouring tickets,
              with Alt+Up and Alt+Down kept. A card's name is its own two lines (WCAG 2.5.3). */}
          <div className="grid grid-cols-2 gap-2 border-t border-ac-border px-5 py-2.5">
            <button
              type="button"
              disabled={position.index === 0}
              onClick={() => onMove(-1)}
              className="flex min-w-0 items-center gap-2 rounded-[8px] border border-ac-border px-2.5 py-1.5 text-left outline-none ac-hit hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50"
            >
              <ChevronLeft aria-hidden="true" className="size-3.5 shrink-0 text-ac-muted" />
              <span className="grid min-w-0">
                <span className="text-[11px] text-ac-muted">Previous</span>{" "}
                <span className="truncate text-[12.5px] font-semibold text-ac-fg">{position.prev?.subject ?? "None"}</span>
              </span>
            </button>
            <button
              type="button"
              disabled={position.index >= position.total - 1}
              onClick={() => onMove(1)}
              className="flex min-w-0 items-center justify-end gap-2 rounded-[8px] border border-ac-border px-2.5 py-1.5 text-right outline-none ac-hit hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50"
            >
              <span className="grid min-w-0">
                <span className="text-[11px] text-ac-muted">Next</span>{" "}
                <span className="truncate text-[12.5px] font-semibold text-ac-fg">{position.next?.subject ?? "None"}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-ac-muted" />
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {d && t && modal === "rate" && (
        <RateDialog
          send={(score, comment) => rateTicket(api, t.id, score, comment)}
          onClose={() => setModal(null)}
          onDone={(next) => {
            setModal(null);
            done("rate", next, { title: "Thanks for rating", detail: "The help desk sees your rating on the ticket." });
          }}
        />
      )}
      {d && t && modal && modal !== "rate" && (
        <MessageDialog
          kind={modal}
          detail={d}
          api={api}
          putFetch={putFetch}
          onAttached={(next) => {
            // The files are on the ticket whether or not the reply then goes out: show them.
            setFresh({ of: state, data: next });
            onChanged();
          }}
          send={(text) =>
            modal === "reply"
              ? replyToTicket(api, t.id, text)
              : modal === "ask"
                ? askRequester(api, t.id, text)
                : modal === "note"
                  ? addTicketNote(api, t.id, text)
                  : resolveTicket(api, t.id, text)
          }
          onClose={() => setModal(null)}
          onDone={(next) => {
            const kind = modal;
            setModal(null);
            done(
              kind,
              next,
              kind === "note"
                ? { title: "Note added", detail: "Only the help desk sees it. The requester doesn't see it." }
                : kind === "reply"
                ? { title: "Reply sent", detail: toldOf(viewer, t.requester.name) }
                : kind === "ask"
                  ? { title: `Asked ${firstName(t.requester.name)} for details`, detail: toldOf("handler", t.requester.name) }
                  : { title: "Resolved", detail: next.ticket.reopenUntil ? `${t.requester.name} can reopen it until ${whenWords(next.ticket.reopenUntil, timeZone)}.` : undefined },
            );
          }}
        />
      )}
    </>
  );
}

// ---- A reply, a question to the requester, or a resolution note ----

const WORDS: Record<MessageKind, { title: (d: TicketDetail) => string; description: (d: TicketDetail) => string; label: string; submit: string; hint?: string }> = {
  reply: {
    title: () => "Add a reply",
    description: (d) => (d.viewerRole === "requester" ? "Your reply is added to the ticket's conversation." : `${d.ticket.requester.name} reads it on the ticket.`),
    label: "Message",
    submit: "Send reply",
  },
  ask: {
    title: (d) => `Ask ${d.ticket.requester.name}`,
    description: () => "Your question is added to the conversation, and the ticket waits on them until they reply.",
    label: "Question",
    submit: "Ask",
  },
  note: {
    title: () => "Add an internal note",
    description: (d) => `Only the help desk sees it; ${d.ticket.requester.name} doesn't, and nobody is notified.`,
    label: "Note",
    submit: "Add note",
  },
  resolve: {
    title: (d) => `Resolve ${d.ticket.number}`,
    description: (d) => `${d.ticket.requester.name} can reopen it within the company's reopen window.`,
    label: "Resolution note (optional)",
    submit: "Resolve ticket",
    hint: "What was done. The requester reads it.",
  },
};

function MessageDialog({
  kind,
  detail,
  api,
  putFetch,
  onAttached,
  send,
  onClose,
  onDone,
}: {
  kind: MessageKind;
  detail: TicketDetail;
  api: ApiClient;
  putFetch?: typeof fetch;
  /** The ticket after a reply's files were attached to it. */
  onAttached: (d: TicketDetail) => void;
  send: (text: string) => Promise<Result<TicketDetail>>;
  onClose: () => void;
  onDone: (d: TicketDetail) => void;
}) {
  const [text, setText] = useState("");
  // "Attach a file" on a reply (L2336; UX-E-203), while the ticket takes files: the chosen files are
  // attached to the ticket first, then the reply is sent, so a reply never goes out saying "see the
  // file" without it. A file that fails holds the reply back with its reason beside it.
  const queue = useFileQueue();
  const takesFiles = kind === "reply" && detail.actions.includes("attach");
  // Room left on the ticket: its files (those just attached from here are among them) and the ones still queued.
  const room = TICKET_FILE_LIMIT - (detail.attachments?.length ?? 0) - queue.items.filter((q) => q.state !== "attached").length;
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const focusFirstError = useFirstErrorFocus(wrap);
  const fieldId = useId();
  const w = WORDS[kind];
  const error = tried ? messageError(kind, text) : undefined;

  async function submit() {
    setTried(true);
    setProblem(null);
    if (messageError(kind, text)) return focusFirstError();
    setBusy(true);
    if (queue.items.some((q) => q.state !== "attached")) {
      const out = await sendQueue(api, detail.ticket.id, queue.items, queue.patch, putFetch);
      if (out.signedOut) return goToSignIn();
      if (out.detail) onAttached(out.detail);
      if (out.failed > 0) {
        setBusy(false);
        return setProblem("The reply was not sent: a file couldn't be attached. Remove it or try again.");
      }
    }
    const r = await send(text.trim());
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(r.kind === "invalid" ? "Keep it to 5000 characters." : ticketRefusal(r));
  }

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={w.title(detail)} description={w.description(detail)} submitLabel={w.submit} busy={busy} problem={problem} onSubmit={() => void submit()}>
      <div ref={wrap} className="grid gap-1.5">
        <label htmlFor={fieldId} className="text-[13px] font-semibold text-ac-fg">
          {w.label}
          {kind !== "resolve" && (
            <span aria-hidden="true" className="text-ac-error">
              {" *"}
            </span>
          )}
        </label>
        <textarea
          id={fieldId}
          rows={4}
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[w.hint ? `${fieldId}-h` : "", error ? `${fieldId}-e` : ""].filter(Boolean).join(" ") || undefined}
          className={cn(inputClass, "h-auto min-h-[96px] resize-y bg-ac-surface-2 py-2 leading-normal")}
        />
        {w.hint && (
          <p id={`${fieldId}-h`} className="text-[12px] text-ac-muted">
            {w.hint}
          </p>
        )}
        {error && (
          <p id={`${fieldId}-e`} role="alert" className="text-[12px] text-ac-error">
            {error}
          </p>
        )}
        {takesFiles && <FileQueue label="Attach a file" items={queue.items} room={room} disabled={busy} onAdd={queue.add} onRemove={queue.remove} />}
      </div>
    </FormDialog>
  );
}

// ---- The requester's rating (Z-44a; IMP-357) ----

const SCORES: [number, string][] = [
  [1, "very poor"],
  [2, "poor"],
  [3, "fair"],
  [4, "good"],
  [5, "very good"],
];

function RateDialog({ send, onClose, onDone }: { send: (score: number, comment: string) => Promise<Result<TicketDetail>>; onClose: () => void; onDone: (d: TicketDetail) => void }) {
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const focusFirstError = useFirstErrorFocus(wrap);
  const id = useId();
  const error = tried && score === null ? "Choose a rating from 1 to 5." : undefined;

  async function submit() {
    setTried(true);
    setProblem(null);
    if (score === null) return focusFirstError();
    setBusy(true);
    const r = await send(score, comment.trim());
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(r.kind === "invalid" ? "Keep the comment to 1000 characters." : ticketRefusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="How was the help?"
      description="Rate how the ticket was handled. You can rate it once, and the help desk sees your rating."
      submitLabel="Send rating"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div ref={wrap} className="grid gap-4">
        <fieldset aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : undefined} className="grid gap-2">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Rating
            <span aria-hidden="true" className="text-ac-error">
              {" *"}
            </span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {SCORES.map(([n, word]) => (
              <label
                key={n}
                className={cn(
                  "flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ac-ring/50",
                  score === n ? "border-ac-primary bg-ac-primary-soft text-ac-primary-soft-fg" : "border-ac-border text-ac-fg-2",
                )}
              >
                <input type="radio" name={`${id}-score`} value={n} checked={score === n} onChange={() => setScore(n)} aria-label={`${n} of 5, ${word}`} className="sr-only" />
                <Star aria-hidden="true" className={cn("size-4", score !== null && n <= score && "fill-current")} />
                <span aria-hidden="true">{n}</span>
              </label>
            ))}
          </div>
          {error && (
            <p id={`${id}-e`} role="alert" className="text-[12px] text-ac-error">
              {error}
            </p>
          )}
        </fieldset>
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-c`} className="text-[13px] font-semibold text-ac-fg">
            Comment (optional)
          </label>
          <textarea
            id={`${id}-c`}
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className={cn(inputClass, "h-auto min-h-[72px] resize-y bg-ac-surface-2 py-2 leading-normal")}
          />
        </div>
      </div>
    </FormDialog>
  );
}
