"use client";
// Settings › Email templates (IMP-136 point 8; Integrations.dc.html L1185-1337). There is no
// Integrations page yet, so the editor sits under Settings (recorded). The library (L1213-1264):
// "Email templates", "Sent by the portal", search, the groups with their counts, each email with
// its trigger or "Turned off · not sent", and "{n} of {total} emails on". The editor (L1265-1336):
// the head with the On/Off switch (locked on for a mandatory email), Preview and Edit, the
// "turned off" bar, the preview with the sample filled in and the placeholders highlighted, and
// the form: Subject, Opening line, the allow-listed placeholder chips, Reset to default and Save.
// Security wins over the design (IMP-074): the body is fixed (the notification's title and a
// sign-in link), so only the subject and the opening line are edited, with {first_name},
// {company} and {link} only; one design for every email (no Classic/Minimal/... choice, X-25); no
// "Turn all off", no button label or sender to edit. "Send test" (IMP-151) sends the saved template,
// with the sample values, to the caller alone (the demo console in the demo).
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Eye, Lock, Mail, Pencil, Search, Send, Save } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, ErrorState, inputClass, LoadingRows, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { sendTemplateTest } from "@/features/integrations/integrations-client";
import { getSettings, updateSettings, type NotificationSettings, type NotificationTemplate } from "./notifications-client";
import { checkTemplate, notificationRefusal, PLACEHOLDERS, previewSegments, type TemplateText } from "./notifications-logic";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";

type Field = keyof TemplateText;
type View = "preview" | "edit";

/** The sample values of the preview: a fictional person and a fictional address. */
const sampleFor = (organization: string) => ({ first_name: "Divya", company: organization, link: "https://portal.example/sign-in" });

export function EmailTemplates({ api, organization }: { api: ApiClient; organization: string }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock on notifications shows first and makes the editor read-only
  // (a test email still sends: it changes nothing).
  const lock = useAreaLock(api, "notifications");
  const [data, setData] = useState<NotificationSettings | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, TemplateText>>({});

  // Each answer replaces the templates, and the first one is chosen if none is yet. Copied while
  // rendering (the answer last copied is kept), so the editor is drawn with it at once.
  const [from, setFrom] = useState<unknown>(null);
  if (state.kind === "ok" && from !== state) {
    setFrom(state);
    setData(state.data);
    setCurrent((c) => c ?? state.data.templates[0]?.notificationType ?? null);
  }

  if (state.kind === "loading" || (state.kind === "ok" && !data)) return <LoadingRows rows={4} label="Loading email templates" />;
  if (state.kind !== "ok") return <ErrorState message={notificationRefusal(state)} onRetry={reload} />;
  if (!data) return null;

  const t = data.templates.find((x) => x.notificationType === current) ?? data.templates[0];
  const replace = (next: NotificationSettings) => setData(next);

  return (
    <div className="flex flex-wrap items-start gap-5">
      {lock && (
        <div className="basis-full">
          <AreaLockNote lock={lock} />
        </div>
      )}
      <Library templates={data.templates} current={t?.notificationType ?? null} query={query} onQuery={setQuery} onPick={setCurrent} />
      {t ? (
        <Editor
          key={t.notificationType}
          api={api}
          template={t}
          organization={organization}
          locked={!!lock}
          draft={drafts[t.notificationType] ?? { subject: t.subject, intro: t.intro }}
          onDraft={(d) => setDrafts((x) => ({ ...x, [t.notificationType]: d }))}
          onSaved={(next, keepDraft) => {
            replace(next);
            if (!keepDraft) setDrafts(({ [t.notificationType]: _, ...rest }) => rest);
          }}
        />
      ) : (
        <p className="text-[13px] text-ac-muted">No emails to edit.</p>
      )}
    </div>
  );
}

