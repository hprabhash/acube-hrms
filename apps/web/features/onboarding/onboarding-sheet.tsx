"use client";
// A joiner's record sheet (Onboarding.dc.html L1258-1413, sheetVals L2130-2135): the head with
// the person, stage badge and "{done} of {total} done", the actions, the "Checklist" and
// "Details" tabs, and previous/next with Alt+↑/↓. From GET /hr/onboarding/{id}. Project additions
// (IMPLEMENTATION_DECISIONS "IMP-121 and IMP-122", point 8): the Checklist tab lists the items
// under the design's stage steps, with tick, untick and verify as the API allows (canMark,
// canVerify); "Withdraw" with a reason ("did not join"); "Edit details" for the buddy, a blocker
// note and the joining date (If-Match); the offered CTC for those allowed to read it; and the
// actions only for onboarding managers. A reminder notifies a joiner who can sign in (IMP-135); nothing
// goes to the personal address yet (KL-108).
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleAlert, Mail, Pause, Pencil, User, UserX } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFocusAfter } from "@/components/app/focus-after";
import { Busy, buttonClass, ErrorState, FormDialog, LoadingRows, primaryClass, TabIcon, tabClass, tabStripClass, TextField } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toastFlash, Problem, type Flash } from "@/features/announcements/announcement-parts";
import { toasts } from "@/components/app/toast";
import { money } from "@/features/payroll/payroll-logic";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { fieldInput, fieldLabel, PersonFind, personOption, Req, usePeople } from "./joiner-form";
import { advanceJoiner, changeItem, getOnboarding, remindJoiner, updateJoiner, withdrawJoiner, type Item, type ItemAction, type Onboarding } from "./onboarding-client";
import { countdown, dayMonth, fullDay, GROUP_WORDS, OWNER_FOR_HR, REMINDED, roleWords, STAGE, updateErrors, updateServerErrors, type UpdateDraft, type UpdateErrors } from "./onboarding-logic";
import { PersonAvatar, SheetBadge, SheetChip, SheetNav, TonePill, type SheetPosition } from "./onboarding-parts";

const open = (s: Onboarding["stage"]) => s !== "joined" && s !== "withdrawn";
const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** A refused change, in words. */
export function sheetRefusal(f: Fail, x?: Pick<Onboarding, "employee" | "joiningDate">): string {
  if (f.kind === "conflict" && f.code === "not_yet" && x) return `${first(x.employee.displayName)} can be marked joined from their joining date, ${dayMonth(x.joiningDate)}.`;
  if (f.kind === "conflict" && f.code === "position_changed") return "Their position has changed since they were added; move the joining date on their employee record.";
  if (f.kind === "conflict" && f.code === "not_allowed") return "This item has changed since. Refresh to see it.";
  if (f.kind === "conflict" || f.kind === "not_found") return "This joiner has joined or was withdrawn since. Refresh to see it.";
  if (f.kind === "forbidden") return "You don't have permission to do this.";
  return failMessage(f);
}

// ---- The stage steps (stepsSec L2134; marks as the kit: done tick, current pause, todo dashed) ----

type StepState = "done" | "current" | "todo";
export function stageSteps(stage: Onboarding["stage"]): { label: string; sub: string; state: StepState }[] {
  const at = { offer_accepted: 0, documents: 1, it_setup: 2, joined: 3, withdrawn: -1 }[stage];
  const st = (n: number): StepState => (at > n ? "done" : at === n ? "current" : "todo");
  return [
    { label: "Offer accepted", sub: "", state: "done" },
    { label: "Documents verified", sub: "Proof of age, certificates, release letter", state: st(1) },
    { label: "IT setup", sub: "Laptop, email, VPN", state: st(2) },
    // Day one is done only once joined, never current (L2134).
    { label: "Day one", sub: "Induction and team intro", state: at === 3 ? "done" : "todo" },
  ];
}
const STEP_WORD: Record<StepState, string> = { done: "done", current: "in progress", todo: "to do" };

