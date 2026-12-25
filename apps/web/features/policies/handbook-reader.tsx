"use client";
// The handbook reader (D-66, D-67; Handbook.dc.html Read pane L1026-1175; audit G1-G6, G9-G11,
// UX-E-001 to UX-E-007, UX-E-013). One version of a document read in the app: a header card with
// the version, its status and Download PDF; the sticky chapter list with search and the reader's own
// "N of M read"; the chapter as an article drawn from its markup (React elements and text only,
// handbook-markup.tsx), with Updated markers and change notes and previous/next; each chapter
// recorded as read once when it is opened (never in HR's preview); Acknowledge waiting until every
// updated chapter is read (the API checks again: 409 chapters_unread); and the document's versions,
// each with View and its PDF. Printing prints the article only (.print-sheet, app/globals.css).
// Below 900px the chapter list becomes a select above the article.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, Download, FileText, Info, Printer, Search, TriangleAlert, Users } from "lucide-react";
import { Busy, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { saveFile } from "@/lib/save-file";
import { cn } from "@/lib/utils";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { formatDate } from "@/features/security/format";
import { ChapterBody, bodyText } from "./handbook-markup";
import {
  CONFLICTS,
  VERSION_STATUS,
  acknowledgePolicy,
  audienceLine,
  downloadPolicyVersionPdf,
  dueLine,
  getPolicyVersionText,
  listPolicyVersions,
  pdfName,
  recordPolicyChapterRead,
  versionName,
  type PolicyChapter,
  type PolicyFeedItem,
  type PolicyVersionEntry,
  type PolicyVersionText,
} from "./policies-client";
import { useOpenPdf } from "./open-pdf";

const defaultOpen = (url: string) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url);

/** A version's PDF: drawn from its chapters, else its uploaded file (409 use_file_download). */
export function useVersionPdf(api: ApiClient, documentId: string, openUrl: (url: string) => void) {
  const file = useOpenPdf(api, openUrl);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function download(v: Pick<PolicyVersionEntry, "id" | "label" | "versionNumber" | "chapterCount" | "file">, title: string) {
    setProblem(null);
    if (!v.chapterCount && v.file) return file.open(v.file.id);
    setBusy(v.id);
    const r = await downloadPolicyVersionPdf(api, documentId, v.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return saveFile(pdfName(title, v), r.data);
    if (r.kind === "conflict" && r.code === "use_file_download" && v.file) return file.open(v.file.id);
    setProblem(r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : "We couldn't download the PDF. Try again.");
  }
  return { busy: busy ?? file.opening, problem: problem ?? file.problem, download };
}

const minutes = (body: string) => Math.max(1, Math.ceil(bodyText(body).split(" ").length / 200));

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
      {children}
    </p>
  );
}