function Library({
  templates,
  current,
  query,
  onQuery,
  onPick,
}: {
  templates: readonly NotificationTemplate[];
  current: string | null;
  query: string;
  onQuery: (q: string) => void;
  onPick: (type: string) => void;
}) {
  const searchId = useId();
  const q = query.trim().toLowerCase();
  const shown = templates.filter((t) => !q || `${t.name} ${t.trigger} ${t.group}`.toLowerCase().includes(q));
  const groups = useMemo(() => {
    const out: { name: string; items: NotificationTemplate[] }[] = [];
    for (const t of shown) {
      const g = out.find((x) => x.name === t.group);
      if (g) g.items.push(t);
      else out.push({ name: t.group, items: [t] });
    }
    return out;
  }, [shown]);
  const onCount = templates.filter((t) => t.enabled).length;
  return (
    <nav
      aria-label="Email templates"
      className={cn(cardClass, "flex max-h-[calc(100vh-108px)] min-w-0 flex-[1_1_290px] flex-col overflow-hidden shadow-xs md:sticky md:top-[84px] md:max-w-[330px]")}
    >
      <div className="grid gap-2.5 border-b border-ac-border px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-ac-fg">Email templates</p>
            <p className="text-[12px] text-ac-muted">Sent by the portal</p>
          </div>
          <span className="text-[12px] text-ac-muted tabular-nums">{templates.length}</span>
        </div>
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            Search templates
          </label>
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
          <input id={searchId} type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search templates" className={cn(inputClass, "h-8 pl-8 text-[13px]")} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-ac-muted">No templates match.</p>}
        {groups.map((g) => (
          <LibraryGroup key={g.name} name={g.name} count={g.items.length}>
            {g.items.map((t) => {
              const on = t.notificationType === current;
              return (
                <li key={t.notificationType}>
                  <button
                    type="button"
                    aria-current={on ? "true" : undefined}
                    onClick={() => onPick(t.notificationType)}
                    className={cn(
                      "relative grid w-full gap-0.5 px-4 py-2 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset",
                      on && "bg-ac-primary-soft before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-ac-primary",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ac-fg">{t.name}</span>
                      {t.mandatory && <span className="rounded border border-ac-border px-1 text-[10px] font-semibold text-ac-muted">Mandatory</span>}
                      {!t.enabled && <span className="rounded bg-ac-hover px-1 text-[10px] font-semibold text-ac-fg-2">Off</span>}
                    </span>
                    <span className="truncate text-[12px] text-ac-muted">{t.enabled ? t.trigger : "Turned off · not sent"}</span>
                  </button>
                </li>
              );
            })}
          </LibraryGroup>
        ))}
      </div>
      <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`${onCount} of ${templates.length} emails on`}</p>
    </nav>
  );
}

function LibraryGroup({ name, count, children }: { name: string; count: number; children: ReactNode }) {
  const id = useId();
  return (
    <div className="py-1">
      <p id={id} className="flex justify-between px-4 pt-2 pb-1 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
        <span>{name}</span>
        <span className="tabular-nums">{count}</span>
      </p>
      <ul aria-label={name} className="m-0 list-none p-0">
        {children}
      </ul>
    </div>
  );
}