function Steps({ stage }: { stage: Onboarding["stage"] }) {
  return (
    <ol aria-label="Stages" className="grid gap-1">
      {stageSteps(stage).map((s) => (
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
            <span className={cn("text-[13px] font-semibold", s.state === "todo" ? "text-ac-muted" : "text-ac-fg")}>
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

// ---- Items (a project addition: the design's sheet showed the steps only) ----

const ITEM_STATE: Record<Item["state"], [string, "neutral" | "info" | "success"]> = { pending: ["Pending", "neutral"], done: ["Done", "info"], verified: ["Verified", "success"] };
const small = cn(buttonClass, "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold");

function ItemRow({ item, busy, acting, onAct }: { item: Item; busy: boolean; /** The action of this row in flight. */ acting?: ItemAction; onAct: (a: ItemAction) => void }) {
  const t = useId();
  const [word, tone] = ITEM_STATE[item.state];
  const who = [item.doneBy && item.state !== "pending" ? `Ticked by ${item.doneBy}` : "", item.verifiedBy ? `Verified by ${item.verifiedBy}` : ""].filter(Boolean);
  return (
    // tabIndex -1: the row takes focus when an action leaves it with no button (focus-after).
    <li
      aria-labelledby={t}
      data-item={item.key}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-ac-border px-3 py-2.5 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
    >
      <span className="min-w-0 flex-1 basis-[200px]">
        <span id={t} className="block font-medium break-words text-ac-fg">
          {item.title}
        </span>
        <span className="block text-[12px] text-ac-muted">{[OWNER_FOR_HR[item.owner], item.needsVerification ? "HR checks it" : ""].filter(Boolean).join(" · ")}</span>
        {who.map((w) => (
          <span key={w} className="block text-[12px] text-ac-muted">
            {w}
          </span>
        ))}
      </span>
      <TonePill tone={tone}>{word}</TonePill>
      {(item.canMark || item.canVerify) && (
        <span className="flex flex-wrap gap-1.5">
          {item.canVerify && (
            <button type="button" aria-label={`Verify ${item.title}`} data-act="verify" className={small} disabled={busy} onClick={() => onAct("verify")}>
              <Busy busy={acting === "verify"} label="Verifying…">
                Verify
              </Busy>
            </button>
          )}
          {item.canMark && item.state === "pending" && (
            <button type="button" aria-label={`Mark done: ${item.title}`} data-act="done" className={small} disabled={busy} onClick={() => onAct("done")}>
              <Busy busy={acting === "done"} label="Marking done…">
                Mark done
              </Busy>
            </button>
          )}
          {item.canMark && item.state === "done" && (
            <button type="button" aria-label={`Undo ${item.title}`} data-act="undo" className={small} disabled={busy} onClick={() => onAct("undo")}>
              <Busy busy={acting === "undo"} label="Undoing…">
                Undo
              </Busy>
            </button>
          )}
        </span>
      )}
    </li>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className="break-words text-ac-fg">{v}</dd>
    </div>
  );
}

// ---- The sheet ----

type Tab = "checklist" | "details";

export function OnboardingSheet({
  api,
  id,
  manages,
  position,
  startEditing,
  onMove,
  onClose,
  onChanged,
  onWithdrawn,
}: {
  api: ApiClient;
  id: string;
  manages: boolean;
  position: SheetPosition;
  /** Opens "Edit details" once the record is read (the attention list's "Assign"). */
  startEditing?: boolean;
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  /** The pipeline changed: reload it. */
  onChanged: () => void;
  onWithdrawn: (x: Onboarding) => void;
}) {
  const [state, reload] = useLoad(() => getOnboarding(api, id), [api, id]);
  // A change's answer shows at once; the reload follows.
  const [fresh, setFresh] = useState<{ of: unknown; data: Onboarding } | null>(null);
  const x = fresh && fresh.of === state ? fresh.data : state.kind === "ok" ? state.data : null;
  const [tab, setTab] = useState<Tab>("checklist");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(!!startEditing);
  const [withdrawing, setWithdrawing] = useState(false);

  // Moving to another joiner starts on their checklist, with nothing said yet. Reset while
  // rendering (the id last shown is kept), so the new joiner is never drawn under the old tab.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setTab("checklist");
    setProblem(null);
  }

  function say(f: Flash) {
    setProblem(null);
    toastFlash(f);
  }

  // The controls are disabled while an action runs and some are replaced by its answer ("Mark
  // done" by "Undo", "Move to next stage" by "Open profile"), so focus is placed again once the
  // answer is drawn: on the same control if it is still there, else on what took its place, else
  // the heading. The outcome is said by a toast or the alert (Problem).
  const focusAfter = useFocusAfter();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const remindRef = useRef<HTMLButtonElement>(null);
  const advanceRef = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<HTMLAnchorElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  // Set when the sheet closes after a withdrawal: the page places focus then, not the dialog.
  const leaving = useRef(false);

  async function run(what: "remind" | "advance", act: () => Promise<Result<Onboarding>>, words: (d: Onboarding) => Flash) {
    if (!x) return;
    setBusy(what);
    setProblem(null);
    const r = await act();
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    focusAfter(() => [what === "remind" ? remindRef.current : advanceRef.current, profileRef.current, titleRef.current]);
    if (r.kind !== "ok") return setProblem(sheetRefusal(r, x));
    setFresh({ of: state, data: r.data });
    say(words(r.data));
    reload();
    onChanged();
  }

  async function act(it: Item, a: ItemAction) {
    if (!x) return;
    setBusy(`item:${it.key}:${a}`);
    setProblem(null);
    const r = await changeItem(api, x.id, it.key, a);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    focusAfter(() => {
      const row = paneRef.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(it.key)}"]`);
      return [row?.querySelector<HTMLElement>(`[data-act="${a}"]`), row?.querySelector<HTMLElement>("button"), row, titleRef.current];
    });
    // A checklist row's refusal is an error toast: an alert at the top of the pane would push the
    // row just used down (UX-F-047). The header actions' refusals stay at the top, under them.
    if (r.kind !== "ok") return void toasts.error({ title: `Couldn't change ${it.title}`, description: sheetRefusal(r, x) });
    setFresh({ of: state, data: { ...x, items: x.items.map((i) => (i.key === it.key ? r.data : i)) } });
    say({ title: a === "verify" ? `${it.title} verified` : a === "done" ? `${it.title} done` : `${it.title} marked not done` });
    reload();
    onChanged();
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

  const name = x?.employee.displayName ?? "";
  const [stageWord, stageTone] = x ? STAGE[x.stage] : ["", "neutral" as const];
  const tabsId = useId();

  let body: ReactNode;
  if (!x) {
    body =
      state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading the record" />
      ) : (
        <ErrorState message={`This record could not be loaded. ${failMessage(state as Fail)}`} onRetry={reload} />
      );
  } else if (tab === "checklist") {
    body = (
      <>
        <section aria-labelledby={`${tabsId}-steps`} className="grid gap-1.5">
          <h3 id={`${tabsId}-steps`} className="text-[13px] font-semibold text-ac-fg">
            Stages
          </h3>
          <Steps stage={x.stage} />
        </section>
        {/* IT and payroll receive only their own items (IMP-128); a joiner may have none of them. */}
        {x.items.length === 0 && <p className="text-[13px] text-ac-muted">None of this joiner&apos;s checklist items are for your role.</p>}
        {(["documents", "payroll", "day_one"] as const).map((g) => {
          const list = x.items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <section key={g} aria-labelledby={`${tabsId}-${g}`} className="grid gap-1.5">
              <h3 id={`${tabsId}-${g}`} className="text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                {GROUP_WORDS[g]}
              </h3>
              <ul className="grid gap-1.5">
                {list.map((it) => (
                  <ItemRow key={it.key} item={it} busy={busy !== null} acting={busy?.startsWith(`item:${it.key}:`) ? (busy.slice(`item:${it.key}:`.length) as ItemAction) : undefined} onAct={(a) => void act(it, a)} />
                ))}
              </ul>
            </section>
          );
        })}
      </>
    );
  } else {
    body = (
      <section aria-labelledby={`${tabsId}-kv`} className="grid gap-1">
        <div className="flex items-center gap-2">
          <h3 id={`${tabsId}-kv`} className="flex-1 text-[13px] font-semibold text-ac-fg">
            Joining
          </h3>
          {manages && open(x.stage) && (
            <button type="button" className={small} onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" className="size-3.5" />
              Edit details
            </button>
          )}
        </div>
        <dl className="text-[13px]">
          <Kv k="Employee ID" v={x.employee.employeeCode} />
          <Kv k="Designation" v={x.designation.name || "—"} />
          <Kv k="Department" v={x.department.name || "—"} />
          <Kv k="Branch" v={x.branch.name || "—"} />
          <Kv k="Joining date" v={fullDay(x.joiningDate)} />
          <Kv k="Manager" v={x.manager?.displayName ?? "—"} />
          <Kv k="Buddy" v={x.buddy?.displayName ?? "Not assigned"} />
          {x.blockerNote && <Kv k="Blocker" v={x.blockerNote} />}
          <Kv k="Personal email" v={x.personalEmail} />
          <Kv k="Work email" v={x.workEmail ?? "Not added yet"} />
          <Kv k="Sign-in" v={x.hasSignIn ? "Invited" : "Not invited yet"} />
          {x.ctcOffered !== null && <Kv k="Annual CTC offered" v={<span className="font-semibold tabular-nums">{money(x.ctcOffered)}</span>} />}
          <Kv k="HR partner" v={x.hrPartner?.displayName ?? "—"} />
          <Kv k="Welcome email" v={x.welcomeRequestedAt ? "Requested" : "Not requested"} />
          <Kv k="Reminders" v={x.reminderCount === 0 ? "None yet" : String(x.reminderCount)} />
        </dl>
      </section>
    );
  }

  const tabs: [Tab, string, TabIconName][] = [
    ["checklist", "Checklist", "checksq"],
    ["details", "Details", "info"],
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === tab);
    const to = e.key === "ArrowRight" || e.key === "ArrowLeft" ? tabs[(i + 1) % 2] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[1] : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to[0]);
    document.getElementById(`${tabsId}-tab-${to[0]}`)?.focus();
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent
          onKeyDown={keys}
          onCloseAutoFocus={(e) => {
            if (leaving.current) e.preventDefault();
          }}
          className={cn(drawerClass, "sm:max-w-[480px]")}
        >
          {/* One head block (L1262-1282): the person, the actions and the tabs with no rules between
              them; the tab strip's bottom border is the only divider. */}
          <div className="flex-none pt-3.5 pr-3.5 pl-4">
          <div className="flex items-start gap-2.5 pr-9">
            {x ? <PersonAvatar name={name} size={36} /> : <span aria-hidden="true" className="size-9 shrink-0 rounded-full bg-ac-surface-2" />}
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle ref={titleRef} tabIndex={-1} className="pr-0 break-words outline-none">
                  {name || "Joiner"}
                </DialogTitle>
                {x && <SheetBadge tone={stageTone}>{stageWord}</SheetBadge>}
              </div>
              <DialogDescription asChild>
                <div className="flex flex-wrap items-center gap-[5px] text-[12px] text-ac-muted">
                  {x ? (
                    <>
                      <span>{`${roleWords(x)} • ${x.stage === "joined" ? countdown(x) : `Joins ${dayMonth(x.joiningDate)}`}`}</span>
                      <SheetChip>{`${x.progress.done} of ${x.progress.total} done`}</SheetChip>
                    </>
                  ) : (
                    // A line of the final shape while the record loads (UX-F-044).
                    <>
                      <span className="sr-only">Loading</span>
                      <span aria-hidden="true" className="ac-shimmer inline-block h-3 w-44 rounded" />
                    </>
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
          {x && manages && x.stage !== "withdrawn" && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {open(x.stage) ? (
                <>
                  <button
                    ref={remindRef}
                    type="button"
                    className={cn(buttonClass, "h-8")}
                    disabled={busy !== null}
                    onClick={() =>
                      void run("remind", () => remindJoiner(api, x.id), () => ({ title: `Reminder recorded for ${first(name)}`, detail: REMINDED }))
                    }
                  >
                    <Busy busy={busy === "remind"} label="Sending reminder…" icon={Mail}>
                      Send reminder
                    </Busy>
                  </button>
                  <button
                    ref={advanceRef}
                    type="button"
                    className={cn(primaryClass, "h-8")}
                    disabled={busy !== null}
                    onClick={() => void run("advance", () => advanceJoiner(api, x.id), (d) => ({ title: `${name} moved to ${STAGE[d.stage][0]}` }))}
                  >
                    <Busy busy={busy === "advance"} label="Moving to the next stage…">
                      Move to next stage
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Busy>
                  </button>
                  <button type="button" className={cn(buttonClass, "h-8 text-ac-error")} disabled={busy !== null} onClick={() => setWithdrawing(true)}>
                    <UserX aria-hidden="true" className="size-4" />
                    Withdraw
                  </button>
                </>
              ) : (
                <Link ref={profileRef} href={`/hr/employees/${x.employee.id}`} className={cn(buttonClass, "h-8")}>
                  <User aria-hidden="true" className="size-4" />
                  Open profile
                </Link>
              )}
            </div>
          )}
          {x?.stage === "withdrawn" && (
            <p className="mt-3 flex gap-2 rounded-lg bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg-2">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {`Withdrawn${x.withdrawnAt ? ` on ${fullDay(x.withdrawnAt.slice(0, 10))}` : ""}${x.withdrawnReason ? `: ${x.withdrawnReason}` : "."}`}
            </p>
          )}
          <div role="tablist" aria-label="Record" onKeyDown={tabKeys} className={cn(tabStripClass, "mt-3 -mr-3.5 -ml-4 px-2.5")}>
            {tabs.map(([t, label, icon]) => (
              <button
                key={t}
                id={`${tabsId}-tab-${t}`}
                type="button"
                role="tab"
                aria-selected={tab === t}
                aria-controls={`${tabsId}-pane`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                className={cn(tabClass(tab === t), "h-9")}
              >
                <TabIcon icon={icon} />
                {label}
              </button>
            ))}
          </div>
          </div>
          <div
            ref={paneRef}
            id={`${tabsId}-pane`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-tab-${tab}`}
            tabIndex={0}
            className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
          >
            {problem && <Problem>{problem}</Problem>}
            {body}
          </div>
          <SheetNav position={position} onMove={onMove} />
        </DialogContent>
      </Dialog>
      {x && editing && open(x.stage) && (
        <EditDialog
          api={api}
          x={x}
          onClose={() => setEditing(false)}
          onDone={(d) => {
            setEditing(false);
            setFresh({ of: state, data: d });
            say({ title: `${name}'s details saved` });
            reload();
            onChanged();
          }}
        />
      )}
      {x && withdrawing && (
        <WithdrawDialog
          api={api}
          x={x}
          onClose={() => setWithdrawing(false)}
          onDone={(d) => {
            setWithdrawing(false);
            leaving.current = true;
            onWithdrawn(d);
          }}
        />
      )}
    </>
  );
}

