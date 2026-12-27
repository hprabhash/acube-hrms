"use client";
// Policies, everyone's reader (IMP-177; owner decision 2026-12-16 item 27; PORT-004; Handbook.dc.html
// "Please acknowledge version 4.2" L1031-1044): the company's policy documents, each with its latest
// version as a PDF to open, and the acknowledgement of each new version: a checkbox, then
// Acknowledge; once done, when. Documents waiting for the reader come first. The API decides what
// each person sees and checks every acknowledgement again. D-66, D-67: a version written as chapters
// is read in the app (handbook-reader.tsx) and acknowledged there, once every updated chapter is
// read; a version that is only a PDF keeps Open PDF and the checkbox here.
import { useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { BookOpen, Check, CircleAlert, CircleCheck, FileText } from "lucide-react";
import { Busy, EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatSize } from "@/features/files/upload";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { formatDate } from "@/features/security/format";
import { todayIn } from "@/features/notifications/notifications-logic";
import { HandbookReader } from "./handbook-reader";
import { useOpenPdf } from "./open-pdf";
import { CONFLICTS, acknowledgePolicy, categoryLabel, dueLine, myPolicies, teamPolicies, versionName, type PolicyFeedItem, type PolicyVersion } from "./policies-client";

export { useOpenPdf };

/** Whether a version is written as chapters, to read in the app (D-66). */
const hasText = (v: PolicyVersion) => (v.chapterCount ?? 0) > 0;
const short = (v: PolicyVersion) => String(v.label || v.versionNumber);
type Reading = { documentId: string; versionId: string; askedVersionId?: string };

function PolicyCard({
  item,
  timeZone,
  today,
  opening,
  onOpen,
  onAcknowledged,
  onRead,
  api,
}: {
  item: PolicyFeedItem;
  timeZone: string;
  today: string;
  opening: string | null;
  onOpen: (fileId: string) => void;
  onAcknowledged: (p: PolicyFeedItem) => void;
  onRead: (versionId: string) => void;
  api: ApiClient;
}) {
  const id = useId();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Z-38b (D-29 (4)): the version in force, and the one asked for (a coming version, else it).
  const v = item.upcoming ?? item.current;
  const inForce = item.current;
  const waiting = item.acknowledgementRequired && !item.acknowledgedAt;

  async function acknowledge() {
    setProblem(null);
    setBusy(true);
    const r = await acknowledgePolicy(api, item.id, v.id);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onAcknowledged(r.data);
    setProblem(r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));
  }

  return (
    <li id={`policy-${item.id}`} className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")} aria-labelledby={`${id}-t`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <p className="text-[12px] font-medium text-ac-muted">
            {categoryLabel(item.category)} · {versionName(inForce)} ·{" "}
            {inForce.effectiveFrom <= today ? `in force since ${dayLabel(inForce.effectiveFrom)}` : `effective ${dayLabel(inForce.effectiveFrom)}`}
          </p>
          <h2 id={`${id}-t`} className="text-[16px] leading-6 font-semibold break-words text-ac-fg">
            {item.title}
          </h2>
          {item.description && <p className="text-[13px] break-words text-ac-fg-2">{item.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
        {hasText(inForce) && (
          <button type="button" className={buttonClass} onClick={() => onRead(inForce.id)} aria-label={`Read: ${item.title}, version ${short(inForce)}`}>
            <BookOpen aria-hidden="true" className="size-4" />
            Read
          </button>
        )}
        {inForce.file && (
        <button
          type="button"
          className={buttonClass}
          disabled={opening === inForce.file!.id}
          onClick={() => onOpen(inForce.file!.id)}
          aria-label={`Open PDF: ${item.title}, version ${short(inForce)}`}
        >
          <FileText aria-hidden="true" className="size-4" />
          <Busy busy={opening === inForce.file!.id} label="Opening…">
            Open PDF
          </Busy>
        </button>
        )}
        </div>
      </div>
      <p className="text-[12px] text-ac-muted">
        {inForce.file ? `${inForce.file.originalName} · ${formatSize(inForce.file.sizeBytes)} · ` : ""}published {formatDate(inForce.publishedAt, timeZone)}
        {inForce.changeSummary ? ` · What changed: ${inForce.changeSummary}` : ""}
      </p>
      {item.upcoming && (
        <section aria-labelledby={`${id}-u`} className="grid gap-2 rounded-lg border border-ac-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id={`${id}-u`} className="text-[14px] font-semibold text-ac-fg">
              {versionName(item.upcoming)} takes effect on {dayLabel(item.upcoming.effectiveFrom)}
            </h3>
            {hasText(item.upcoming) && !waiting && (
              <button type="button" className={buttonClass} onClick={() => onRead(item.upcoming!.id)} aria-label={`Read: ${item.title}, version ${short(item.upcoming)}`}>
                <BookOpen aria-hidden="true" className="size-4" />
                Read
              </button>
            )}
            {item.upcoming.file && (
            <button
              type="button"
              className={buttonClass}
              disabled={opening === item.upcoming.file!.id}
              onClick={() => onOpen(item.upcoming!.file!.id)}
              aria-label={`Open PDF: ${item.title}, version ${short(item.upcoming)}`}
            >
              <FileText aria-hidden="true" className="size-4" />
              <Busy busy={opening === item.upcoming.file!.id} label="Opening…">
                Open PDF
              </Busy>
            </button>
            )}
          </div>
          <p className="text-[12px] text-ac-muted">
            {versionName(inForce)} stays in force until then.
            {item.upcoming.changeSummary ? ` What changed: ${item.upcoming.changeSummary}` : ""}
          </p>
        </section>
      )}
      {waiting && (
        <div className="grid gap-3 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-4 py-3">
          <p className="text-[14px] font-semibold text-ac-fg">Please acknowledge version {short(v)}</p>
          {v.dueOn && (
            <p className={cn("text-[13px]", v.dueOn < today ? "font-medium text-ac-error" : "text-ac-fg-2")}>{dueLine(v.dueOn, today)}</p>
          )}
          {item.lastAcknowledgedVersion != null && (
            <p className="text-[12px] text-ac-fg-2">
              It replaces version {item.lastAcknowledgedVersion}, which you acknowledged. Read the new version before you acknowledge it.
            </p>
          )}
          {problem && (
            <p role="alert" className="flex items-start gap-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          {hasText(v) ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-[1_1_240px] text-[13px] text-ac-fg-2">Read the updated chapters in the app, then acknowledge it there.</p>
              <button type="button" className={primaryClass} onClick={() => onRead(v.id)} aria-label={`Read and acknowledge: ${item.title}`}>
                <BookOpen aria-hidden="true" className="size-4" />
                Read and acknowledge
              </button>
            </div>
          ) : (
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (agree && !busy) void acknowledge();
            }}
          >
            <label className="flex min-w-0 items-start gap-2 text-[13px] text-ac-fg">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ac-primary" checked={agree} disabled={busy} onChange={(e) => setAgree(e.target.checked)} />
              <span>
                I have read and understood version {short(v)} of {item.title}.
              </span>
            </label>
            <button type="submit" className={primaryClass} disabled={!agree || busy}>
              <Busy busy={busy} label="Recording…" icon={Check} iconStroke={2.25}>
                Acknowledge
              </Busy>
            </button>
          </form>
          )}
        </div>
      )}
      {item.acknowledgementRequired && item.acknowledgedAt && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-success" />
          You acknowledged version {short(v)} on {formatDate(item.acknowledgedAt, timeZone)}.
        </p>
      )}
    </li>
  );
}