function Editor({
  api,
  template: t,
  organization,
  draft,
  onDraft,
  onSaved,
  locked,
}: {
  api: ApiClient;
  template: NotificationTemplate;
  organization: string;
  locked: boolean;
  draft: TemplateText;
  onDraft: (d: TemplateText) => void;
  onSaved: (next: NotificationSettings, keepDraft: boolean) => void;
}) {
  const [view, setView] = useState<View>("preview");
  const [highlight, setHighlight] = useState(true);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState<"save" | "switch" | "test" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const introRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<Field>("intro");
  const id = useId();
  const titleId = `${id}-title`;
  const sample = sampleFor(organization);
  const dirty = draft.subject !== t.subject || draft.intro !== t.intro;
  const isDefault = draft.subject === t.defaultSubject && draft.intro === t.defaultIntro;

  function focusField(f: Field) {
    setView("edit");
    setTimeout(() => (f === "subject" ? subjectRef.current : introRef.current)?.focus(), 0);
  }

  async function put(body: { subject: string; intro: string; enabled: boolean }, kind: "save" | "switch") {
    setBusy(kind);
    setProblem(null);
    const r = await updateSettings(api, { templates: [{ notificationType: t.notificationType, ...body }] });
    setBusy(null);
    if (r.kind === "signed_out") {
      goToSignIn();
      return false;
    }
    if (r.kind !== "ok") {
      const message = notificationRefusal(r);
      const field = r.kind === "invalid" ? (Object.keys(r.fields).find((k) => /\/(subject|intro)$/.test(k))?.split("/").at(-1) as Field | undefined) : undefined;
      if (field) {
        setErrors({ [field]: message });
        focusField(field);
      } else setProblem(message);
      return false;
    }
    onSaved(r.data, kind === "switch" && dirty);
    return true;
  }

  async function save() {
    const found = checkTemplate(draft);
    setErrors(found);
    const first = (["subject", "intro"] as const).find((f) => found[f]);
    if (first) return focusField(first);
    if (await put({ subject: draft.subject.trim(), intro: draft.intro.trim(), enabled: t.enabled }, "save"))
      toasts.success({ title: `${t.name} saved`, description: "Used for every email from now on." });
  }

  // Outcomes are toasts (D-68); turning an email on or off can be undone from the toast, which
  // switches it back.
  async function toggle(enabled: boolean, undoable = true) {
    if (await put({ subject: t.subject, intro: t.intro, enabled }, "switch"))
      toasts.success({
        ...(enabled
          ? { title: `${t.name} turned on`, description: "It will be sent automatically again." }
          : { title: `${t.name} turned off`, description: "The portal won't send this email until you turn it back on." }),
        ...(undoable ? { actions: [{ label: "Undo", onClick: () => void toggle(!enabled, false) }] } : {}),
      });
  }

  async function sendTest() {
    setBusy("test");
    setProblem(null);
    const r = await sendTemplateTest(api, t.notificationType);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const subject = t.subject.replace(/\{(first_name|company|link)\}/g, (_, k: keyof typeof sample) => sample[k]);
      return void toasts.success({ title: "Test sent to your email", description: `“${subject}” with sample data, to the demo console.` });
    }
    if (r.kind === "conflict" && r.code === "email_not_configured") return setProblem("No outgoing email is set up, so no test can be sent.");
    if (r.kind === "limited") return setProblem(`Too many tests. Try again in ${r.minutes} minute${r.minutes === 1 ? "" : "s"}.`);
    setProblem(notificationRefusal(r));
  }

  function insert(p: string) {
    const f = lastField.current;
    const el = f === "subject" ? subjectRef.current : introRef.current;
    const value = draft[f];
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    onDraft({ ...draft, [f]: value.slice(0, start) + p + value.slice(end) });
    setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(start + p.length, start + p.length);
    }, 0);
  }

  function onTabKey(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next: View = e.key === "Home" ? "preview" : e.key === "End" ? "edit" : view === "preview" ? "edit" : "preview";
    setView(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <section aria-labelledby={titleId} className={cn(cardClass, "min-w-0 flex-[999_1_640px] overflow-hidden shadow-xs")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
        <span aria-hidden="true" className="grid size-[38px] shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary-soft-fg">
          <Mail className="size-[18px]" strokeWidth={1.75} />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 id={titleId} className="text-[15px] leading-[22px] font-semibold break-words text-ac-fg">
            {t.name}
          </h2>
          <p className="text-[12px] break-words text-ac-muted">{t.trigger}</p>
        </div>
        <label htmlFor={`${id}-on`} className="flex items-center gap-2 text-[13px] text-ac-fg">
          <span className="sr-only">Send this email</span>
          <span aria-hidden="true">{t.enabled ? "On" : "Off"}</span>
          <Switch id={`${id}-on`} checked={t.enabled} disabled={t.mandatory || busy !== null || locked} onCheckedChange={(v) => void toggle(v)} />
        </label>
        <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => void sendTest()}>
          <Busy busy={busy === "test"} label="Sending…" icon={Send}>
            Send test
          </Busy>
        </button>
        {view === "edit" && (
          <button type="button" className={primaryClass} disabled={busy !== null || !dirty || locked} onClick={() => void save()}>
            <Busy icon={Save} busy={busy === "save"} label="Saving…">
              Save
            </Busy>
          </button>
        )}
      </div>
      <div className="grid gap-4 px-5 py-4">
        {t.mandatory && (
          <p className="flex items-center gap-2 text-[12px] text-ac-muted">
            <Lock aria-hidden="true" className="size-3.5" />
            This email is mandatory and can&apos;t be turned off.
          </p>
        )}
        {problem && (
          <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
            {problem}
          </p>
        )}
        {!t.enabled && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
            <p className="min-w-0 flex-1">
              <b className="font-semibold">This email is turned off.</b> The portal won&apos;t send it until you turn it back on.
            </p>
            <button type="button" className={cn(buttonClass, "h-7")} disabled={busy !== null || locked} onClick={() => void toggle(true)}>
              Turn on
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="View" className="inline-flex gap-1 rounded-lg bg-ac-surface-2 p-1" onKeyDown={onTabKey}>
            {(
              [
                { v: "preview", label: "Preview", icon: Eye },
                { v: "edit", label: "Edit", icon: Pencil },
              ] as const
            ).map(({ v, label, icon: Icon }) => (
              <button
                key={v}
                id={`${id}-tab-${v}`}
                type="button"
                role="tab"
                aria-selected={view === v}
                aria-controls={`${id}-panel-${v}`}
                tabIndex={view === v ? 0 : -1}
                onClick={() => setView(v)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  view === v ? "bg-ac-card font-semibold text-ac-fg shadow-xs" : "font-medium text-ac-fg-2 hover:text-ac-fg",
                )}
              >
                <Icon aria-hidden="true" className="size-3.5" strokeWidth={1.8} />
                {label}
              </button>
            ))}
          </div>
          {view === "preview" && (
            <label className="flex items-center gap-2 text-[13px] text-ac-fg-2">
              <input type="checkbox" checked={highlight} onChange={(e) => setHighlight(e.target.checked)} className="size-4 accent-ac-primary" />
              Highlight placeholders
            </label>
          )}
        </div>
        {view === "preview" ? (
          <div role="tabpanel" id={`${id}-panel-preview`} aria-labelledby={`${id}-tab-preview`}>
            <Preview text={draft} sample={sample} highlight={highlight} organization={organization} />
          </div>
        ) : (
          <div role="tabpanel" id={`${id}-panel-edit`} aria-labelledby={`${id}-tab-edit`} className="grid gap-4">
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-subject`} className="text-[13px] font-medium text-ac-fg">
                Subject
              </label>
              <input
                ref={subjectRef}
                id={`${id}-subject`}
                value={draft.subject}
                aria-invalid={errors.subject ? true : undefined}
                aria-describedby={errors.subject ? `${id}-subject-e` : undefined}
                readOnly={locked}
                onFocus={() => (lastField.current = "subject")}
                onChange={(e) => (onDraft({ ...draft, subject: e.target.value }), setErrors((x) => ({ ...x, subject: undefined })))}
                className={inputClass}
              />
              {errors.subject && (
                <p id={`${id}-subject-e`} className="text-[12px] text-ac-error">
                  {errors.subject}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-intro`} className="text-[13px] font-medium text-ac-fg">
                Opening line
              </label>
              <textarea
                ref={introRef}
                id={`${id}-intro`}
                rows={5}
                value={draft.intro}
                aria-invalid={errors.intro ? true : undefined}
                aria-describedby={[`${id}-intro-h`, errors.intro ? `${id}-intro-e` : ""].filter(Boolean).join(" ")}
                readOnly={locked}
                onFocus={() => (lastField.current = "intro")}
                onChange={(e) => (onDraft({ ...draft, intro: e.target.value }), setErrors((x) => ({ ...x, intro: undefined })))}
                className={cn(inputClass, "h-auto min-h-[120px] py-2 leading-5")}
              />
              <p id={`${id}-intro-h`} className="text-[12px] text-ac-muted">
                Shown above the notification&apos;s title and the sign-in link, which are fixed.
              </p>
              {errors.intro && (
                <p id={`${id}-intro-e`} className="text-[12px] text-ac-error">
                  {errors.intro}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <p className="text-[12px] font-medium text-ac-fg-2">Placeholders · click to add to the subject or opening line</p>
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-label={`Insert ${p}`}
                    title={`Sample: ${sample[p.slice(1, -1) as keyof typeof sample]}`}
                    disabled={locked}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insert(p)}
                    className="h-7 rounded-md border border-ac-border bg-ac-surface-2 px-2 font-mono text-[12px] text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={buttonClass} disabled={isDefault || busy !== null || locked} onClick={() => (onDraft({ subject: t.defaultSubject, intro: t.defaultIntro }), setErrors({}))}>
                Reset to default
              </button>
              <button type="button" className={buttonClass} disabled={!dirty || busy !== null} onClick={() => (onDraft({ subject: t.subject, intro: t.intro }), setErrors({}))}>
                Discard changes
              </button>
              <p className="text-[12px] text-ac-muted">{t.edited ? "Changed by your company." : "The default text."}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Marked({ text, sample, highlight }: { text: string; sample: ReturnType<typeof sampleFor>; highlight: boolean }) {
  return (
    <>
      {previewSegments(text, sample).map((s, i) =>
        s.placeholder ? (
          <mark key={i} className={cn("rounded-sm px-0.5 text-inherit", highlight ? "bg-ac-warning-soft" : "bg-transparent")}>
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

/** The email as it reads (L1290-1319): the envelope, the brand band, the opening line, then the fixed body. */
function Preview({ text, sample, highlight, organization }: { text: TemplateText; sample: ReturnType<typeof sampleFor>; highlight: boolean; organization: string }) {
  return (
    <div className="mx-auto grid w-full max-w-[720px] overflow-hidden rounded-lg border border-ac-border bg-ac-card">
      <div className="grid gap-1 border-b border-ac-border bg-ac-surface-2 px-4 py-3 text-[12px] text-ac-muted">
        <p>
          From <span className="text-ac-fg">ACUBE for {organization}</span> · to <span className="text-ac-fg">Divya Natarajan (sample)</span>
        </p>
        <p className="text-[14px] font-semibold break-words text-ac-fg">
          <Marked text={text.subject} sample={sample} highlight={highlight} />
        </p>
      </div>
      <div className="flex items-center gap-2 bg-ac-primary px-5 py-3 text-ac-primary-fg">
        <Mail aria-hidden="true" className="size-4" />
        <span className="text-[13px] font-semibold">ACUBE · Employee Portal</span>
      </div>
      <div className="grid gap-3 px-5 py-5 text-[14px] leading-6 text-ac-fg">
        <p className="break-words whitespace-pre-wrap">
          <Marked text={text.intro} sample={sample} highlight={highlight} />
        </p>
        <div className="grid gap-2 rounded-lg border border-dashed border-ac-border-strong px-4 py-3 text-[13px] text-ac-fg-2">
          <p>
            <b className="font-semibold text-ac-fg">The notification&apos;s title</b> and a button to sign in and open it.
          </p>
          <p>Fixed by ACUBE. It never carries amounts, bank details or reasons.</p>
        </div>
        <span className="inline-flex h-9 w-fit items-center rounded-lg bg-ac-primary px-4 text-[13px] font-semibold text-ac-primary-fg">Sign in to ACUBE</span>
        <p className="border-t border-ac-border pt-3 text-[12px] text-ac-muted">
          You&apos;re getting this because you have an account on the ACUBE Employee Portal. Choose which emails you get under My profile › Notifications.
        </p>
      </div>
    </div>
  );
}
