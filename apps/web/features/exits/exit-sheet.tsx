"use client";
// An exit's record sheet (Exits.dc.html L1494-1649, sheetVals L2358-2367): the head with the
// person, the status and "{role} • {type} • LWD", the actions, the tabs and previous/next with
// Alt+↑/↓. From GET /hr/exits/{id}. The actions are the ones the API says the caller may do now
// (IMP-124): HR confirms or changes the terms and cancels; each team clears or flags its own item,
// in parallel (the design's fixed order and "Mark next team cleared" are relaxed, recorded); HR
// records the interview. The Full & final tab (IMP-126b, exit managers) shows the settlement and
// issues the letters; approving and paying it are payroll's (IMP-125), so the design's "Send for
// approval" and "Approve F&F" are not drawn. Project additions: the Details tab
// with the terms, each item's note, who changed it and when, and what is left to clear.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  Ban,
  Check,
  Flag,
  Pencil,
  RotateCcw,
} from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFocusAfter } from "@/components/app/focus-after";
import { toasts } from "@/components/app/toast";
import {
  Busy,
  buttonClass,
  ErrorState,
  LoadingRows,
  primaryClass,
  TabIcon,
  tabClass,
  tabStripClass,
} from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  toastFlash,
  Problem,
  type Flash,
} from "@/features/announcements/announcement-parts";
import { Avatar, SOFT } from "@/features/helpdesk/helpdesk-parts";
import { whenWords } from "@/features/helpdesk/helpdesk-logic";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import {
  changeClearance,
  getExit,
  type ClearanceItem,
  type Exit,
  type Team,
} from "./exits-client";
import {
  CancelDialog,
  ConfirmDialog,
  FlagDialog,
  InterviewDialog,
} from "./exit-forms";
import {
  CLEARANCE_WORDS,
  dayWords,
  exitRefusal,
  isOpen,
  noticeCell,
  rehireWords,
  roleLine,
  statusWords,
  TEAM_WORDS,
  TEAMS,
  TYPE_WORDS,
} from "./exits-logic";
import { SheetBadge, SheetChip, SheetNav, type SheetPosition } from "@/features/onboarding/onboarding-parts";
import { FullFinalTab } from "./exit-settlement";
import { AssetRecoveriesSection } from "./exit-asset-recoveries";

type Tab = "clearance" | "interview" | "settlement" | "details";
type Modal =
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "flag"; team: Team }
  | { kind: "interview" }
  | null;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className="break-words whitespace-pre-wrap text-ac-fg">{v}</dd>
    </div>
  );
}

function Mark({ state }: { state: ClearanceItem["state"] }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        // The step circle (L1542): 18px, a 1.5px ring in the step's colour, dashed while pending.
        "mt-px grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px]",
        state === "cleared"
          ? "border-ac-success text-ac-success"
          : state === "flagged"
            ? "border-ac-warning text-ac-warning"
            : "border-dashed border-ac-border-strong",
      )}
    >
      {state === "cleared" ? (
        <Check className="size-2.5" strokeWidth={3.2} />
      ) : state === "flagged" ? (
        <Flag className="size-2.5" strokeWidth={3.2} />
      ) : null}
    </span>
  );
}

