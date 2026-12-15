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
  ChevronDown,
  ChevronUp,
  Flag,
  RotateCcw,
  SquarePen,
} from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFocusAfter } from "@/components/app/focus-after";
import {
  buttonClass,
  ErrorState,
  LoadingRows,
  primaryClass,
} from "@/components/app/kit";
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
  FlashMessage,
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
  TEAM_WORDS,
  TEAMS,
  TYPE_WORDS,
} from "./exits-logic";
import { StatusChip } from "./exits-parts";
import { FullFinalTab } from "./exit-settlement";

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
        "grid size-6 shrink-0 place-items-center rounded-full",
        state === "cleared"
          ? "bg-ac-success-soft text-ac-success"
          : state === "flagged"
            ? "bg-ac-warning-soft text-ac-warning"
            : "border border-dashed border-ac-border-strong",
      )}
    >
      {state === "cleared" ? (
        <Check className="size-3.5" strokeWidth={2.5} />
      ) : state === "flagged" ? (
        <Flag className="size-3" strokeWidth={2.5} />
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
  position: { index: number; total: number };
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [state, reload] = useLoad(() => getExit(api, id), [api, id]);
  const [fresh, setFresh] = useState<{ of: unknown; data: Exit } | null>(null);
  const x =
    fresh && fresh.of === state
      ? fresh.data
      : state.kind === "ok"
        ? state.data
        : null;
  const [tab, setTab] = useState<Tab>("clearance");
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const tabsId = useId();
  const focusAfter = useFocusAfter();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTab("clearance");
    setFlash(null);
    setProblem(null);
  }, [id]);

  // An action can remove its own button, so focus is placed again once the answer is drawn: the
  // same control if it is still there, else the first action, else the title.
  const refocus = (key: string) =>
    focusAfter(() => [
      bodyRef.current?.querySelector<HTMLElement>(`[data-act="${key}"]`),
      bodyRef.current?.querySelector<HTMLElement>("[data-act]"),
      titleRef.current,
    ]);

  function done(next: Exit, said: Flash, key: string) {
    setFresh({ of: state, data: next });
    setProblem(null);
    setFlash(said);
    setModal(null);
    refocus(key);
    reload();
    onChanged();
  }

  async function clear(item: ClearanceItem, to: "cleared" | "pending") {
    const key = `${to}-${item.team}`;
    setBusy(key);
    setFlash(null);
    setProblem(null);
    const r = await changeClearance(api, id, item.team, to, null);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      refocus(key);
      return setProblem(exitRefusal(r));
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
    if (e.key === "ArrowUp" && position.index > 0)
      (e.preventDefault(), onMove(-1));
    if (e.key === "ArrowDown" && position.index < position.total - 1)
      (e.preventDefault(), onMove(1));
  }

  const tabs: [Tab, string][] = [
    ["clearance", "Clearance"],
    ...(manages
      ? [
          ["interview", "Exit interview"] as [Tab, string],
          ["settlement", "Full & final"] as [Tab, string],
        ]
      : []),
    ["details", "Details"],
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
      state.kind === "loading" ? (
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
          <ol aria-label="Clearance" className="grid gap-1">
            {TEAMS.map(([team, label, sub]) => {
              const it = x.clearance.find((i) => i.team === team);
              if (!it) return null;
              const [word, tone] = CLEARANCE_WORDS[it.state];
              return (
                <li
                  key={team}
                  className={cn(
                    "grid gap-2 rounded-lg px-2.5 py-2",
                    it.state === "pending" && it.canChange && "bg-ac-surface-2",
                  )}
                >
                  <div className="flex items-start gap-3">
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
                    <div className="flex flex-wrap gap-2 pl-9">
                      {it.state !== "cleared" && (
                        <button
                          type="button"
                          data-act={`cleared-${team}`}
                          disabled={busy !== null}
                          className={cn(primaryClass, "h-7 px-2.5 text-[12px]")}
                          onClick={() => void clear(it, "cleared")}
                        >
                          <Check aria-hidden="true" className="size-3.5" />
                          {`Mark ${label} cleared`}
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
                          <RotateCcw aria-hidden="true" className="size-3.5" />
                          {`Undo ${label}`}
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
              <SquarePen aria-hidden="true" className="size-3.5" />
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
            <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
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
                  {x && <StatusChip status={x.status} />}
                </div>
                <DialogDescription asChild>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {x ? (
                      <>
                        <span>{`${roleLine(x) || "No branch or designation"} • ${TYPE_WORDS[x.separationType]}`}</span>
                        <span className="inline-flex h-[22px] items-center rounded-full bg-ac-surface-2 px-2 text-[11.5px] font-semibold text-ac-fg-2 tabular-nums">{`LWD ${dayWords(x.finalLastWorkingDay ?? x.requestedLastWorkingDay)}`}</span>
                      </>
                    ) : (
                      <span>Loading</span>
                    )}
                  </div>
                </DialogDescription>
              </div>
            </div>
            {x && (x.canConfirm || x.canCancel) && (
              <div
                role="group"
                aria-label="Actions"
                className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3"
              >
                {actions}
              </div>
            )}
            <div
              role="tablist"
              aria-label="Exit"
              onKeyDown={tabKeys}
              className="flex gap-1 overflow-x-auto border-b border-ac-border px-3"
            >
              {tabs.map(([t, label]) => (
                <button
                  key={t}
                  id={`${tabsId}-tab-${t}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  aria-controls={`${tabsId}-pane`}
                  tabIndex={tab === t ? 0 : -1}
                  onClick={() => setTab(t)}
                  className={cn(
                    "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    tab === t
                      ? "border-ac-primary text-ac-fg"
                      : "border-transparent text-ac-muted hover:text-ac-fg",
                  )}
                >
                  {label}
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
              {flash && <FlashMessage flash={flash} />}
              {problem && <Problem>{problem}</Problem>}
              {body}
            </div>
            <div className="flex items-center gap-2 border-t border-ac-border px-5 py-2.5 text-[12px] text-ac-muted">
              <span className="flex-1 tabular-nums">
                {position.index + 1} of {position.total}
              </span>
              <button
                type="button"
                className={cn(buttonClass, "h-7 px-2")}
                aria-label="Previous exit"
                disabled={position.index === 0}
                onClick={() => onMove(-1)}
              >
                <ChevronUp aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                className={cn(buttonClass, "h-7 px-2")}
                aria-label="Next exit"
                disabled={position.index >= position.total - 1}
                onClick={() => onMove(1)}
              >
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </button>
            </div>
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
