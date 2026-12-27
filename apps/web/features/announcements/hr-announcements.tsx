"use client";
// HR's announcements (HR-013; IMP-116; Announcements.dc.html, the HR view;
// DESIGN_SPEC_ANNOUNCEMENTS.md): the header (L1028-1038), the KPIs (L1039, L1969), a card per post
// with Pin/Unpin and Archive (L1040-1052, L1970-1972; Archive's Undo restores) and the "New
// announcement" drawer (L1056-1120, L1973-1975). Counts, read rates and audiences come from the
// API (IMP-115). Project additions (IMPLEMENTATION_DECISIONS "IMP-115 and IMP-116", point 8): a
// department audience, "Save as draft", a date and time for "Schedule", a submit label that
// follows the choice, Edit and "Publish now" on drafts and scheduled posts, the status segment
// (so an archived post can be found and restored), "Email requested" (KL-108), and each card
// button named with its post (the candidate's accessibility rules win over L1049).
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, IconTip, inputClass, LoadingRows, PageHeader, primaryClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listBranches, listDepartments, type Branch, type Department } from "@/features/organization/org-client";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import {
  archivePost,
  createPost,
  listPosts,
  pinPost,
  publishPost,
  restorePost,
  unpinPost,
  updatePost,
  type Post,
  type PostStatus,
} from "./announcements-client";
import {
  audienceWords,
  emptyDraft,
  formErrors,
  fromPost,
  isoToZoned,
  readWords,
  serverErrors,
  submitWords,
  toInput,
  whenWords,
  type Draft,
  type Errors,
  type Field,
  type When,
} from "./announcement-logic";
import { ghostSmall, PinnedChip, POST_ICONS, PostIcon, postCardClass, Problem, Segment, segOptionClass, segTrackClass, StatusBadge } from "./announcement-parts";
import { toasts } from "@/components/app/toast";

// IMP-136: a post published now notifies its readers (IMP-135); one that comes out on its own at
// its scheduled time does not yet, so the words promise the notification only for publishing now.
const SUBTITLE = "Notices for everyone or specific branches. They appear on the dashboard, and publishing one now also notifies its readers.";

type Shown = "all" | PostStatus;
const SEGMENTS: [Shown, string][] = [
  ["all", "All"],
  ["published", "Published"],
  ["scheduled", "Scheduled"],
  ["draft", "Drafts"],
  ["archived", "Archived"],
];
const EMPTY: Record<Shown, [string, string]> = {
  all: ["No announcements yet", "Write one with New announcement. Published posts show on the dashboard of everyone they are for."],
  published: ["No published announcements", "Posts appear here once they go out."],
  scheduled: ["Nothing scheduled", "Choose Schedule in a new announcement to send it later."],
  draft: ["No drafts", "Choose Save as draft in a new announcement to finish it later."],
  archived: ["Nothing archived", "Archived posts are hidden from everyone and can be restored here."],
};

/** A refused card action, in words. */
function refusal(f: Fail): string {
  if (f.kind === "conflict" || f.kind === "not_found") return "This announcement has changed since. Refresh to see it.";
  if (f.kind === "forbidden") return "You don't have permission to manage announcements.";
  return failMessage(f);
}

type Action = "pin" | "unpin" | "archive" | "restore" | "publish";
const ACTIONS = { pin: pinPost, unpin: unpinPost, archive: archivePost, restore: restorePost, publish: publishPost };