// ---- Edit details: buddy, blocker note, joining date (PUT, If-Match) ----

function EditDialog({ api, x, onClose, onDone }: { api: ApiClient; x: Onboarding; onClose: () => void; onDone: (d: Onboarding) => void }) {
  const { including, failed, find, setFind } = usePeople(api);
  const [d, setD] = useState<UpdateDraft>({ buddyEmployeeId: x.buddy?.id ?? "", blockerNote: x.blockerNote ?? "", joiningDate: x.joiningDate });
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<UpdateErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const base = useId();
  const errors = updateErrors(d);
  const shown = { ...(tried ? errors : {}), ...server };
  const set = (p: Partial<UpdateDraft>) => (setD((v) => ({ ...v, ...p })), setServer({}));
  // KL-81: the search's matches and the chosen buddy; today's buddy stays listed whatever the search shows.
  const choices = including([d.buddyEmployeeId]).filter((p) => p.id !== x.employee.id);
  const keepBuddy = x.buddy && !choices.some((p) => p.id === x.buddy!.id) ? x.buddy : null;

  async function submit() {
    setTried(true);
    setProblem(null);
    if (Object.keys(errors).length) return;
    setBusy(true);
    const note = d.blockerNote.trim();
    const r = await updateJoiner(api, x.id, x.version, { buddyEmployeeId: d.buddyEmployeeId || null, blockerNote: note || null, joiningDate: d.joiningDate });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = updateServerErrors(r.fields);
      if (Object.keys(placed).length) return setServer(placed);
    }
    setProblem(sheetRefusal(r, x));
  }

  const describe = (k: keyof UpdateDraft, hint?: string) => ({
    "aria-invalid": shown[k] ? (true as const) : undefined,
    "aria-describedby": [hint, shown[k] ? `${base}-${k}-e` : ""].filter(Boolean).join(" ") || undefined,
  });
  const err = (k: keyof UpdateDraft) =>
    shown[k] ? (
      <p id={`${base}-${k}-e`} className="text-[12px] text-ac-error">
        {shown[k]}
      </p>
    ) : null;

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Change ${x.employee.displayName}'s details`}
      description="Their buddy, anything blocking their start, and their joining date."
      submitLabel="Save changes"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonFind id={`${base}-find`} label="Find a buddy" value={find} onChange={setFind} />
      <div className="grid gap-1.5">
        <label htmlFor={`${base}-buddy`} className={fieldLabel}>
          Buddy
        </label>
        <select id={`${base}-buddy`} value={d.buddyEmployeeId} onChange={(e) => set({ buddyEmployeeId: e.target.value })} {...describe("buddyEmployeeId")} className={fieldInput}>
          <option value="">No buddy yet</option>
          {keepBuddy && <option value={keepBuddy.id}>{keepBuddy.displayName}</option>}
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {personOption(p)}
            </option>
          ))}
        </select>
        {failed && <p className="text-[12px] text-ac-muted">People could not be read, so only the current buddy can be kept.</p>}
        {err("buddyEmployeeId")}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${base}-note`} className={fieldLabel}>
          Blocker note
        </label>
        <textarea
          id={`${base}-note`}
          rows={2}
          value={d.blockerNote}
          onChange={(e) => set({ blockerNote: e.target.value })}
          {...describe("blockerNote", `${base}-note-h`)}
          className={cn(fieldInput, "h-auto resize-y py-2 leading-normal")}
        />
        <p id={`${base}-note-h`} className="text-[12px] text-ac-muted">
          Shown on their card. Leave empty when nothing is in the way.
        </p>
        {err("blockerNote")}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${base}-date`} className={fieldLabel}>
          Joining date
          <Req />
        </label>
        <input id={`${base}-date`} type="date" value={d.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} {...describe("joiningDate")} className={fieldInput} />
        {err("joiningDate")}
      </div>
    </FormDialog>
  );
}

// ---- Withdraw ("did not join", a project addition) ----

function WithdrawDialog({ api, x, onClose, onDone }: { api: ApiClient; x: Onboarding; onClose: () => void; onDone: (d: Onboarding) => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bad = !reason.trim() || reason.trim().length > 500;
  async function submit() {
    setTried(true);
    setProblem(null);
    if (bad) return;
    setBusy(true);
    const r = await withdrawJoiner(api, x.id, reason.trim());
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(r.kind === "invalid" ? "Give a reason, up to 500 characters." : sheetRefusal(r, x));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Withdraw ${x.employee.displayName}?`}
      description="For someone who will not join. Their employee record is closed and their checklist stops; this cannot be undone here."
      submitLabel="Withdraw joiner"
      tone="danger"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} error={tried && bad ? "Give a reason, up to 500 characters." : undefined} />
    </FormDialog>
  );
}