/** The acknowledgement banner (UX-E-005): progress, a step per updated chapter, then Acknowledge. */
function AcknowledgeBanner({
  api,
  text,
  chapters,
  today,
  onAcknowledged,
  onRefused,
}: {
  api: ApiClient;
  text: PolicyVersionText;
  chapters: (PolicyChapter & { isRead: boolean })[];
  today: string;
  onAcknowledged: (p: PolicyFeedItem) => void;
  onRefused: () => void;
}) {
  const id = useId();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const v = text.version;
  const name = `version ${v.label || v.versionNumber}`;
  const updated = chapters.filter((c) => c.changed);
  const unread = updated.filter((c) => !c.isRead);
  const progress =
    updated.length === 0
      ? "Read the version, then confirm below."
      : unread.length > 0
        ? `Read every updated chapter first (${updated.length - unread.length} of ${updated.length} read). Next: ${unread
            .slice(0, 2)
            .map((c) => c.title)
            .join(", ")}.`
        : "You've read every updated chapter. Confirm below to finish.";
  const locked = unread.length > 0;

  async function acknowledge() {
    setProblem(null);
    setBusy(true);
    const r = await acknowledgePolicy(api, text.documentId, v.id);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onAcknowledged(r.data);
    setProblem(r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));
    if (r.kind === "conflict" && r.code === "chapters_unread") {
      setAgree(false);
      onRefused();
    }
  }

  return (
    <section aria-labelledby={`${id}-t`} className="flex flex-wrap items-center gap-x-5 gap-y-3.5 rounded-[10px] border border-ac-warning bg-ac-warning-soft px-[18px] py-4 print:hidden">
      <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-full bg-ac-card text-ac-warning">
        <TriangleAlert className="size-[18px]" strokeWidth={1.75} />
      </span>
      <div className="grid min-w-0 flex-[1_1_280px] gap-0.5">
        <h3 id={`${id}-t`} className="text-[14px] font-semibold text-ac-fg">
          Please acknowledge {name}
        </h3>
        {v.dueOn && <p className={cn("text-[13px]", v.dueOn < today ? "font-medium text-ac-error" : "text-ac-fg-2")}>{dueLine(v.dueOn, today)}</p>}
        <p id={`${id}-p`} className="text-[13px] text-ac-fg-2">
          {progress}
        </p>
        {updated.length > 0 && (
          <div aria-hidden="true" className="mt-2 flex flex-wrap gap-1">
            {updated.map((c) => (
              <span key={c.id} className={cn("h-1 w-12 rounded-[2px] transition-colors duration-300", c.isRead ? "bg-ac-success" : "bg-ac-border-strong")} />
            ))}
          </div>
        )}
        {problem && (
          <p role="alert" className="mt-2 flex items-start gap-2 text-[13px] text-ac-fg">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
            {problem}
          </p>
        )}
      </div>
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (agree && !locked && !busy) void acknowledge();
        }}
      >
        <label className={cn("flex min-w-0 items-start gap-2 text-[13px] text-ac-fg", locked && "opacity-60")}>
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-ac-primary"
            checked={agree && !locked}
            disabled={locked || busy}
            aria-describedby={`${id}-p`}
            onChange={(e) => setAgree(e.target.checked)}
          />
          <span>
            I have read and understood {name} of {text.documentTitle}.
          </span>
        </label>
        <button type="submit" className={primaryClass} disabled={!agree || locked || busy}>
          <Busy busy={busy} label="Recording…" icon={Check} iconClassName="size-3.5" iconStroke={2.25}>
            Acknowledge
          </Busy>
        </button>
      </form>
    </section>
  );
}