export function HrAnnouncements({ api, timeZone, now }: { api: ApiClient; timeZone: string; /** Fixed in tests. */ now?: Date }) {
  const [shown, setShown] = useState<Shown>("all");
  const [state, reload] = useLoad(() => listPosts(api, shown === "all" ? undefined : shown), [api, shown]);
  // Pin and Unpin change a card in place (L1972); a reload starts from the API's list again.
  const [pins, setPins] = useState<{ of: unknown; map: Record<string, Post> }>({ of: null, map: {} });
  const pinned = pins.of === state ? pins.map : {};
  const [form, setForm] = useState<{ post: Post | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const clock = () => now ?? new Date();

  // Outcomes are toasts (D-68): archived posts can be restored from the toast (Undo); toasts are
  // reachable with Alt+T, so focus is not moved.
  function say(f: { title: string; detail?: string; action?: { label: string; run: () => void } }) {
    toasts.success({ title: f.title, description: f.detail, actions: f.action ? [{ label: f.action.label, onClick: f.action.run }] : undefined });
  }

  async function act(p: Post, action: Action) {
    setBusy(p.id);
    const r = await ACTIONS[action](api, p.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      toasts.error({ title: "Couldn't update the announcement", description: refusal(r) });
      return;
    }
    if (action === "pin" || action === "unpin") {
      setPins({ of: state, map: { ...pinned, [p.id]: r.data } });
      return;
    }
    if (action === "archive") say({ title: "Archived", detail: p.title, action: { label: "Undo", run: () => void act(p, "restore") } });
    else if (action === "restore") say({ title: "Restored", detail: p.title });
    else say({ title: "Announcement published", detail: `Visible to ${audienceWords(p.audience)}.` });
    reload();
  }

  let body: ReactNode;
  if (state.kind === "loading") body = <LoadingRows rows={4} label="Loading announcements" />;
  else if (state.kind !== "ok") body = <ErrorState message={`The announcements could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else {
    const { kpis, data } = state.data;
    const posts = data.map((p) => pinned[p.id] ?? p);
    const [emptyTitle, emptyText] = EMPTY[shown];
    body = (
      <>
        {/* .np4 (L1039, CSS L822, L842-843; UX-E-213): four cards of their own. */}
        <section aria-label="Announcements at a glance" className="grid grid-cols-4 gap-3.5 max-[1100px]:grid-cols-2 max-[720px]:grid-cols-1">
          <KpiCard label="Published" value={kpis.publishedLast30Days} detail="Last 30 days" />
          <KpiCard label="Scheduled" value={kpis.scheduled} detail="Goes out automatically" />
          <KpiCard label="Average read rate" value={kpis.readRate === null ? "—" : `${kpis.readRate}%`} detail="Within 48 hours" good={kpis.readRate !== null} />
          <KpiCard label="Drafts" value={kpis.drafts} detail="Not visible yet" />
        </section>
        <Segment label="Status" options={SEGMENTS} value={shown} onChange={setShown} />
        {posts.length === 0 ? (
          <EmptyState title={emptyTitle}>{emptyText}</EmptyState>
        ) : (
          <div className="flex flex-col gap-3">
            {posts.map((p) => (
              <PostCard key={p.id} post={p} timeZone={timeZone} now={clock()} busy={busy === p.id} onAct={(a) => void act(p, a)} onEdit={() => setForm({ post: p })} />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Announcements"
        description={SUBTITLE}
        actions={
          <button type="button" className={cn(primaryClass, "h-8 px-3.5")} onClick={() => setForm({ post: null })}>
            <Plus aria-hidden="true" className="size-4" />
            New announcement
          </button>
        }
      />
      {body}
      {form && (
        <AnnouncementForm
          api={api}
          post={form.post}
          timeZone={timeZone}
          clock={clock}
          onClose={() => setForm(null)}
          onDone={(saved, when) => {
            setForm(null);
            say(
              when === "now"
                ? { title: "Announcement published", detail: `Visible to ${audienceWords(saved.audience)}.` }
                : when === "schedule"
                  ? { title: "Announcement scheduled", detail: `${whenWords(saved, timeZone, clock())}. Visible to ${audienceWords(saved.audience)}.` }
                  : { title: "Draft saved", detail: "Not visible yet." },
            );
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---- A post (L1042-1050) ----

/** One of the four figures (L1039): its own card, the figure 22px/700; `good` colours the line
 * under it as the design does for the read rate. */
function KpiCard({ label, value, detail, good = false }: { label: string; value: ReactNode; detail: string; good?: boolean }) {
  return (
    <div className={cn(cardClass, "min-w-0 px-4 py-3.5")}>
      <p className="text-[12px] text-ac-muted">{label}</p>
      <p className="mt-0.5 text-[22px] leading-tight font-bold tracking-[-.01em] text-ac-fg num">{value}</p>
      <p className={cn("text-[12px]", good ? "text-ac-success" : "text-ac-muted")}>{detail}</p>
    </div>
  );
}

function PostCard({ post: p, timeZone, now, busy, onAct, onEdit }: { post: Post; timeZone: string; now: Date; busy: boolean; onAct: (a: Action) => void; onEdit: () => void }) {
  const id = useId();
  const read = readWords(p);
  const open = p.status === "draft" || p.status === "scheduled";
  return (
    <article aria-labelledby={id} className={cn(postCardClass, "max-sm:flex-wrap")}>
      <PostIcon icon={p.icon} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={id} className="text-[14px] font-semibold break-words text-ac-fg">
            {p.title}
          </h2>
          {p.pinned && <PinnedChip />}
          <StatusBadge status={p.status} />
        </div>
        <p className="text-[13px] leading-[1.55] break-words whitespace-pre-line text-ac-fg-2">{p.body}</p>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[12px] text-ac-muted">
          <span>{audienceWords(p.audience)}</span>
          <span>{whenWords(p, timeZone, now)}</span>
          {read ? (
            <span>{read}</span>
          ) : (
            <span>
              <span aria-hidden="true">—</span>
              <span className="sr-only">No reads yet</span>
            </span>
          )}
          {p.emailRequested && <span>Email requested</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-1.5 max-sm:w-full max-sm:justify-start max-sm:pl-[54px]">
        {open && (
          <>
            <button type="button" aria-label={`Edit ${p.title}`} className={ghostSmall} disabled={busy} onClick={onEdit}>
              Edit
            </button>
            <button type="button" aria-label={`Publish now: ${p.title}`} className={ghostSmall} disabled={busy} onClick={() => onAct("publish")}>
              Publish now
            </button>
          </>
        )}
        {p.status === "archived" ? (
          <button type="button" aria-label={`Restore ${p.title}`} className={ghostSmall} disabled={busy} onClick={() => onAct("restore")}>
            Restore
          </button>
        ) : (
          <>
            <button type="button" aria-label={`${p.pinned ? "Unpin" : "Pin"} ${p.title}`} className={ghostSmall} disabled={busy} onClick={() => onAct(p.pinned ? "unpin" : "pin")}>
              {p.pinned ? "Unpin" : "Pin"}
            </button>
            <button type="button" aria-label={`Archive ${p.title}`} className={ghostSmall} disabled={busy} onClick={() => onAct("archive")}>
              Archive
            </button>
          </>
        )}
      </div>
    </article>
  );
}

// ---- The drawer (L1056-1120, L1973-1975) ----

type Org = { branches: Branch[]; departments: Department[] };

function AnnouncementForm({
  api,
  post,
  timeZone,
  clock,
  onClose,
  onDone,
}: {
  api: ApiClient;
  /** The draft or scheduled post being edited; null for a new one. */
  post: Post | null;
  timeZone: string;
  clock: () => Date;
  onClose: () => void;
  onDone: (saved: Post, when: When) => void;
}) {
  const [org] = useLoad(async (): Promise<Result<Org>> => {
    const [b, d] = await Promise.all([listBranches(api), listDepartments(api)]);
    if (b.kind !== "ok") return b;
    if (d.kind !== "ok") return d;
    return { kind: "ok", data: { branches: b.data.filter((x) => x.status === "active"), departments: d.data.filter((x) => x.status === "active") } };
  }, [api]);
  const [draft, setDraft] = useState<Draft>(() => (post ? fromPost(post, timeZone) : emptyDraft()));
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const ids = { title: useId(), body: useId(), who: useId(), dept: useId(), when: useId(), at: useId(), atHint: useId(), pin: useId(), email: useId(), err: useId() };
  const errors = formErrors(draft, timeZone, clock());
  const shown: Errors = { ...(tried ? errors : {}), ...server };
  const set = (d: Partial<Draft>) => {
    setDraft((x) => ({ ...x, ...d }));
    setServer({});
  };
  const branches = org.kind === "ok" ? org.data.branches : [];
  const departments = org.kind === "ok" ? org.data.departments : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return focusFirstError();
    setBusy(true);
    const body = toInput(draft, timeZone);
    const r = post ? await updatePost(api, post.id, post.version, body) : await createPost(api, body);
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data, draft.when);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed = serverErrors(r.fields);
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    if (r.kind === "conflict" && r.code === "not_editable") return setProblem("This announcement has gone out, so it can no longer be edited. Refresh to see it.");
    setProblem(r.kind === "forbidden" ? "You don't have permission to manage announcements." : failMessage(r));
  }

  const err = (k: Field) =>
    shown[k] ? (
      <p id={`${ids.err}-${k}`} role="alert" className="text-[12px] text-ac-error">
        {shown[k]}
      </p>
    ) : null;
  const described = (k: Field, ...more: string[]) => [...more, shown[k] ? `${ids.err}-${k}` : ""].filter(Boolean).join(" ") || undefined;
  const req = (
    <span aria-hidden="true" className="text-ac-error">
      {" *"}
    </span>
  );
  const label = "text-[13px] font-semibold text-ac-fg";
  const field = cn(inputClass, "h-[38px] bg-ac-surface-2");
  // The design's joined choice control (.seg; UX-E-208).
  const chip = segOptionClass;
  const aud = draft.audience;
  const whens: [When, string][] = [
    ["now", "Publish now"],
    ["schedule", "Schedule"],
    ["draft", "Save as draft"],
  ];
  const submitLabel = submitWords(draft.when);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-0.5 border-b border-ac-border px-5 pt-5 pr-12 pb-3.5">
          <DialogTitle>{post ? "Edit announcement" : "New announcement"}</DialogTitle>
          <DialogDescription>Shows on the dashboard. Publishing now also sends a notification.</DialogDescription>
        </div>
        <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 content-start gap-x-3 gap-y-4 overflow-y-auto px-5 pt-[18px] pb-5">
            <div className="grid gap-1.5">
              <label htmlFor={ids.title} className={label}>
                Title{req}
              </label>
              <input id={ids.title} value={draft.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={shown.title ? true : undefined} aria-describedby={described("title")} className={field} />
              {err("title")}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={ids.body} className={label}>
                Message{req}
              </label>
              <textarea
                id={ids.body}
                rows={3}
                value={draft.body}
                onChange={(e) => set({ body: e.target.value })}
                aria-invalid={shown.body ? true : undefined}
                aria-describedby={described("body")}
                className={cn(field, "h-auto resize-y py-2 leading-normal")}
              />
              {err("body")}
            </div>
            <div className="grid gap-1.5">
              <span id={ids.who} className={label}>
                Who should see it{req}
              </span>
              <RadioGroup
                aria-labelledby={ids.who}
                aria-invalid={aud.kind !== "department" && shown.audience ? true : undefined}
                aria-describedby={aud.kind !== "department" ? described("audience") : undefined}
                className={segTrackClass}
              >
                <button type="button" role="radio" aria-checked={aud.kind === "all"} onClick={() => set({ audience: { kind: "all" } })} className={chip(aud.kind === "all")}>
                  All branches
                </button>
                {branches.map((b) => {
                  const on = aud.kind === "branch" && aud.id === b.id;
                  return (
                    <button key={b.id} type="button" role="radio" aria-checked={on} onClick={() => set({ audience: { kind: "branch", id: b.id } })} className={chip(on)}>
                      {b.name}
                    </button>
                  );
                })}
                {departments.length > 0 && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={aud.kind === "department"}
                    onClick={() => aud.kind !== "department" && set({ audience: { kind: "department", id: "" } })}
                    className={chip(aud.kind === "department")}
                  >
                    A department
                  </button>
                )}
              </RadioGroup>
              {org.kind !== "loading" && org.kind !== "ok" && <p className="text-[12px] text-ac-muted">Branches and departments could not be read, so only everyone can be chosen.</p>}
              {aud.kind !== "department" && err("audience")}
            </div>
            {aud.kind === "department" && (
              <div className="grid gap-1.5">
                <label htmlFor={ids.dept} className={label}>
                  Department{req}
                </label>
                <select
                  id={ids.dept}
                  value={aud.id}
                  onChange={(e) => set({ audience: { kind: "department", id: e.target.value } })}
                  aria-invalid={shown.audience ? true : undefined}
                  aria-describedby={described("audience")}
                  className={field}
                >
                  <option value="">Choose a department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                {err("audience")}
              </div>
            )}
            <div className="grid gap-1.5">
              <span id={ids.when} className={label}>
                When{req}
              </span>
              <RadioGroup aria-labelledby={ids.when} className={segTrackClass}>
                {whens.map(([w, words]) => (
                  <button key={w} type="button" role="radio" aria-checked={draft.when === w} onClick={() => set({ when: w })} className={chip(draft.when === w)}>
                    {words}
                  </button>
                ))}
              </RadioGroup>
            </div>
            {draft.when === "schedule" && (
              <div className="grid gap-1.5">
                <label htmlFor={ids.at} className={label}>
                  Date and time{req}
                </label>
                <input
                  id={ids.at}
                  type="datetime-local"
                  min={isoToZoned(clock().toISOString(), timeZone)}
                  value={draft.publishAt}
                  onChange={(e) => set({ publishAt: e.target.value })}
                  aria-invalid={shown.publishAt ? true : undefined}
                  aria-describedby={described("publishAt", ids.atHint)}
                  className={field}
                />
                <p id={ids.atHint} className="text-[12px] text-ac-muted">{`Company time (${timeZone}).`}</p>
                {err("publishAt")}
              </div>
            )}
            {/* UX-E-214 (D-79): the post's icon, drawn on its tile in every list. */}
            <div className="grid gap-1.5">
              <span id={`${ids.pin}-icon`} className={label}>
                Icon
              </span>
              <RadioGroup aria-labelledby={`${ids.pin}-icon`} className="flex flex-wrap gap-1.5">
                {POST_ICONS.map((i) => {
                  const on = draft.icon === i.id;
                  const Icon = i.icon;
                  return (
                    <IconTip key={i.id} tip={i.label}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={i.label}
                        onClick={() => set({ icon: i.id })}
                        className={cn(
                          "ac-hit grid size-9 place-items-center rounded-[9px] border outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                          on ? "border-ac-primary bg-ac-primary-soft text-ac-primary-soft-fg" : "border-ac-border bg-ac-card text-ac-fg-2 hover:bg-ac-surface-2",
                        )}
                      >
                        <Icon aria-hidden="true" className="size-4" strokeWidth={1.9} />
                      </button>
                    </IconTip>
                  );
                })}
              </RadioGroup>
            </div>
            <label htmlFor={ids.pin} className="flex cursor-pointer items-center gap-3 rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2.5">
              <span className="flex-1 text-[13px] text-ac-fg">Pin to the top</span>
              <Switch id={ids.pin} checked={draft.pinned} onCheckedChange={(v) => set({ pinned: v })} />
            </label>
            <label htmlFor={ids.email} className="flex cursor-pointer items-center gap-3 rounded-lg border border-ac-border bg-ac-surface-2 px-3 py-2.5">
              <span className="flex-1 text-[13px] text-ac-fg">Also send by email</span>
              <Switch id={ids.email} checked={draft.email} onCheckedChange={(v) => set({ email: v })} aria-describedby={`${ids.email}-h`} />
            </label>
            <p id={`${ids.email}-h`} className="-mt-1 px-1 text-[12px] text-ac-muted">
              With the notification, where email delivery is set up.
            </p>
          </div>
          {/* The refusal sits over the footer, by the button just pressed (UX-F-047). */}
          {problem && (
            <div className="px-5 pb-3">
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-ac-border bg-ac-card/90 py-3 pr-4 pl-5">
            <p className="min-w-0 flex-1 text-[12px] text-ac-muted max-sm:basis-full sm:truncate">Pinned posts stay at the top of everyone&apos;s dashboard.</p>
            <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            {/* aria-disabled, not disabled, while busy: the button keeps its size, label and focus (UX-F-038, UX-F-040). */}
            <button type="submit" className={cn(primaryClass, "h-8 px-3.5")} aria-disabled={busy || undefined}>
              <Busy busy={busy} icon={Check} iconStroke={2.25} label={draft.when === "now" ? "Publishing" : draft.when === "schedule" ? "Scheduling" : "Saving"}>
                {submitLabel}
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
