"use client";
// The next version's draft (D-66; Handbook.dc.html "Edit chapter … saved as a draft for the next
// version"; audit G8, G14, UX-E-011). HR prepares the next version as chapters: a title, the text in
// the handbook's markup with a short guide, whether it changed in this version and what changed, in
// order (add, remove, move). A live preview draws the chapter with the reader's own renderer. The
// draft is saved whole with its ETag (If-Match; someone else's save is a 412: reload), discarded
// after a confirmation, and published from the drawer. Never shown to employees.
import { useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ArrowDown, ArrowUp, CircleAlert, FilePlus2, Plus, RotateCcw, Save, Send, Trash2 } from "lucide-react";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, TextField, buttonClass, cardClass, dangerClass, primaryClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad, type Loaded } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import { ChapterBody } from "./handbook-markup";
import { Check, TextArea } from "./policy-fields";
import { PublishDrawer } from "./publish-drawer";
import {
  CONFLICTS,
  chapterErrors,
  chapterInputs,
  chapterPointer,
  discardPolicyDraft,
  getPolicyDraft,
  getPolicyVersionText,
  labelError,
  longTextError,
  savePolicyDraft,
  versionName,
  type ChapterErrors,
  type ChapterForm,
  type PolicyDocument,
  type PolicyDraft,
} from "./policies-client";

type Form = { label: string; summary: string; chapters: ChapterForm[] };

let seq = 0;
const key = () => `ch-${++seq}`;
const blank = (): ChapterForm => ({ key: key(), title: "", body: "", changed: true, changeNote: "" });
const fromDraft = (d: PolicyDraft): Form => ({
  label: d.versionLabel ?? "",
  summary: d.changeSummary ?? "",
  chapters: d.chapters.map((c) => ({ key: key(), title: c.title, body: c.body, changed: c.changed, changeNote: c.changeNote ?? "" })),
});