/** A manager's direct reports still waiting on a policy (Z-38a, D-29 (2)); nothing when none are. */
function TeamWaiting({ api, today }: { api: ApiClient; today: string }) {
  const [state] = useLoad(() => teamPolicies(api), [api]);
  if (state.kind !== "ok" || state.data.data.length === 0) return null;
  const rows = state.data.data;
  return (
    <section aria-labelledby="policy-team-h" className={cn(cardClass, "grid min-w-0 gap-2 px-5 py-4")}>
      <h2 id="policy-team-h" className="text-[15px] font-semibold text-ac-fg">
        Your team
      </h2>
      <p className="text-[13px] text-ac-fg-2">
        {rows.length === 1 ? "One acknowledgement is" : `${rows.length} acknowledgements are`} still waiting from people who report to you.
      </p>
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={`${r.employee.id}-${r.document.id}`} className="grid min-w-0 gap-0.5 rounded-lg border border-ac-border px-3 py-2 text-[13px]">
            <span className="font-medium break-words text-ac-fg">{r.employee.displayName}</span>
            <span className="break-words text-ac-fg-2">
              {r.document.title}, version {r.versionNumber}
            </span>
            {r.dueOn && <span className={cn("text-[12px]", r.dueOn < today ? "font-medium text-ac-error" : "text-ac-muted")}>{dueLine(r.dueOn, today)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PoliciesReader({
  api,
  timeZone,
  today: givenToday,
  openUrl = (url) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url),
  openDocument,
}: {
  api: ApiClient;
  timeZone: string;
  today?: string;
  openUrl?: (url: string) => void;
  /** UX-C-032 (D-82): a document to open in the reader at once (?document=), when it has chapters. */
  openDocument?: string;
}) {
  const today = givenToday ?? todayIn(timeZone);
  const [state, reload] = useLoad(() => myPolicies(api), [api]);
  const [done, setDone] = useState<Record<string, PolicyFeedItem>>({});
  const [reading, setReading] = useState<Reading | null>(null);
  const pdf = useOpenPdf(api, openUrl);
  // Opened once, when the feed has it; Back returns to the list.
  const [opened, setOpened] = useState(!openDocument);
  if (!opened && state.kind !== "loading") {
    setOpened(true);
    const p = state.kind === "ok" ? state.data.data.find((x) => x.id === openDocument) : undefined;
    if (p && p.current.chapterCount > 0)
      setReading({ documentId: p.id, versionId: p.current.id, askedVersionId: p.acknowledgementRequired ? (p.upcoming ?? p.current).id : undefined });
  }
  if (reading)
    return (
      <HandbookReader
        key={`${reading.documentId}-${reading.versionId}`}
        api={api}
        documentId={reading.documentId}
        versionId={reading.versionId}
        askedVersionId={reading.askedVersionId}
        timeZone={timeZone}
        today={today}
        openUrl={openUrl}
        onBack={() => setReading(null)}
        onAcknowledged={(next) => setDone((d) => ({ ...d, [next.id]: next }))}
      />
    );
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading policies" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const items = state.data.data.map((p) => done[p.id] ?? p);
  if (items.length === 0)
    return (
      <div className="grid gap-4">
        <EmptyState title="No policies yet">When HR publishes the handbook or a policy, it appears here for you to read and acknowledge.</EmptyState>
        <TeamWaiting api={api} today={today} />
      </div>
    );
  const waiting = items.filter((p) => p.acknowledgementRequired && !p.acknowledgedAt).length;
  return (
    <div className="grid gap-4">
      <p role="status" className="text-[13px] text-ac-fg-2">
        {waiting === 0
          ? "You're up to date: nothing waits for your acknowledgement."
          : `${waiting} ${waiting === 1 ? "document waits" : "documents wait"} for your acknowledgement.`}
      </p>
      <ul className="grid gap-3" aria-label="Policy documents">
        {items.map((p) => (
          <PolicyCard
            key={p.id}
            item={p}
            api={api}
            timeZone={timeZone}
            today={today}
            opening={pdf.opening}
            onOpen={(fileId) => void pdf.open(fileId)}
            onAcknowledged={(next) => setDone((d) => ({ ...d, [next.id]: next }))}
            onRead={(versionId) =>
              setReading({
                documentId: p.id,
                versionId,
                askedVersionId: p.acknowledgementRequired ? (p.upcoming ?? p.current).id : undefined,
              })
            }
          />
        ))}
      </ul>
      <TeamWaiting api={api} today={today} />
    </div>
  );
}
