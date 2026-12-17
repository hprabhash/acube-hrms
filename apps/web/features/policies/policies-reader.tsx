"use client";
// Policies, everyone's reader (IMP-177; owner decision 2026-12-16 item 27; PORT-004; Handbook.dc.html
// "Please acknowledge version 4.2" L1031-1044): the company's policy documents, each with its latest
// version as a PDF to open, and the acknowledgement of each new version: a checkbox, then
// Acknowledge; once done, when. Documents waiting for the reader come first. The API decides what
// each person sees and checks every acknowledgement again.
import { useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, CircleCheck, FileText } from "lucide-react";
import { Busy, EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { formatSize } from "@/features/files/upload";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { formatDate } from "@/features/security/format";
import { CONFLICTS, acknowledgePolicy, categoryLabel, myPolicies, type PolicyFeedItem } from "./policies-client";

/** Opens a document's PDF through a short-lived link (only an http(s) one). */
export function useOpenPdf(api: ApiClient, openUrl: (url: string) => void) {
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function open(fileId: string) {
    setProblem(null);
    setOpening(fileId);
    const r = await downloadLink(api, fileId);
    setOpening(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setProblem(r.kind === "ok" ? "The download link could not be opened." : failMessage(r));
  }
  return { opening, problem, open };
}

function PolicyCard({
  item,
  timeZone,
  opening,
  onOpen,
  onAcknowledged,
  api,
}: {
  item: PolicyFeedItem;
  timeZone: string;
  opening: boolean;
  onOpen: () => void;
  onAcknowledged: (p: PolicyFeedItem) => void;
  api: ApiClient;
}) {
  const id = useId();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const v = item.current;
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
            {categoryLabel(item.category)} · Version {v.versionNumber} · effective {dayLabel(v.effectiveFrom)}
          </p>
          <h2 id={`${id}-t`} className="text-[16px] leading-6 font-semibold break-words text-ac-fg">
            {item.title}
          </h2>
          {item.description && <p className="text-[13px] break-words text-ac-fg-2">{item.description}</p>}
        </div>
        <button type="button" className={buttonClass} disabled={opening} onClick={onOpen} aria-label={`Open PDF: ${item.title}, version ${v.versionNumber}`}>
          <FileText aria-hidden="true" className="size-4" />
          <Busy busy={opening} label="Opening…">
            Open PDF
          </Busy>
        </button>
      </div>
      <p className="text-[12px] text-ac-muted">
        {v.file.originalName} · {formatSize(v.file.sizeBytes)} · published {formatDate(v.publishedAt, timeZone)}
        {v.changeSummary ? ` · What changed: ${v.changeSummary}` : ""}
      </p>
      {waiting && (
        <div className="grid gap-3 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-4 py-3">
          <p className="text-[14px] font-semibold text-ac-fg">Please acknowledge version {v.versionNumber}</p>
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
                I have read and understood version {v.versionNumber} of {item.title}.
              </span>
            </label>
            <button type="submit" className={primaryClass} disabled={!agree || busy}>
              <Busy busy={busy} label="Recording…">
                Acknowledge
              </Busy>
            </button>
          </form>
        </div>
      )}
      {item.acknowledgementRequired && item.acknowledgedAt && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-success" />
          You acknowledged version {v.versionNumber} on {formatDate(item.acknowledgedAt, timeZone)}.
        </p>
      )}
    </li>
  );
}

export function PoliciesReader({
  api,
  timeZone,
  openUrl = (url) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url),
}: {
  api: ApiClient;
  timeZone: string;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => myPolicies(api), [api]);
  const [done, setDone] = useState<Record<string, PolicyFeedItem>>({});
  const pdf = useOpenPdf(api, openUrl);
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading policies" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const items = state.data.data.map((p) => done[p.id] ?? p);
  if (items.length === 0)
    return <EmptyState title="No policies yet">When HR publishes the handbook or a policy, it appears here for you to read and acknowledge.</EmptyState>;
  const waiting = items.filter((p) => p.acknowledgementRequired && !p.acknowledgedAt).length;
  return (
    <div className="grid gap-4">
      <p role="status" className="text-[13px] text-ac-fg-2">
        {waiting === 0
          ? "You're up to date: nothing waits for your acknowledgement."
          : `${waiting} ${waiting === 1 ? "document waits" : "documents wait"} for your acknowledgement.`}
      </p>
      {pdf.problem && <ErrorState message={pdf.problem} />}
      <ul className="grid gap-3" aria-label="Policy documents">
        {items.map((p) => (
          <PolicyCard
            key={p.id}
            item={p}
            api={api}
            timeZone={timeZone}
            opening={pdf.opening === p.current.file.id}
            onOpen={() => void pdf.open(p.current.file.id)}
            onAcknowledged={(next) => setDone((d) => ({ ...d, [next.id]: next }))}
          />
        ))}
      </ul>
    </div>
  );
}