/** The markup, briefly (PolicyChapterInput). */
function MarkupHelp() {
  const rows: [string, string][] = [
    ["## Heading", "a section heading"],
    ["- item", "a bullet"],
    ["1. item", "a numbered item"],
    ["> note", "a note"],
    ["| a | b |", "a table row; the first row is the header"],
    ["**bold**", "bold text"],
    ["[text](https://…)", "a link; or a page of the app, such as /leave"],
  ];
  return (
    <details className="rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2 text-[12px] text-ac-fg-2">
      <summary className="cursor-pointer font-medium text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">How to write the text</summary>
      <p className="mt-2">Plain text, never HTML. A blank line starts a new paragraph.</p>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>
              <code className="font-mono text-ac-fg">{k}</code>
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function DraftEditor({
  api,
  doc,
  timeZone,
  today,
  dueDays,
  publishOnLoad,
  onPublishHandled,
  onPublished,
}: {
  api: ApiClient;
  doc: PolicyDocument;
  timeZone: string;
  today: string;
  dueDays: number;
  /** The page's Publish asked to publish this draft: the drawer opens once the draft is here. */
  publishOnLoad: boolean;
  onPublishHandled: () => void;
  onPublished: (d: PolicyDocument) => void;
}) {
  const id = useId();
  const [state, reload] = useLoad(() => getPolicyDraft(api, doc.id), [api, doc.id]);
  const [seen, setSeen] = useState<Loaded<PolicyDraft> | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [etag, setEtag] = useState<string | undefined>(undefined);
  const [savedBy, setSavedBy] = useState<{ at: string; by: string | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, ChapterErrors>>({});
  const [fieldErrors, setFieldErrors] = useState<{ label?: string; summary?: string }>({});
  const [busy, setBusy] = useState<"save" | "start" | "discard" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // The loaded draft becomes the form (again after a reload).
  if (state !== seen && state.kind !== "loading") {
    setSeen(state);
    if (state.kind === "ok") {
      const f = fromDraft(state.data);
      setForm(f);
      setEtag(state.etag ?? state.data.version);
      setSavedBy({ at: state.data.updatedAt, by: state.data.updatedBy });
      setSelected(f.chapters[0]?.key ?? null);
      setDirty(false);
      setStale(false);
      setErrors({});
    } else if (state.kind === "not_found") {
      setForm(null);
      setEtag(undefined);
      setSavedBy(null);
    }
  }

  /** The draft's problems; selects the first chapter with one. */
  function check(f: Form): boolean {
    const e: Record<string, ChapterErrors> = {};
    for (const c of f.chapters) {
      const ce = chapterErrors(c);
      if (Object.keys(ce).length) e[c.key] = ce;
    }
    const fe = { label: labelError(f.label), summary: longTextError(f.summary, "summary of changes") };
    setErrors(e);
    setFieldErrors(fe);
    const firstBad = f.chapters.find((c) => e[c.key]);
    if (firstBad) setSelected(firstBad.key);
    if (f.chapters.length === 0) {
      setProblem("Add at least one chapter.");
      return false;
    }
    if (f.chapters.length > 200) {
      setProblem("Keep to 200 chapters.");
      return false;
    }
    return !firstBad && !fe.label && !fe.summary;
  }

  const change = (f: Form) => {
    setForm(f);
    setDirty(true);
  };
  const updateChapter = (k: string, patch: Partial<ChapterForm>) => form && change({ ...form, chapters: form.chapters.map((c) => (c.key === k ? { ...c, ...patch } : c)) });
  const move = (i: number, by: number) => {
    if (!form) return;
    const cs = [...form.chapters];
    const [c] = cs.splice(i, 1);
    cs.splice(i + by, 0, c!);
    change({ ...form, chapters: cs });
  };

  async function start(fromCurrent: boolean) {
    setProblem(null);
    if (!fromCurrent || !doc.current) {
      const c = blank();
      setForm({ label: "", summary: "", chapters: [c] });
      setSelected(c.key);
      setDirty(true);
      return;
    }
    setBusy("start");
    const r = await getPolicyVersionText(api, doc.id, doc.current.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(failMessage(r));
    const cs = r.data.chapters.map((c) => ({ key: key(), title: c.title, body: c.body, changed: false, changeNote: "" }));
    setForm({ label: "", summary: "", chapters: cs });
    setSelected(cs[0]?.key ?? null);
    setDirty(true);
  }

  async function save() {
    if (!form || busy) return;
    setProblem(null);
    if (!check(form)) return;
    setBusy("save");
    const r = await savePolicyDraft(api, doc.id, etag, { versionLabel: form.label.trim() || null, changeSummary: form.summary.trim() || null, chapters: chapterInputs(form.chapters) });
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setEtag(r.etag ?? r.data.version);
      setSavedBy({ at: r.data.updatedAt, by: r.data.updatedBy });
      setDirty(false);
      setStale(false);
      // The outcome is a toast (D-68); the line by the buttons keeps saying when it was saved.
      toasts.success({ title: "Draft saved", description: "Draft saved. Employees see nothing until you publish it." });
      return;
    }
    if (r.kind === "stale") {
      setStale(true);
      return setProblem("Someone else changed this draft since you opened it. Reload the draft to see their version; your changes here are not saved.");
    }
    if (r.kind === "conflict" && r.code === "version_label_taken") return setFieldErrors({ label: CONFLICTS.version_label_taken });
    if (r.kind === "invalid") {
      const e: Record<string, ChapterErrors> = {};
      for (const p of Object.keys(r.fields)) {
        const at = chapterPointer(p);
        const c = at && form.chapters[at[0]];
        if (c && at) e[c.key] = { ...e[c.key], [at[1]]: at[1] === "body" ? "The text was refused: remove HTML, and keep links to https or a page of the app." : at[1] === "title" ? "Give the chapter a title of 1 to 150 characters." : "Keep the note on what changed to 500 characters." };
      }
      setErrors(e);
      if (r.fields.versionLabel) setFieldErrors({ label: 'Write the version as numbers and dots, such as "4.2".' });
      const first = form.chapters.find((c) => e[c.key]);
      if (first) setSelected(first.key);
      return setProblem("Check the highlighted fields.");
    }
    setProblem(r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));
  }

  async function discard() {
    setBusy("discard");
    const r = etag ? await discardPolicyDraft(api, doc.id) : ({ kind: "ok", data: undefined } as const);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok" && r.kind !== "not_found") {
      setConfirming(false);
      return setProblem(failMessage(r));
    }
    setConfirming(false);
    setForm(null);
    setEtag(undefined);
    setSavedBy(null);
    setDirty(false);
    setProblem(null);
    // No Undo: a discarded draft is removed.
    toasts.success({ title: "Draft discarded", description: "The draft is discarded." });
  }

  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading the draft" />;
  if (state.kind !== "ok" && state.kind !== "not_found") return <ErrorState message={failMessage(state)} onRetry={reload} />;

  const alert = problem && (
    <div role="alert" className="flex flex-wrap items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
      <span className="min-w-0 flex-1">{problem}</span>
      {stale && (
        <button type="button" className={buttonClass} onClick={reload}>
          <RotateCcw aria-hidden="true" className="size-4" />
          Reload the draft
        </button>
      )}
    </div>
  );

  if (!form)
    return (
      <div className="grid gap-3">
        {alert}
        <EmptyState
          title="No draft yet"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {doc.current && doc.current.chapterCount > 0 && (
                <button type="button" className={primaryClass} disabled={busy !== null} onClick={() => void start(true)}>
                  <Busy busy={busy === "start"} label="Copying the chapters…" icon={FilePlus2}>
                    Start from {versionName(doc.current).toLowerCase()}
                  </Busy>
                </button>
              )}
              <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => void start(false)}>
                <Plus aria-hidden="true" className="size-4" />
                Start blank
              </button>
            </div>
          }
        >
          Prepare the next version as chapters. Employees see nothing until you publish it.
        </EmptyState>
      </div>
    );

  const index = Math.max(0, form.chapters.findIndex((c) => c.key === selected));
  const ch = form.chapters[index];
  const ce = ch ? (errors[ch.key] ?? {}) : {};

  return (
    <div className="grid min-w-0 gap-4">
      {alert}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
        <TextField
          label="Version (optional)"
          value={form.label}
          maxLength={14}
          error={fieldErrors.label}
          hint='Such as "4.3".'
          disabled={busy !== null}
          onChange={(e) => change({ ...form, label: e.target.value })}
        />
        <TextArea
          label="Summary of changes (optional)"
          value={form.summary}
          error={fieldErrors.summary}
          disabled={busy !== null}
          hint="Shown to employees with the new version."
          onChange={(v) => change({ ...form, summary: v })}
        />
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
        <section aria-labelledby={`${id}-list`} className={cn(cardClass, "grid min-w-0 gap-2 p-3 lg:w-[280px] lg:flex-none")}>
          <h3 id={`${id}-list`} className="px-1 text-[13px] font-semibold text-ac-fg">
            Chapters ({form.chapters.length})
          </h3>
          <ol aria-label="Draft chapters" className="grid gap-1">
            {form.chapters.map((c, i) => {
              const name = c.title.trim() || `Chapter ${i + 1}`;
              const on = c.key === ch?.key;
              const bad = !!errors[c.key];
              return (
                <li key={c.key} className={cn("flex min-w-0 items-center gap-1 rounded-lg", on && "bg-ac-primary-soft")}>
                  <button
                    type="button"
                    aria-current={on ? "true" : undefined}
                    onClick={() => setSelected(c.key)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] outline-none hover:bg-ac-surface-2 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                  >
                    <span aria-hidden="true" className="w-5 flex-none text-right text-[11.5px] font-semibold text-ac-muted num">
                      {i + 1}
                    </span>
                    <span className={cn("min-w-0 flex-1 truncate", on ? "font-semibold" : "font-medium")}>{name}</span>
                    {c.changed && <span className="rounded-[5px] bg-ac-warning-soft px-1.5 text-[10.5px] leading-[18px] font-semibold text-ac-warning">Changed</span>}
                    {bad && (
                      <span className="text-ac-error">
                        <CircleAlert aria-hidden="true" className="size-3.5" />
                        <span className="sr-only">, needs attention</span>
                      </span>
                    )}
                  </button>
                  <IconTip tip={`Move ${name} up`}>
                    <button type="button" className="ac-hit grid size-7 place-items-center rounded-xs text-ac-fg-2 outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-40" aria-label={`Move ${name} up`} disabled={i === 0 || busy !== null} onClick={() => move(i, -1)}>
                      <ArrowUp aria-hidden="true" className="size-3.5" />
                    </button>
                  </IconTip>
                  <IconTip tip={`Move ${name} down`}>
                    <button
                      type="button"
                      className="ac-hit grid size-7 place-items-center rounded-xs text-ac-fg-2 outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-40"
                      aria-label={`Move ${name} down`}
                      disabled={i === form.chapters.length - 1 || busy !== null}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown aria-hidden="true" className="size-3.5" />
                    </button>
                  </IconTip>
                  <IconTip tip={`Remove ${name}`}>
                    <button
                      type="button"
                      className="ac-hit grid size-7 place-items-center rounded-xs text-ac-error outline-none hover:bg-ac-error-soft focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-40"
                      aria-label={`Remove ${name}`}
                      disabled={busy !== null}
                      onClick={() => {
                        const cs = form.chapters.filter((x) => x.key !== c.key);
                        change({ ...form, chapters: cs });
                        if (on) setSelected(cs[Math.min(i, cs.length - 1)]?.key ?? null);
                      }}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </button>
                  </IconTip>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className={buttonClass}
            disabled={busy !== null || form.chapters.length >= 200}
            onClick={() => {
              const c = blank();
              change({ ...form, chapters: [...form.chapters, c] });
              setSelected(c.key);
            }}
          >
            <Plus aria-hidden="true" className="size-4" />
            Add chapter
          </button>
        </section>

        {ch ? (
          <div className="grid min-w-0 flex-1 gap-4 xl:grid-cols-2">
            <section aria-labelledby={`${id}-edit`} className={cn(cardClass, "grid min-w-0 content-start gap-4 p-4")}>
              <h3 id={`${id}-edit`} className="text-[13px] font-semibold text-ac-fg">
                Chapter {index + 1}
              </h3>
              <TextField label="Chapter title" value={ch.title} maxLength={150} error={ce.title} disabled={busy !== null} onChange={(e) => updateChapter(ch.key, { title: e.target.value })} />
              <TextArea label="Text" value={ch.body} maxLength={100000} rows={14} mono error={ce.body} disabled={busy !== null} onChange={(v) => updateChapter(ch.key, { body: v })} />
              <MarkupHelp />
              <Check
                label="Changed in this version"
                hint="Readers must read every changed chapter before they acknowledge."
                checked={ch.changed}
                disabled={busy !== null}
                onChange={(v) => updateChapter(ch.key, { changed: v })}
              />
              {ch.changed && (
                <TextArea
                  label="What changed in this chapter"
                  value={ch.changeNote}
                  maxLength={600}
                  error={ce.changeNote}
                  disabled={busy !== null}
                  hint="Optional; shown beside the chapter."
                  onChange={(v) => updateChapter(ch.key, { changeNote: v })}
                />
              )}
            </section>
            <section aria-labelledby={`${id}-pre`} className={cn(cardClass, "grid min-w-0 content-start gap-3 p-4")}>
              <h3 id={`${id}-pre`} className="text-[13px] font-semibold text-ac-fg">
                Preview
              </h3>
              <div className="min-w-0 rounded-lg border border-ac-border px-4 py-3">
                <p className="text-[20px] leading-7 font-semibold break-words text-ac-fg">{ch.title.trim() || `Chapter ${index + 1}`}</p>
                {ch.changed && ch.changeNote.trim() && (
                  <p className="mt-3 rounded-lg border border-dashed border-ac-warning px-3 py-2 text-[13px] text-ac-fg-2">
                    <strong className="font-semibold text-ac-fg">What changed:</strong> {ch.changeNote}
                  </p>
                )}
                <div className="mt-3">{ch.body.trim() ? <ChapterBody body={ch.body} headingLevel={4} /> : <p className="text-[13px] text-ac-muted">The text appears here as you write it.</p>}</div>
              </div>
            </section>
          </div>
        ) : (
          <p className="text-[13px] text-ac-fg-2">Add a chapter to write the next version.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primaryClass} aria-disabled={busy === "save" || undefined} disabled={busy !== null && busy !== "save"} onClick={() => void save()}>
          <Busy busy={busy === "save"} label="Saving the draft…" icon={Save}>
            Save draft
          </Busy>
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={busy !== null || doc.archived}
          onClick={() => {
            setProblem(null);
            if (check(form)) setPublishing(true);
          }}
        >
          <Send aria-hidden="true" className="size-4" />
          Publish…
        </button>
        <button type="button" className={dangerClass} disabled={busy !== null} onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden="true" className="size-4" />
          Discard draft
        </button>
        <p role="status" className="ml-auto text-[12px] text-ac-muted">
          {(dirty ? "Unsaved changes" : savedBy ? `Saved ${formatDateTime(savedBy.at, timeZone)}${savedBy.by ? ` by ${savedBy.by}` : ""}` : "")}
        </p>
      </div>

      {confirming && (
        <FormDialog
          open
          tone="danger"
          title="Discard the draft?"
          description="Its chapters are removed. Published versions stay as they are."
          submitLabel="Discard"
          busy={busy === "discard"}
          onOpenChange={(o) => !o && setConfirming(false)}
          onSubmit={() => void discard()}
        >
          <span />
        </FormDialog>
      )}
      {(publishing || publishOnLoad) && (
        <PublishDrawer
          api={api}
          doc={doc}
          today={today}
          dueDays={dueDays}
          chapters={chapterInputs(form.chapters)}
          label={form.label}
          summary={form.summary}
          draftVersion={etag}
          onClose={() => {
            setPublishing(false);
            onPublishHandled();
          }}
          onPublished={(d) => {
            setPublishing(false);
            onPublishHandled();
            onPublished(d);
          }}
        />
      )}
    </div>
  );
}