export function ExitSheet({
  api,
  id,
  today,
  timeZone,
  manages,
  position,
  onMove,
  onClose,
  onChanged,
}: {
  api: ApiClient;
  id: string;
  today: string;
  timeZone: string;
  /** The caller holds exits.manage: the interview tab (the API still checks the branch). */
  manages: boolean;
  position: SheetPosition;
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [state, reload] = useLoad(() => getExit(api, id), [api, id]);
  const [fresh, setFresh] = useState<{ of: unknown; data: Exit } | null>(null);
  const loaded =
    fresh && fresh.of === state
      ? fresh.data
      : state.kind === "ok"
        ? state.data
        : null;
  // The sheet stays mounted on Previous and Next, and a load keeps its last answer until the new
  // one arrives. A record that is not this id's is not shown, so no action of the exit just left
  // can be taken on the one being opened (review finding, 2026-12-25).
  const x = loaded && loaded.id === id ? loaded : null;
  const [tab, setTab] = useState<Tab>("clearance");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const tabsId = useId();
  const focusAfter = useFocusAfter();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Moving to another exit starts on its clearance, with nothing said yet. Reset while rendering
  // (the id last shown is kept), so the new exit is never drawn under the old tab.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setTab("clearance");
    setProblem(null);
  }

  // An action can remove its own button, so focus is placed again once the answer is drawn: the
  // same control if it is still there, else the first action, else the title.
  const refocus = (key: string) =>
    focusAfter(() => [
      bodyRef.current?.querySelector<HTMLElement>(`[data-act="${key}"]`),
      bodyRef.current?.querySelector<HTMLElement>("[data-act]"),
      titleRef.current,
    ]);

  // The exit now open, for an action's answer that arrives after Previous or Next.
  const openId = useRef(id);
  useEffect(() => {
    openId.current = id;
  }, [id]);

  function done(next: Exit, said: Flash, key: string) {
    // The sheet moved to another exit while the action ran: the answer is said and the list is
    // read again, but the exit now open keeps its own load and focus. Reading again from here
    // would read the exit just left, and the sheet would wait on it for good.
    if (next.id !== openId.current) {
      toastFlash(said);
      onChanged();
      return;
    }
    setFresh({ of: state, data: next });
    setProblem(null);
    toastFlash(said);
    setModal(null);
    refocus(key);
    reload();
    onChanged();
  }

  async function clear(item: ClearanceItem, to: "cleared" | "pending") {
    const key = `${to}-${item.team}`;
    setBusy(key);
    setProblem(null);
    const r = await changeClearance(api, id, item.team, to, null);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      refocus(key);
      // An error toast: an alert at the top of the pane would push the row just used down (UX-F-047).
      return void toasts.error({ title: `Couldn't change ${TEAM_WORDS[item.team]}`, description: exitRefusal(r) });
    }
    done(
      r.data,
      {
        title: `${TEAM_WORDS[item.team]} ${to === "cleared" ? "cleared" : "back to pending"}`,
      },
      key,
    );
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

  const tabs: [Tab, string, TabIconName][] = [
    ["clearance", "Clearance", "checksq"],
    ...(manages
      ? [
          ["interview", "Exit interview", "chat"] as [Tab, string, TabIconName],
          ["settlement", "Full & final", "wallet"] as [Tab, string, TabIconName],
        ]
      : []),
    ["details", "Details", "info"],
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === tab);
    const n = tabs.length;
    const to =
      e.key === "ArrowRight"
        ? tabs[(i + 1) % n]
        : e.key === "ArrowLeft"
          ? tabs[(i - 1 + n) % n]
          : e.key === "Home"
            ? tabs[0]
            : e.key === "End"
              ? tabs[n - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to[0]);
    document.getElementById(`${tabsId}-tab-${to[0]}`)?.focus();
  }

  let body: ReactNode;
  if (!x) {
    body =
      state.kind === "loading" || state.kind === "ok" ? (
        <LoadingRows rows={4} label="Loading the exit" />
      ) : (
        <ErrorState
          message={`This exit could not be loaded. ${failMessage(state as Fail)}`}
          onRetry={reload}
        />
      );
  } else if (tab === "clearance") {
    const c = x.context;
    body = (
      <>
        {x.clearance.length === 0 ? (
          <p className="text-[13px] text-ac-muted">
            Clearance opens once HR confirms the exit&apos;s terms. Then IT,
            finance, the manager and HR clear in parallel.
          </p>
        ) : (
          // The steps in one bordered container with row dividers (L1540-1550).
          <ol aria-label="Clearance" className="overflow-hidden rounded-[14px] border border-ac-border">
            {TEAMS.map(([team, label, sub]) => {
              const it = x.clearance.find((i) => i.team === team);
              if (!it) return null;
              const [word, tone] = CLEARANCE_WORDS[it.state];
              return (
                <li
                  key={team}
                  className={cn(
                    "grid gap-2 border-t border-ac-border px-3.5 py-[11px] first:border-t-0",
                    it.state === "pending" && it.canChange && "bg-ac-surface-2",
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <Mark state={it.state} />
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "text-[13px] font-semibold",
                            it.state === "pending"
                              ? "text-ac-fg-2"
                              : "text-ac-fg",
                          )}
                        >
                          {label}
                        </span>
                        <span
                          className={cn(
                            "inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold",
                            SOFT[tone],
                          )}
                        >
                          {word}
                        </span>
                      </div>
                      <span className="text-[12px] text-ac-muted">{sub}</span>
                      {it.note && (
                        <span className="text-[12.5px] break-words text-ac-fg-2">
                          {it.note}
                        </span>
                      )}
                      {it.updatedBy && (
                        <span className="text-[11.5px] text-ac-muted tabular-nums">{`${it.updatedBy}${it.updatedAt ? ` · ${whenWords(it.updatedAt, timeZone)}` : ""}`}</span>
                      )}
                    </div>
                  </div>
                  {it.canChange && (
                    <div className="flex flex-wrap gap-2 pl-7">
                      {it.state !== "cleared" && (
                        <button
                          type="button"
                          data-act={`cleared-${team}`}
                          disabled={busy !== null}
                          className={cn(primaryClass, "h-7 px-2.5 text-[12px]")}
                          onClick={() => void clear(it, "cleared")}
                        >
                          <Busy busy={busy === `cleared-${team}`} label="Marking cleared…" icon={Check} iconClassName="size-3.5">
                            {`Mark ${label} cleared`}
                          </Busy>
                        </button>
                      )}
                      <button
                        type="button"
                        data-act={`flag-${team}`}
                        disabled={busy !== null}
                        className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                        onClick={() => setModal({ kind: "flag", team })}
                      >
                        <Flag aria-hidden="true" className="size-3.5" />
                        {it.state === "flagged" ? `Change ${label} note` : `Flag ${label}`}
                      </button>
                      {it.state !== "pending" && (
                        <button
                          type="button"
                          data-act={`pending-${team}`}
                          disabled={busy !== null}
                          className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                          onClick={() => void clear(it, "pending")}
                        >
                          <Busy busy={busy === `pending-${team}`} label="Undoing…" icon={RotateCcw} iconClassName="size-3.5">
                            {`Undo ${label}`}
                          </Busy>
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {c && (
          <p className="rounded-lg bg-ac-surface-2 px-3 py-2 text-[12.5px] text-ac-fg-2">{`Still with them: ${plural(c.assetsHeld, "device")}, ${plural(c.loansOpen, "loan or advance", "loans or advances")}, ${plural(c.claimsOpen, "claim")}`}</p>
        )}
        {/* UX-E-110 (D-78 (5)): HR's recoveries for devices not returned. */}
        {manages && c && <AssetRecoveriesSection api={api} exitId={x.id} />}
        <p className="text-[12px] text-ac-muted">
          Clearance never holds the final settlement: anything flagged becomes a
          recovery line or a note on it.
        </p>
      </>
    );
  } else if (tab === "settlement") {
    body = <FullFinalTab api={api} exit={x} today={today} />;
  } else if (tab === "interview") {
    const iv = x.interview;
    const [rehire] = rehireWords(iv?.rehire);
    body = (
      <section aria-labelledby={`${tabsId}-iv`} className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id={`${tabsId}-iv`}
            className="text-[13px] font-semibold text-ac-fg"
          >
            Exit interview
          </h3>
          {isOpen(x.status) ||
          x.status === "settled" ||
          x.status === "closed" ? (
            <button
              type="button"
              data-act="interview"
              className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
              onClick={() => setModal({ kind: "interview" })}
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              {iv ? "Change interview" : "Record interview"}
            </button>
          ) : null}
        </div>
        <dl className="text-[13px]">
          <Kv
            k="Interview date"
            v={iv?.interviewOn ? dayWords(iv.interviewOn) : "Not scheduled yet"}
          />
          <Kv k="Notice served" v={noticeCell(x).text} />
          <Kv k="Fit to rehire" v={rehire} />
          <Kv k="HR notes" v={iv?.notes || "—"} />
          {iv && (
            <Kv
              k="Recorded by"
              v={`${iv.updatedBy} · ${whenWords(iv.updatedAt, timeZone)}`}
            />
          )}
        </dl>
      </section>
    );
  } else {
    const yesNo = (b: boolean | null) => (b === null ? null : b ? "Yes" : "No");
    const rows: [string, ReactNode | null][] = [
      ["Reason", x.reason],
      ["Message", x.note],
      ["Submitted", dayWords(x.submittedOn)],
      [
        "Notice owed",
        `${plural(x.noticeDays, "day")}, to ${dayWords(x.policyLastWorkingDay)}`,
      ],
      ["Asked for", dayWords(x.requestedLastWorkingDay)],
      [
        "Manager proposed",
        x.managerLastWorkingDay ? dayWords(x.managerLastWorkingDay) : null,
      ],
      [
        "Final last working day",
        x.finalLastWorkingDay
          ? dayWords(x.finalLastWorkingDay)
          : "Not confirmed yet",
      ],
      [
        "Notice shortfall",
        x.shortfallDays === null ? null : plural(x.shortfallDays, "day"),
      ],
      [
        "Waived",
        x.waivedDays
          ? `${plural(x.waivedDays, "day")}${x.waiverReason ? `: ${x.waiverReason}` : ""}`
          : null,
      ],
      ["Recovery consent", yesNo(x.recoveryConsent)],
      ["Buyout asked for", yesNo(x.buyoutRequested)],
      ["Manager", x.manager?.displayName ?? null],
      [
        "Accepted",
        x.acceptedBy
          ? `${x.acceptedBy.displayName}, ${x.acceptedAt ? whenWords(x.acceptedAt, timeZone).split(",")[0] : ""}`
          : null,
      ],
      [
        "Confirmed",
        x.confirmedBy
          ? `${x.confirmedBy.displayName}, ${x.confirmedAt ? whenWords(x.confirmedAt, timeZone).split(",")[0] : ""}`
          : null,
      ],
      [
        "Cancelled",
        x.cancelledBy
          ? `${x.cancelledBy.displayName}${x.cancelReason ? `: ${x.cancelReason}` : ""}`
          : null,
      ],
    ];
    body = (
      <section aria-labelledby={`${tabsId}-terms`} className="grid gap-1">
        <h3
          id={`${tabsId}-terms`}
          className="text-[13px] font-semibold text-ac-fg"
        >
          Terms
        </h3>
        <dl className="text-[13px]">
          {rows
            .filter(([, v]) => v !== null && v !== "")
            .map(([k, v]) => (
              <Kv key={k} k={k} v={v} />
            ))}
        </dl>
      </section>
    );
  }

  const first = x && (x.status === "submitted" || x.status === "accepted");
  const actions = x ? (
    <>
      {x.canConfirm && (
        <button
          type="button"
          data-act="confirm"
          className={cn(primaryClass, "h-8")}
          onClick={() => setModal({ kind: "confirm" })}
        >
          <Check aria-hidden="true" className="size-4" />
          {first ? "Confirm terms" : "Change terms"}
        </button>
      )}
      {x.canCancel && (
        <button
          type="button"
          data-act="cancel"
          className={cn(buttonClass, "h-8")}
          onClick={() => setModal({ kind: "cancel" })}
        >
          <Ban aria-hidden="true" className="size-4" />
          Cancel exit
        </button>
      )}
    </>
  ) : null;

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && !modal && onClose()}>
        <DialogContent
          onKeyDown={keys}
          className={cn(drawerClass, "sm:max-w-[480px]")}
        >
          <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
            {/* One head block (L1498-1518): the person, the actions and the tabs with no rules
                between them; the tab strip's bottom border is the only divider. */}
            <div className="flex-none pt-3.5 pr-3.5 pl-4">
            <div className="flex items-start gap-2.5 pr-9">
              <Avatar name={x?.employee.displayName ?? "?"} size={36} />
              <div className="grid min-w-0 flex-1 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle
                    ref={titleRef}
                    tabIndex={-1}
                    className="pr-0 break-words outline-none"
                  >
                    {x?.employee.displayName ?? "Exit"}
                  </DialogTitle>
                  {x && <SheetBadge tone={statusWords(x.status)[1]}>{statusWords(x.status)[0]}</SheetBadge>}
                </div>
                <DialogDescription asChild>
                  <div className="flex flex-wrap items-center gap-[5px] text-[12px] text-ac-muted">
                    {x ? (
                      <>
                        <span>{`${roleLine(x) || "No branch or designation"} • ${TYPE_WORDS[x.separationType]}`}</span>
                        <SheetChip>{`LWD ${dayWords(x.finalLastWorkingDay ?? x.requestedLastWorkingDay)}`}</SheetChip>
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
            {x && (x.canConfirm || x.canCancel) && (
              <div
                role="group"
                aria-label="Actions"
                className="mt-3 flex flex-wrap gap-1.5"
              >
                {actions}
              </div>
            )}
            <div
              role="tablist"
              aria-label="Exit"
              onKeyDown={tabKeys}
              className={cn(tabStripClass, "mt-3 -mr-3.5 -ml-4 px-2.5")}
            >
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
          </div>
        </DialogContent>
      </Dialog>
      {x && modal?.kind === "confirm" && (
        <ConfirmDialog
          api={api}
          exit={x}
          today={today}
          onClose={() => setModal(null)}
          onDone={(n) =>
            done(
              n,
              {
                title: first ? "Exit confirmed" : "Terms changed",
                detail: `Last working day ${dayWords(n.finalLastWorkingDay ?? n.requestedLastWorkingDay)}.`,
              },
              "confirm",
            )
          }
        />
      )}
      {x && modal?.kind === "cancel" && (
        <CancelDialog
          api={api}
          exit={x}
          onClose={() => setModal(null)}
          onDone={(n) =>
            done(
              n,
              {
                title: "Exit cancelled",
                detail: `${x.employee.displayName} is back in their earlier status.`,
              },
              "cancel",
            )
          }
        />
      )}
      {x && modal?.kind === "flag" && (
        <FlagDialog
          api={api}
          exit={x}
          team={modal.team}
          onClose={() => setModal(null)}
          onDone={(n) =>
            done(
              n,
              { title: `${TEAM_WORDS[modal.team]} flagged` },
              `flag-${modal.team}`,
            )
          }
        />
      )}
      {x && modal?.kind === "interview" && (
        <InterviewDialog
          api={api}
          exit={x}
          today={today}
          onClose={() => setModal(null)}
          onDone={(n) =>
            done(n, { title: "Exit interview saved" }, "interview")
          }
        />
      )}
    </>
  );
}
