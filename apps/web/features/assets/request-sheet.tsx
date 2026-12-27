"use client";
// An asset request's side sheet (MyAssets.dc.html sheetVals L2646-2661; UX-E-116, UX-E-120,
// UX-E-122): the device or the kind as the title, the stage as the badge, "{kind} · Raised {day}",
// the caller's actions, and two tabs. Overview: a note when the request was rejected, cancelled or
// is ready, the stages as steps, and the details. Activity: when it was raised, the last update and
// IT's note. Everything comes from the request the list already returned (AssetRequest): it has no
// request number, branch, assignee or history of its own, so the design's code, branch chip,
// "Assigned to" and per-step names and dates are not drawn, and "Message IT" has no operation.
import type { ReactNode } from "react";
import { Plus, RefreshCw, Undo2, Wrench } from "lucide-react";
import { StatusPill } from "@/components/app/kit";
import { KIND_WORDS, REQUEST_STATUS_WORDS, TRACK, URGENCY_WORDS, longDay, requestTone, type AssetRequest } from "./assets-client";
import { RecordSheet, SheetAlert, SheetKv, SheetSection, SheetSteps, type SheetStep } from "./record-sheet";

// The type tile (L2635): Wrench, RefreshCw, Plus, and Undo2 for a return.
export const KIND_ICON = { repair: Wrench, replacement: RefreshCw, new_item: Plus, return: Undo2 } as const;

const dayOf = (iso: string) => longDay(iso.slice(0, 10));

/** The stages as the sheet's steps. A rejected request stops at the review; a cancelled one after
 * it was submitted. */
export function requestSteps(q: AssetRequest, by: string): SheetStep[] {
  const at = TRACK.indexOf(q.status);
  return TRACK.map((s, i): SheetStep => {
    if (i === 0) return { label: REQUEST_STATUS_WORDS.submitted, sub: `By ${by}`, when: dayOf(q.createdAt), state: "done" };
    if (q.status === "rejected") return i === 1 ? { label: "Reviewed by IT", sub: "Rejected", state: "fail" } : { label: REQUEST_STATUS_WORDS[s], state: "todo" };
    if (q.status === "cancelled") return { label: REQUEST_STATUS_WORDS[s], state: "todo" };
    // The last stage reached is where the request is now; Closed is the end, so it is done.
    return { label: REQUEST_STATUS_WORDS[s], state: i < at || (i === at && s === "closed") ? "done" : i === at ? "current" : "todo" };
  });
}

export function RequestSheet({
  request: q,
  viewer,
  actions,
  problem,
  onClose,
}: {
  request: AssetRequest;
  /** The person who raised it, or IT looking at someone's request. */
  viewer: "requester" | "it";
  actions?: ReactNode;
  problem?: string | null;
  onClose: () => void;
}) {
  const mine = viewer === "requester";
  const by = mine ? "you" : q.employee.displayName;
  const activity: [string, string][] = [
    ["Raised", `${dayOf(q.createdAt)} · by ${by}`],
    ["Last update", `${REQUEST_STATUS_WORDS[q.status]} · ${dayOf(q.updatedAt)}`],
    ...(q.resolutionNote ? [["IT's note", q.resolutionNote] as [string, string]] : []),
  ];
  const overview = (
    <>
      {q.status === "rejected" && (
        <SheetAlert tone="error" title="Rejected">
          {q.resolutionNote ?? undefined}
        </SheetAlert>
      )}
      {q.status === "ready" && (
        <SheetAlert tone="success" title="Ready for pickup">
          {q.resolutionNote ?? undefined}
        </SheetAlert>
      )}
      {q.loaner?.overdue && (
        <SheetAlert tone="warning" title="Loaner overdue">
          {`${q.loaner.asset.name} was due back on ${longDay(q.loaner.returnBy)}.`}
        </SheetAlert>
      )}
      {q.status === "cancelled" && (
        <SheetAlert tone="warning" title="Cancelled">
          {mine ? "You withdrew this request." : `${q.employee.displayName} withdrew this request.`}
        </SheetAlert>
      )}
      <SheetSteps steps={requestSteps(q, by)} />
      <SheetSection title="Details">
        <SheetKv k="Issue" v={q.details} />
        <SheetKv k="Asset" v={q.asset?.name ?? "Not yet assigned"} />
        {q.asset && <SheetKv k="Asset tag" v={q.asset.tag} mono />}
        <SheetKv k="Type" v={KIND_WORDS[q.kind]} />
        <SheetKv k="Urgency" v={URGENCY_WORDS[q.urgency]} />
        {/* D-78 (9): the last day of its SLA, and when it closed. */}
        {q.dueOn && q.status !== "closed" && <SheetKv k="Due by" v={longDay(q.dueOn)} />}
        {q.closedAt && <SheetKv k="Closed on" v={dayOf(q.closedAt)} />}
        {/* D-80 (12): the loaner asked for, and the one handed over. */}
        {q.loaner ? (
          <>
            <SheetKv k="Loaner" v={`${q.loaner.asset.name} · ${q.loaner.asset.tag}`} />
            <SheetKv k={q.loaner.returnedOn ? "Returned" : "Back by"} v={longDay(q.loaner.returnedOn ?? q.loaner.returnBy)} />
          </>
        ) : (
          q.loanerWanted && <SheetKv k="Loaner" v="Asked for; IT hands one over when a device is free." />
        )}
        {!mine && <SheetKv k="Employee" v={`${q.employee.displayName} · ${q.employee.employeeCode}`} />}
      </SheetSection>
    </>
  );
  return (
    <RecordSheet
      label="Request"
      icon={KIND_ICON[q.kind]}
      title={q.asset?.name ?? KIND_WORDS[q.kind]}
      badge={<StatusPill status={requestTone(q.status)} label={REQUEST_STATUS_WORDS[q.status]} />}
      meta={<span>{`${KIND_WORDS[q.kind]} · Raised ${dayOf(q.createdAt)}`}</span>}
      actions={actions}
      problem={problem}
      onClose={onClose}
      tabs={[
        { id: "overview", label: "Overview", icon: "info", content: overview },
        {
          id: "activity",
          label: "Activity",
          icon: "clock",
          count: activity.length,
          content: (
            <SheetSection title="Activity">
              {activity.map(([k, v]) => (
                <SheetKv key={k} k={k} v={v} />
              ))}
            </SheetSection>
          ),
        },
      ]}
    />
  );
}