/** One version's text: the chapter list, the article, and the acknowledgement. */
function VersionText({
  api,
  text,
  asked,
  preview,
  timeZone,
  today,
  onAcknowledged,
  reload,
}: {
  api: ApiClient;
  text: PolicyVersionText;
  asked: boolean;
  preview: boolean;
  timeZone: string;
  today: string;
  onAcknowledged?: (p: PolicyFeedItem) => void;
  reload: () => void;
}) {
  const id = useId();
  const v = text.version;
  const [readHere, setReadHere] = useState<Set<string>>(() => new Set());
  const sent = useRef(new Set<string>());
  const [ackAt, setAckAt] = useState<string | null>(text.acknowledgedAt);
  const chapters = useMemo(() => text.chapters.map((c) => ({ ...c, isRead: c.read || readHere.has(c.id) })), [text.chapters, readHere]);
  // The reader starts at the first updated chapter not yet read (Handbook.dc.html); HR's preview at the first.
  const first = (preview ? undefined : chapters.find((c) => c.changed && !c.isRead)) ?? chapters[0];
  const [openId, setOpenId] = useState<string | undefined>(first?.id);
  const [q, setQ] = useState("");
  const moved = useRef(false);
  const index = Math.max(0, chapters.findIndex((c) => c.id === openId));
  const ch = chapters[index];
  const total = chapters.length;
  const readCount = chapters.filter((c) => c.isRead).length;

  // D-67: a chapter opened is recorded once; again changes nothing. Never in HR's preview.
  useEffect(() => {
    if (preview || !ch || ch.read || sent.current.has(ch.id)) return;
    sent.current.add(ch.id);
    const chapterId = ch.id;
    void recordPolicyChapterRead(api, text.documentId, v.id, chapterId).then((r) => {
      if (r.kind === "ok") setReadHere((s) => new Set(s).add(chapterId));
      else sent.current.delete(chapterId);
    });
  }, [api, preview, ch, text.documentId, v.id]);

  // A chapter chosen by the reader takes the focus to its title (not on first opening).
  useEffect(() => {
    if (!moved.current) return;
    const h = document.getElementById(`${id}-ch`);
    h?.focus({ preventScroll: true });
    h?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [openId, id]);
  const open = (cid: string) => {
    moved.current = true;
    setOpenId(cid);
  };

  const needle = q.trim().toLowerCase();
  const haystack = useMemo(() => new Map(chapters.map((c) => [c.id, `${c.title} ${bodyText(c.body)} ${c.changeNote ?? ""}`.toLowerCase()])), [chapters]);
  const shown = needle ? chapters.filter((c) => haystack.get(c.id)!.includes(needle)) : chapters;
  const updatedIn = `Updated in ${v.label || `version ${v.versionNumber}`}`;
  const prev = chapters[index - 1];
  const next = chapters[index + 1];
  const showAck = asked && !preview && text.acknowledgementRequired;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {showAck &&
        (ackAt ? (
          <p role="status" className="flex items-center gap-3 rounded-[10px] border border-ac-border bg-ac-card px-4 py-3 text-[13px] text-ac-fg-2">
            <span aria-hidden="true" className="grid size-[26px] flex-none place-items-center rounded-full bg-ac-success-soft text-ac-success">
              <Check className="size-3.5" strokeWidth={2.5} />
            </span>
            <span>
              <strong className="font-semibold text-ac-fg">You acknowledged version {v.label || v.versionNumber}</strong> on {formatDate(ackAt, timeZone)}.
            </span>
          </p>
        ) : (
          <AcknowledgeBanner
            api={api}
            text={text}
            chapters={chapters}
            today={today}
            onRefused={reload}
            onAcknowledged={(p) => {
              setAckAt(p.acknowledgedAt ?? new Date().toISOString());
              onAcknowledged?.(p);
            }}
          />
        ))}

      <div className="flex min-w-0 flex-col gap-6 min-[900px]:flex-row min-[900px]:items-start">
        <nav
          aria-label="Chapters"
          className={cn(
            cardClass,
            "flex min-w-0 flex-col overflow-hidden print:hidden min-[900px]:sticky min-[900px]:top-[84px] min-[900px]:max-h-[calc(100vh-108px)] min-[900px]:w-[290px] min-[900px]:flex-none",
          )}
        >
          <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] leading-5 font-semibold text-ac-fg">Chapters</h3>
              <p className="mt-0.5 text-[12.5px] leading-[18px] text-ac-muted">
                {preview ? `${versionName(v)} · ${total} ${total === 1 ? "chapter" : "chapters"}` : `${versionName(v)} · ${readCount} of ${total} read`}
              </p>
            </div>
            <span className="h-5 rounded-[10px] border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2 num">{total}</span>
          </div>
          <div className="px-2.5 pt-2.5 pb-0.5">
            <label className="flex h-[34px] items-center gap-2 rounded-[9px] border border-ac-input bg-ac-card px-2.5 text-ac-muted focus-within:border-ac-ring focus-within:ring-[3px] focus-within:ring-ac-ring/30">
              <Search aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
              <input
                type="search"
                aria-label="Search the handbook"
                placeholder="Search the handbook"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none placeholder:text-ac-muted"
              />
            </label>
            <p role="status" className="mx-1 mt-1.5 text-[12px] text-ac-muted empty:hidden">
              {needle ? (shown.length ? `${shown.length} ${shown.length === 1 ? "chapter mentions" : "chapters mention"} “${q.trim()}”` : `No chapter mentions “${q.trim()}”.`) : ""}
            </p>
          </div>
          <div className="px-2.5 pt-1 pb-2.5 min-[900px]:hidden">
            <label htmlFor={`${id}-sel`} className="sr-only">
              Go to chapter
            </label>
            <select id={`${id}-sel`} value={ch?.id} onChange={(e) => open(e.target.value)} className="h-10 w-full rounded-lg border border-ac-input bg-ac-card px-3 text-[14px] text-ac-fg">
              {(shown.length ? shown : chapters).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ordinal}. {c.title}
                  {c.changed ? " · updated" : ""}
                  {!preview && c.isRead ? " · read" : ""}
                </option>
              ))}
            </select>
          </div>
          <ul className="hidden min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-1.5 pb-2 min-[900px]:block">
            {shown.map((c) => {
              const on = c.id === ch?.id;
              return (
                <li key={c.id} className="relative mt-px first:mt-0">
                  {on && <span aria-hidden="true" className="absolute top-[9px] bottom-[9px] left-0 w-[3px] rounded-r-[2px] bg-ac-primary" />}
                  <button
                    type="button"
                    aria-current={on ? "true" : undefined}
                    onClick={() => open(c.id)}
                    className={cn(
                      "flex w-full min-w-0 items-center gap-2.5 rounded-lg py-2 pr-1.5 pl-3 text-left text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:bg-ac-surface-2 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                      on && "bg-ac-primary-soft hover:bg-ac-primary-soft",
                    )}
                  >
                    <span aria-hidden="true" className={cn("grid size-[26px] flex-none place-items-center rounded-[7px] text-[11.5px] font-semibold num", on ? "bg-ac-card text-ac-primary" : "bg-ac-surface-2 text-ac-fg-2")}>
                      {c.ordinal}
                    </span>
                    <span className={cn("min-w-0 flex-1 truncate text-[13px]", on ? "font-semibold" : "font-medium")}>{c.title}</span>
                    {c.changed && <span className="inline-flex h-[18px] items-center rounded-[5px] bg-ac-warning-soft px-1.5 text-[10.5px] font-semibold whitespace-nowrap text-ac-warning">Updated</span>}
                    {!preview && c.isRead && (
                      <span className="grid text-ac-success">
                        <Check aria-hidden="true" className="size-3.5" strokeWidth={2.25} />
                        <span className="sr-only">, read</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {needle && shown.length === 0 && <li className="px-2.5 py-6 text-center text-[12.5px] text-ac-muted">Try another word.</li>}
          </ul>
        </nav>

        {ch && (
          <article aria-labelledby={`${id}-ch`} className="print-sheet min-w-0 flex-[999_1_560px] overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-(--ac-shadow) print:border-0 print:shadow-none">
            <header className="border-b border-ac-border bg-linear-to-b from-ac-surface-2 to-ac-card px-5 pt-7 pb-5 sm:px-10">
              <p className="mb-2 hidden text-[12px] text-ac-muted print:block">
                {text.documentTitle} · {versionName(v)} · effective {dayLabel(v.effectiveFrom)}
              </p>
              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-semibold text-ac-muted num">
                  Chapter {index + 1} of {total}
                </span>
                <span className="text-[12px] text-ac-muted">· {minutes(ch.body)} min read</span>
                {ch.changed && <span className="h-5 rounded-[4px] bg-ac-warning-soft px-[7px] text-[11px] leading-5 font-semibold text-ac-warning">{updatedIn}</span>}
              </div>
              <h3 id={`${id}-ch`} tabIndex={-1} className="text-[26px] leading-[34px] font-semibold tracking-[-.01em] break-words text-ac-fg outline-none">
                {ch.title}
              </h3>
            </header>
            <div className="max-w-[820px] px-5 pt-2 pb-7 sm:px-10">
              {ch.changed && ch.changeNote && (
                <p className="mt-5 flex gap-2.5 rounded-lg border border-dashed border-ac-warning px-3.5 py-3 text-[13px] text-ac-fg-2">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-warning" strokeWidth={1.75} />
                  <span>
                    <strong className="font-semibold text-ac-fg">What changed:</strong> {ch.changeNote}
                  </span>
                </p>
              )}
              <div className="mt-5">
                <ChapterBody body={ch.body} headingLevel={4} />
              </div>
            </div>
            <footer className="flex flex-wrap items-center gap-3 border-t border-ac-border bg-ac-surface-2 px-5 py-4 print:hidden sm:px-10">
              <button type="button" className={buttonClass} disabled={!prev} aria-label={prev ? `Previous chapter: ${prev.title}` : "Previous chapter"} onClick={() => prev && open(prev.id)}>
                <ArrowLeft aria-hidden="true" className="size-4" />
                <span className="max-w-[200px] truncate">{prev?.title ?? "Previous"}</span>
              </button>
              <span className="flex-1" />
              <button type="button" className={buttonClass} disabled={!next} aria-label={next ? `Next chapter: ${next.title}` : "Next chapter"} onClick={() => next && open(next.id)}>
                <span className="max-w-[200px] truncate">{next?.title ?? "Next"}</span>
                <ArrowRight aria-hidden="true" className="size-4" />
              </button>
            </footer>
          </article>
        )}
      </div>
    </div>
  );
}

/** The document's versions, newest first (G10, UX-E-009): each with View and its PDF. */
function VersionList({
  api,
  documentId,
  showing,
  timeZone,
  onView,
  pdf,
  title,
}: {
  api: ApiClient;
  documentId: string;
  showing: string;
  timeZone: string;
  onView: (versionId: string) => void;
  pdf: ReturnType<typeof useVersionPdf>;
  title: string;
}) {
  const id = useId();
  const [state, reload] = useLoad(() => listPolicyVersions(api, documentId), [api, documentId]);
  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4 print:hidden")}>
      <h3 id={`${id}-h`} className="text-[15px] font-semibold text-ac-fg">
        Versions
      </h3>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading the versions" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <ul className="grid gap-2">
          {state.data.data.map((x) => {
            const name = versionName(x);
            const s = VERSION_STATUS[x.status];
            return (
              <li key={x.id} aria-labelledby={`${id}-${x.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-ac-border px-3 py-2.5 text-[13px]">
                <div className="grid min-w-0 flex-[1_1_260px] gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span id={`${id}-${x.id}`} className="font-medium text-ac-fg">
                      {name}
                    </span>
                    <StatusPill status={s.pill} label={s.label} />
                  </span>
                  <span className="text-[12px] text-ac-muted">
                    Effective {dayLabel(x.effectiveFrom)} · published {formatDate(x.publishedAt, timeZone)}
                    {x.publishedBy ? ` by ${x.publishedBy}` : ""} · {x.chapterCount ? `${x.chapterCount} ${x.chapterCount === 1 ? "chapter" : "chapters"}` : "PDF"}
                  </span>
                  {x.changeSummary && <span className="break-words text-ac-fg-2">{x.changeSummary}</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {x.id === showing ? (
                    <span className="inline-flex h-8 items-center px-2 text-[12px] font-medium text-ac-muted">Reading</span>
                  ) : (
                    <button type="button" className={buttonClass} aria-label={`View: ${name}`} onClick={() => onView(x.id)}>
                      View
                    </button>
                  )}
                  <button
                    type="button"
                    className={buttonClass}
                    aria-label={`PDF: ${name}`}
                    disabled={pdf.busy !== null}
                    onClick={() => void pdf.download(x, x.title ?? title)}
                  >
                    <Busy busy={pdf.busy === x.id || (!!x.file && pdf.busy === x.file.id)} label="Preparing the PDF…" icon={Download} iconClassName="size-3.5">
                      PDF
                    </Busy>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function HandbookReader({
  api,
  documentId,
  versionId: firstVersion,
  askedVersionId,
  preview = false,
  timeZone,
  today,
  onBack,
  onAcknowledged,
  openUrl = defaultOpen,
}: {
  api: ApiClient;
  documentId: string;
  versionId: string;
  /** The version the reader is asked to acknowledge (the feed's upcoming, else current). */
  askedVersionId?: string;
  /** HR's preview: no reads are recorded and no acknowledgement is asked. */
  preview?: boolean;
  timeZone: string;
  today: string;
  onBack?: () => void;
  onAcknowledged?: (p: PolicyFeedItem) => void;
  openUrl?: (url: string) => void;
}) {
  const heroId = useId();
  const [versionId, setVersionId] = useState(firstVersion);
  const [state, reload] = useLoad(() => getPolicyVersionText(api, documentId, versionId), [api, documentId, versionId]);
  const pdf = useVersionPdf(api, documentId, openUrl);
  const back = onBack && (
    <button type="button" className={buttonClass} onClick={onBack}>
      <ArrowLeft aria-hidden="true" className="size-4" />
      All policies
    </button>
  );
  if (state.kind === "loading")
    return (
      <div className="grid gap-4">
        {back && <div>{back}</div>}
        <LoadingRows rows={4} label="Loading the document" />
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className="grid gap-4">
        {back && <div>{back}</div>}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </div>
    );
  const t = state.data;
  const v = t.version;
  const s = VERSION_STATUS[v.status];
  const title = v.title ?? t.documentTitle;

  const meta = (
    <>
      <span>
        {versionName(v)} · effective {dayLabel(v.effectiveFrom)}
        {v.publishedBy ? ` · published by ${v.publishedBy}` : ""}
      </span>
      <StatusPill status={s.pill} label={s.label} />
    </>
  );
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {back}
      {t.chapters.length > 0 && (
        <button type="button" className={buttonClass} onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-4" />
          Print
        </button>
      )}
      <button type="button" className={preview ? buttonClass : primaryClass} disabled={pdf.busy !== null} onClick={() => void pdf.download(v, title)}>
        <Busy busy={pdf.busy !== null} label="Preparing the PDF…" icon={Download}>
          Download PDF
        </Busy>
      </button>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {preview ? (
        // HR's preview sits inside the document card, which carries the title.
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <p className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-ac-muted">
            {meta}
            <span>· a preview: no reads are recorded</span>
          </p>
          {actions}
        </div>
      ) : (
        <section aria-labelledby={heroId} className="rounded-[14px] border border-ac-border bg-ac-card px-5 py-[18px] shadow-(--ac-shadow) print:hidden">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-[1_1_360px]">
              <p className="mb-0.5 flex flex-wrap items-center gap-2 text-[12px] font-medium text-ac-muted">{meta}</p>
              <h2 id={heroId} className="text-[24px] leading-8 font-semibold tracking-[-.01em] break-words text-ac-fg">
                {title}
              </h2>
              <p className="mt-2.5 inline-flex max-w-full items-center gap-2 rounded-full border border-ac-primary/20 bg-ac-primary-soft py-[5px] pr-3 pl-1.5 text-[12.5px] leading-[18px] text-ac-fg-2">
                <span aria-hidden="true" className="grid size-[22px] flex-none place-items-center rounded-full bg-ac-card text-ac-primary">
                  <Users className="size-3" />
                </span>
                <span className="min-w-0 break-words">Applies to {audienceLine(v.audience).replace(/^Everyone$/, "everyone")}</span>
              </p>
              {v.changeSummary && <p className="mt-2 text-[13px] break-words text-ac-fg-2">What changed: {v.changeSummary}</p>}
            </div>
            {actions}
          </div>
        </section>
      )}
      {pdf.problem && <Problem>{pdf.problem}</Problem>}
      {t.chapters.length === 0 ? (
        <section className={cn(cardClass, "flex flex-wrap items-center gap-3 px-5 py-4")}>
          <FileText aria-hidden="true" className="size-5 text-ac-muted" />
          <p className="min-w-0 flex-1 text-[13px] text-ac-fg-2">This version is an uploaded PDF.</p>
          {v.file && (
            <button type="button" className={buttonClass} disabled={pdf.busy !== null} onClick={() => void pdf.download(v, title)}>
              <Busy busy={pdf.busy === v.file.id} label="Opening…" icon={FileText}>
                Open PDF
              </Busy>
            </button>
          )}
        </section>
      ) : (
        <VersionText
          key={v.id}
          api={api}
          text={t}
          asked={askedVersionId === v.id}
          preview={preview}
          timeZone={timeZone}
          today={today}
          onAcknowledged={onAcknowledged}
          reload={reload}
        />
      )}
      {!preview && askedVersionId === v.id && t.acknowledgementRequired && t.chapters.length === 0 && !t.acknowledgedAt && (
        <p className="flex items-start gap-2 text-[13px] text-ac-fg-2">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
          Open the PDF, then acknowledge it from the list of policies.
        </p>
      )}
      {!preview && <VersionList api={api} documentId={documentId} showing={v.id} timeZone={timeZone} onView={setVersionId} pdf={pdf} title={t.documentTitle} />}
    </div>
  );
}
