"use client";
// Policies, HR's view (IMP-177; owner decision 2026-12-16 item 27; PORT-004; D-66, D-67;
// Handbook.dc.html HR mode: the tabs Read, Acknowledgements and Versions in the document card, the
// "Publish a new handbook version" drawer and "Edit chapter" as a draft for the next version; audit
// G7, G8, G10, G12, G14, UX-E-004, UX-E-009 to UX-E-012). HR (policies.manage, all branches) adds
// documents; reads a version as employees do (a preview: no reads recorded); sees who has not
// acknowledged (never who read which chapter, D-67) and reminds them once a day; lists every version
// with its status, View and PDF (history is never replaced); prepares the next version as chapters in
// a draft; and publishes it, or a scanned PDF (everyone is asked again; employees are told in the
// app). The default for new documents is a versioned setting an org admin can lock.
import { useId, useState, type KeyboardEvent } from "react";
import type { ApiClient } from "@acube/api-client";
import { Bell, CalendarClock, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Clock, Download, FilePlus2, Lock, Pencil, Search, Send } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  SelectField,
  StatusPill,
  TabCount,
  TabIcon,
  TextField,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
  tabClass,
  tabStripClass,
  IconTip,
} from "@/components/app/kit";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { formatDate, formatDateTime } from "@/features/security/format";
import { DraftEditor } from "./handbook-draft";
import { HandbookReader, useVersionPdf } from "./handbook-reader";
import { Check, TextArea } from "./policy-fields";
import { PublishDrawer } from "./publish-drawer";
import {
  CATEGORIES,
  CONFLICTS,
  VERSION_STATUS,
  acknowledgedLine,
  audienceLine,
  categoryLabel,
  createDocument,
  getDocument,
  getSettings,
  listDocuments,
  listPolicyVersions,
  longTextError,
  remindPending,
  saveSettings,
  settingsDaysErrors,
  titleError,
  updateDocument,
  versionName,
  type PolicyCategory,
  type PolicyDocument,
  type SettingsDays,
} from "./policies-client";
import { plainSource } from "@/lib/plain-source";

/** " · due 31 Dec 2026" for a version that asks for acknowledgement (Z-38a). */
const dueText = (d: PolicyDocument) => (d.current?.dueOn && d.acknowledgementRequired && !d.archived ? ` · due ${dayLabel(d.current.dueOn)}` : "");

/** People per page in the acknowledgements table. */
const ACK_PAGE = 25;

/** One sentence for a refusal on this page. */
function refusal(r: Fail): string {
  return r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r);
}

type DocForm = { title: string; category: PolicyCategory; description: string; acknowledgementRequired: boolean; archived: boolean };

/** Add or change a document: title, category, description, acknowledgement and (when changing) archived. */
function DocumentDialog({
  api,
  open,
  onOpenChange,
  existing,
  defaultAcknowledgement,
  onSaved,
}: {
  api: ApiClient;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  existing?: PolicyDocument;
  defaultAcknowledgement: boolean;
  onSaved: (d: PolicyDocument) => void;
}) {
  const start: DocForm = existing
    ? { title: existing.title, category: existing.category, description: existing.description ?? "", acknowledgementRequired: existing.acknowledgementRequired, archived: existing.archived }
    : { title: "", category: "policy", description: "", acknowledgementRequired: defaultAcknowledgement, archived: false };
  const [f, setF] = useState<DocForm>(start);
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    const e = { title: titleError(f.title), description: longTextError(f.description, "description") };
    setErrors(e);
    setProblem(null);
    if (e.title || e.description) return;
    setBusy(true);
    const description = f.description.trim() || null;
    const r = existing
      ? await updateDocument(api, existing.id, existing.version, { title: f.title.trim(), category: f.category, description, acknowledgementRequired: f.acknowledgementRequired, archived: f.archived })
      : await createDocument(api, { title: f.title.trim(), category: f.category, description, acknowledgementRequired: f.acknowledgementRequired });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "conflict" && r.code === "title_taken") return setErrors({ title: CONFLICTS.title_taken });
    if (r.kind === "invalid") return setErrors({ title: r.fields.title ? "Enter a title of 1 to 150 characters." : undefined, description: r.fields.description ? "Keep the description to 500 characters." : undefined });
    setProblem(r.kind === "stale" ? "Someone else changed this document. Close and open it again." : refusal(r));
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={existing ? "Edit document" : "Add a policy document"}
      description={existing ? undefined : "Add the document, then publish its first version as a PDF."}
      submitLabel={existing ? "Save changes" : "Add document"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Title" value={f.title} maxLength={150} disabled={busy} error={errors.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <SelectField label="Category" value={f.category} options={CATEGORIES} disabled={busy} onChange={(e) => setF({ ...f, category: e.target.value as PolicyCategory })} />
      <TextArea label="Description (optional)" value={f.description} disabled={busy} error={errors.description} onChange={(v) => setF({ ...f, description: v })} />
      <Check
        label="Ask employees to acknowledge each new version"
        checked={f.acknowledgementRequired}
        disabled={busy}
        onChange={(v) => setF({ ...f, acknowledgementRequired: v })}
      />
      {existing && (
        <Check
          label="Archived"
          hint="Hidden from employees, and asks no acknowledgement. You can restore it."
          checked={f.archived}
          disabled={busy}
          onChange={(v) => setF({ ...f, archived: v })}
        />
      )}
    </FormDialog>
  );
}

type Tab = "read" | "ack" | "versions" | "draft";

/** One document: its actions, then the tabs Read, Acknowledgements, Versions and Draft (UX-E-004, G12). */
function DocumentDetail({
  api,
  doc,
  timeZone,
  today,
  dueDays,
  defaultAcknowledgement,
  onChanged,
  openUrl,
}: {
  api: ApiClient;
  doc: PolicyDocument;
  timeZone: string;
  today: string;
  dueDays: number;
  defaultAcknowledgement: boolean;
  onChanged: () => void;
  openUrl: (url: string) => void;
}) {
  const tabsId = useId();
  const [state, reload] = useLoad(() => getDocument(api, doc.id), [api, doc.id, doc.version, doc.current?.id]);
  const [versions] = useLoad(() => listPolicyVersions(api, doc.id), [api, doc.id, doc.current?.id]);
  const [dialog, setDialog] = useState<"publish" | "edit" | null>(null);
  const [tab, setTab] = useState<Tab>("read");
  const [readVersion, setReadVersion] = useState<string | null>(null);
  const [publishOnLoad, setPublishOnLoad] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [reminding, setReminding] = useState(false);
  // UX-E-008 (D-80 (7)): per-person reminders: who is selected, who was reminded here, which send is busy.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [remindedHere, setRemindedHere] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState<string | null>(null);
  // The people table's search, department filter and page (Handbook L1179-1487, UX-E-008).
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [page, setPage] = useState(0);
  const pdf = useVersionPdf(api, doc.id, openUrl);
  if (state.kind === "loading") return <LoadingRows rows={2} label={`Loading ${doc.title}`} />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const { document: d, history, people, lastRemindedAt, draft } = state.data;
  const waiting = people.filter((p) => !p.acknowledgedAt);
  const needle = q.trim().toLowerCase();
  const departments = [...new Set(people.map((p) => p.department ?? "No department"))].sort((a, b) => a.localeCompare(b));
  const filtered = (showAll ? people : waiting).filter(
    (p) => (!dept || (p.department ?? "No department") === dept) && (!needle || `${p.name} ${p.employeeCode} ${p.department ?? ""}`.toLowerCase().includes(needle)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / ACK_PAGE));
  const at = Math.min(page, pages - 1);
  const shown = filtered.slice(at * ACK_PAGE, (at + 1) * ACK_PAGE);
  const acked = people.length - waiting.length;
  const asks = d.acknowledgementRequired && !d.archived && !!d.current;
  // Who may still be picked for a reminder: waiting and not reminded from this page.
  const remindable = (p: (typeof people)[number]) => asks && !p.acknowledgedAt && !remindedHere.has(p.employeeId);
  const pickable = shown.filter(remindable);
  const allPicked = pickable.length > 0 && pickable.every((p) => picked.has(p.employeeId));
  const status = new Map(versions.kind === "ok" ? versions.data.data.map((x) => [x.id, x.status] as const) : []);

  async function remind() {
    setReminding(true);
    const r = await remindPending(api, d.id);
    setReminding(false);
    if (r.kind === "signed_out") return goToSignIn();
    // Outcomes are toasts (D-68). No Undo: a reminder is a notification already sent.
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't send the reminders", description: refusal(r) });
    toasts.success({
      title: r.data.reminded === 0 ? "Nobody to remind" : "Reminders sent",
      description: r.data.reminded === 0 ? "Nobody is waiting: everyone has acknowledged." : `${r.data.reminded} ${r.data.reminded === 1 ? "person was" : "people were"} reminded in the app and by email.`,
    });
    reload();
  }
  async function remindSome(ids: string[], name?: string) {
    setSending(name ? ids[0]! : "picked");
    const r = await remindPending(api, d.id, ids);
    setSending(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: name ? "Couldn't send the reminder" : "Couldn't send the reminders", description: refusal(r) });
    setRemindedHere((s) => new Set([...s, ...ids]));
    setPicked(new Set());
    const told = r.data.reminded;
    const already = r.data.alreadyToday ?? 0;
    // No Undo: a reminder is a notification already sent (D-68).
    if (told === 0)
      toasts.success({
        title: already > 0 ? "Already reminded today" : "Nobody to remind",
        description: already > 0 ? "One reminder a day: they were reminded today already." : "They have acknowledged already.",
      });
    else if (name) toasts.success({ title: `Reminder sent to ${name}`, description: "In the app and by email. One reminder a day." });
    else
      toasts.success({
        title: "Reminders sent",
        description: `${told} ${told === 1 ? "person was" : "people were"} reminded in the app and by email.${already > 0 ? ` ${already} had been reminded today already.` : ""}`,
      });
    if ((r.data.notPending ?? 0) > 0) reload();
  }
  function published(next: PolicyDocument) {
    setDialog(null);
    setReadVersion(null);
    setTab("read");
    // No Undo: publishing notifies the people the version is for.
    toasts.success({
      title: "Version published",
      description: `${next.current ? versionName(next.current) : "The version"} is published.${next.acknowledgementRequired ? " The people it is for are asked to acknowledge it." : ""}`,
    });
    onChanged();
  }

  const tabs: [Tab, string, number | undefined, TabIconName][] = [
    ["read", "Read", undefined, "book"],
    ["ack", "Acknowledgements", asks ? waiting.length : undefined, "approve"],
    ["versions", "Versions", history.length, "refresh"],
    ["draft", "Draft", undefined, "pencil"],
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === tab);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? tabs.length - 1 : 0;
    const to = step ? tabs[(i + step) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    setTab(to[0]);
    document.getElementById(`${tabsId}-${to[0]}`)?.focus();
  }
  const reading = readVersion ?? d.current?.id ?? null;

  return (
    <section aria-labelledby="policy-detail-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 pt-4 pb-5")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 id="policy-detail-h" className="text-[16px] font-semibold break-words text-ac-fg">
            {d.title}
          </h2>
          <p className="text-[12px] text-ac-muted">
            {categoryLabel(d.category)}
            {d.current ? ` · ${versionName(d.current)}, effective ${dayLabel(d.current.effectiveFrom)}${dueText(d)}` : " · No version yet"} · {acknowledgedLine(d)}
          </p>
          {draft && (
            <p className="text-[12px] text-ac-fg-2">
              Draft {draft.versionLabel ?? "of the next version"} · {draft.chapterCount} {draft.chapterCount === 1 ? "chapter" : "chapters"} · saved {formatDateTime(draft.updatedAt, timeZone)}
              {draft.updatedBy ? ` by ${draft.updatedBy}` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!d.archived && (
            <button
              type="button"
              className={primaryClass}
              onClick={() => {
                // With a draft, publishing is the draft's: a PDF-only version would remove it.
                if (draft) {
                  setTab("draft");
                  setPublishOnLoad(true);
                } else setDialog("publish");
              }}
            >
              <Send aria-hidden="true" className="size-4" />
              {d.current ? "Publish new version" : "Publish first version"}
            </button>
          )}
          {asks && (
            <button type="button" className={buttonClass} disabled={reminding || waiting.length === 0} onClick={() => void remind()}>
              <Busy busy={reminding} label="Reminding…" icon={Bell}>
                Remind {waiting.length} waiting
              </Busy>
            </button>
          )}
          <button type="button" className={buttonClass} onClick={() => setDialog("edit")}>
            <Pencil aria-hidden="true" className="size-4" />
            Edit
          </button>
        </div>
      </div>

      <div role="tablist" aria-label={d.title} onKeyDown={tabKeys} className={cn(tabStripClass, "mx-0")}>
        {tabs.map(([t, label, n, icon]) => (
          <button
            key={t}
            id={`${tabsId}-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls={`${tabsId}-pane`}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            className={tabClass(tab === t)}
          >
            <TabIcon icon={icon} />
            {label}
            {n !== undefined && <TabCount n={n} />}
          </button>
        ))}
      </div>

      <div id={`${tabsId}-pane`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className="grid min-w-0 gap-4">
        {tab === "read" &&
          (reading ? (
            <HandbookReader key={reading} api={api} documentId={d.id} versionId={reading} preview timeZone={timeZone} today={today} openUrl={openUrl} />
          ) : (
            <p className="text-[13px] text-ac-fg-2">No version is published yet. Write a draft, or publish the first version as a PDF.</p>
          ))}

        {tab === "ack" &&
          (!asks ? (
            <p className="text-[13px] text-ac-fg-2">
              {d.archived ? "This document is archived: it asks for no acknowledgement." : !d.current ? "No version is published yet." : "This document asks for no acknowledgement."}
            </p>
          ) : (
            <section aria-labelledby="policy-people-h" className="grid gap-3">
              {/* The KPI strip (L1179-1190). The design's "Most re-read" needs who read which
                  chapter, which HR never sees (D-67). */}
              <div className="overflow-hidden rounded-[10px] border border-ac-border [&>section]:border-t-0">
                <KpiStrip label="Acknowledgements at a glance">
                  <HkKpi
                    icon={CircleCheck}
                    tone="success"
                    label="Acknowledged"
                    value={`${acked} / ${people.length}`}
                    sub={`${people.length ? Math.round((acked / people.length) * 100) : 0}% of the people asked`}
                    subTone="success"
                  />
                  <HkKpi icon={Clock} tone="warning" label="Pending" value={waiting.length} sub={waiting.length ? "Not acknowledged yet" : "Nobody is waiting"} subTone={waiting.length ? "warning" : undefined} />
                  <HkKpi
                    icon={CalendarClock}
                    tone="primary"
                    label="Due by"
                    value={d.current?.dueOn ? dayLabel(d.current.dueOn) : "—"}
                    sub={d.current?.dueOn ? (d.current.dueOn < today ? "Past the due date" : "The version's due date") : "No due date"}
                    subTone={d.current?.dueOn && d.current.dueOn < today ? "error" : undefined}
                  />
                </KpiStrip>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="policy-people-h" className="text-[14px] font-semibold text-ac-fg">
                  {showAll ? "Everyone asked" : `People who haven't acknowledged (${waiting.length})`}
                </h3>
                <button
                  type="button"
                  className={buttonClass}
                  aria-pressed={showAll}
                  onClick={() => {
                    setShowAll(!showAll);
                    setPage(0);
                  }}
                >
                  {showAll ? "Show only those waiting" : "Show everyone"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="relative max-[720px]:w-full">
                  <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
                  <input
                    type="search"
                    aria-label="Search people"
                    placeholder="Search people"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setPage(0);
                    }}
                    className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
                  />
                </span>
                {/* The design filters by branch; the API's list names each person's department. */}
                <label htmlFor={`${tabsId}-dept`} className="sr-only">
                  Department
                </label>
                <select
                  id={`${tabsId}-dept`}
                  value={dept}
                  onChange={(e) => {
                    setDept(e.target.value);
                    setPage(0);
                  }}
                  className={cn(inputClass, "h-8 w-auto max-w-full text-[13px]")}
                >
                  <option value="">All departments</option>
                  {departments.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
                {picked.size > 0 && (
                  <button type="button" className={cn(buttonClass, "h-8 text-[13px]")} disabled={sending !== null} onClick={() => void remindSome([...picked])}>
                    <Busy busy={sending === "picked"} label="Reminding…" icon={Bell}>
                      Remind {picked.size} selected
                    </Busy>
                  </button>
                )}
              </div>
              {lastRemindedAt && <p className="text-[12px] text-ac-muted">Last reminded {formatDateTime(lastRemindedAt, timeZone)}. Reminders are in the app and by email, once a day.</p>}
              {shown.length === 0 ? (
                <p className="text-[13px] text-ac-fg-2">
                  {needle || dept ? "Nobody matches the search or the department." : `Everyone asked has acknowledged ${versionName(d.current!).toLowerCase()}.`}
                </p>
              ) : (
                <div role="region" aria-label="Acknowledgements table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
                  <table className="w-full min-w-[560px] text-left text-[13px]">
                    <thead className="text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                      <tr className="border-y border-ac-border bg-ac-surface-2">
                        {asks && (
                          <th scope="col" className="w-9 py-2.5 pl-3">
                            <input
                              type="checkbox"
                              aria-label="Select all waiting"
                              className="size-4 accent-ac-primary"
                              disabled={pickable.length === 0}
                              checked={allPicked}
                              onChange={() => setPicked(allPicked ? new Set() : new Set(pickable.map((p) => p.employeeId)))}
                            />
                          </th>
                        )}
                        <th scope="col" className="px-3 py-2.5 font-semibold">Employee</th>
                        <th scope="col" className="py-2.5 pr-3 font-semibold">Department</th>
                        <th scope="col" className="py-2.5 pr-3 font-semibold">{versionName(d.current!)}</th>
                        <th scope="col" className="py-2.5 pr-3 font-semibold">Last acknowledged</th>
                        {asks && (
                          <th scope="col" className="py-2.5 pr-3">
                            <span className="sr-only">Reminder</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((p) => (
                        <tr key={p.employeeId} className="border-b border-ac-border last:border-0">
                          {asks && (
                            <td className="py-2 pl-3">
                              {remindable(p) && (
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${p.name}`}
                                  className="size-4 accent-ac-primary"
                                  checked={picked.has(p.employeeId)}
                                  onChange={() =>
                                    setPicked((s) => {
                                      const n = new Set(s);
                                      if (n.has(p.employeeId)) n.delete(p.employeeId);
                                      else n.add(p.employeeId);
                                      return n;
                                    })
                                  }
                                />
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2">
                            <span className="font-medium text-ac-fg">{p.name}</span> <span className="text-ac-muted">{p.employeeCode}</span>
                          </td>
                          <td className="py-2 pr-3 text-ac-fg-2">{p.department ?? "—"}</td>
                          <td className="py-2 pr-3">
                            {p.acknowledgedAt ? (
                              <StatusPill status="approved" label={`Acknowledged ${formatDate(p.acknowledgedAt, timeZone)}`} />
                            ) : d.current?.dueOn && d.current.dueOn < today ? (
                              <StatusPill status="rejected" label="Overdue" />
                            ) : (
                              <StatusPill status="pending" label="Waiting" />
                            )}
                          </td>
                          <td className="py-2 pr-3 text-ac-fg-2">{p.lastAcknowledgedVersion != null ? `Version ${p.lastAcknowledgedVersion}` : "Never"}</td>
                          {asks && (
                            <td className="py-2 pr-3 text-right whitespace-nowrap">
                              {!p.acknowledgedAt &&
                                (remindedHere.has(p.employeeId) ? (
                                  <StatusPill status="info" label="Reminded" />
                                ) : (
                                  <button
                                    type="button"
                                    className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                                    aria-label={`Remind ${p.name}`}
                                    disabled={sending !== null}
                                    onClick={() => void remindSome([p.employeeId], p.name)}
                                  >
                                    <Busy busy={sending === p.employeeId} label="Reminding…" icon={Bell}>
                                      Remind
                                    </Busy>
                                  </button>
                                ))}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {filtered.length > ACK_PAGE && (
                <nav aria-label="Pages" className="flex flex-wrap items-center justify-end gap-2 text-[12px] text-ac-muted">
                  <span className="mr-auto tabular-nums">{`Showing ${at * ACK_PAGE + 1}–${at * ACK_PAGE + shown.length} of ${filtered.length}`}</span>
                  <IconTip tip="Previous page">
                    <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>
                      <ChevronLeft aria-hidden="true" className="size-4" />
                    </button>
                  </IconTip>
                  <IconTip tip="Next page">
                    <button type="button" className={cn(buttonClass, "px-2")} aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </button>
                  </IconTip>
                </nav>
              )}
              <p className="text-[12px] text-ac-muted">
                You see whether each person acknowledged, never which chapters they read. Remind one person, those you select, or everyone waiting; in the app and by email, once a day each.
              </p>
            </section>
          ))}

        {tab === "versions" &&
          (history.length === 0 ? (
            <p className="text-[13px] text-ac-fg-2">No version is published yet. Write a draft, or publish the first version as a PDF.</p>
          ) : (
            <div role="region" aria-label="Versions table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
              <table aria-label="Versions" className="w-full min-w-[860px] text-left text-[13px]">
                <thead className="text-[12px] text-ac-muted">
                  <tr className="border-b border-ac-border">
                    <th scope="col" className="py-2 pr-3 font-medium">Version</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Summary of changes</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Effective</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Published</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Acknowledged</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                    <th scope="col" className="py-2 font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((v, i) => {
                    const s = status.get(v.id);
                    const name = versionName(v);
                    return (
                      <tr key={v.id} className="border-b border-ac-border align-top last:border-0">
                        <td className="py-2.5 pr-3 font-mono text-[12.5px] font-medium text-ac-fg">v{v.label || v.versionNumber}</td>
                        <td className="max-w-[320px] py-2.5 pr-3 text-ac-fg-2">
                          {v.title && v.title !== d.title && <span className="block text-[12px] text-ac-muted">Published as {v.title}</span>}
                          <span className="break-words">{v.changeSummary ?? "—"}</span>
                          <span className="block text-[12px] text-ac-muted">
                            {v.chapterCount ? `${v.chapterCount} ${v.chapterCount === 1 ? "chapter" : "chapters"}` : "PDF"}
                            {v.chapterCount && v.file ? " and a PDF" : ""} · for {audienceLine(v.audience).replace(/^./, (c) => c.toLowerCase())}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-ac-fg-2">
                          {dayLabel(v.effectiveFrom)}
                          {v.dueOn && <span className="block text-[12px] text-ac-muted">due {dayLabel(v.dueOn)}</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-ac-fg-2">
                          {formatDate(v.publishedAt, timeZone)}
                          {v.publishedBy && <span className="block text-[12px] text-ac-muted">by {v.publishedBy}</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-ac-fg-2 num">{i === 0 && d.acknowledgementRequired ? `${v.acknowledgements ?? 0} / ${d.audience}` : (v.acknowledgements ?? 0)}</td>
                        <td className="py-2.5 pr-3">{s ? <StatusPill status={VERSION_STATUS[s].pill} label={VERSION_STATUS[s].label} /> : <span className="text-ac-muted">—</span>}</td>
                        <td className="py-2.5">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              className={buttonClass}
                              aria-label={`View: ${name}`}
                              onClick={() => {
                                setReadVersion(v.id);
                                setTab("read");
                              }}
                            >
                              View
                            </button>
                            <button type="button" className={buttonClass} aria-label={`PDF: ${name}`} disabled={pdf.busy !== null} onClick={() => void pdf.download(v, v.title ?? d.title)}>
                              <Busy busy={pdf.busy === v.id || (!!v.file && pdf.busy === v.file.id)} label="Preparing the PDF…" icon={Download}>
                                PDF
                              </Busy>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

        {tab === "draft" &&
          (d.archived ? (
            <p className="text-[13px] text-ac-fg-2">This document is archived. Restore it to prepare a new version.</p>
          ) : (
            <DraftEditor key={d.current?.id ?? "none"} api={api} doc={d} timeZone={timeZone} today={today} dueDays={dueDays} publishOnLoad={publishOnLoad} onPublishHandled={() => setPublishOnLoad(false)} onPublished={published} />
          ))}
      </div>

      {dialog === "publish" && <PublishDrawer api={api} doc={d} today={today} dueDays={dueDays} chapters={null} onClose={() => setDialog(null)} onPublished={published} />}
      {dialog === "edit" && (
        <DocumentDialog
          api={api}
          open
          existing={d}
          defaultAcknowledgement={defaultAcknowledgement}
          onOpenChange={(o) => !o && setDialog(null)}
          onSaved={() => {
            setDialog(null);
            toasts.success({ title: "Changes saved", description: "Changes saved." });
            onChanged();
          }}
        />
      )}
    </section>
  );
}

/** The policies settings: the acknowledgement default for new documents, with its source and lock. */
function SettingsCard({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [days, setDays] = useState<SettingsDays | null>(null);
  const [dayErrors, setDayErrors] = useState<Partial<Record<keyof SettingsDays, string>>>({});
  if (state.kind === "loading") return <LoadingRows rows={1} label="Loading the policies settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const lock = area.kind === "ok" ? area.data.data.find((x) => x.area === "policies")?.lock : undefined;
  const f: SettingsDays = days ?? {
    acknowledgementDays: String(s.acknowledgementDays),
    reminderFirstDays: String(s.reminderFirstDays),
    reminderLastDays: String(s.reminderLastDays),
  };

  async function save(acknowledgementDefault: boolean, d: SettingsDays, done: string | null) {
    setProblem(null);
    setBusy(true);
    const r = await saveSettings(
      api,
      { acknowledgementDefault, acknowledgementDays: Number(d.acknowledgementDays), reminderFirstDays: Number(d.reminderFirstDays), reminderLastDays: Number(d.reminderLastDays) },
      state.kind === "ok" ? (state.etag ?? s.version) : s.version,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") setProblem(r.kind === "stale" ? "Someone else changed the settings. They are shown again." : refusal(r));
    else {
      setDays(null);
      // The outcome is a toast (D-68); a refusal stays inline beside the settings.
      if (done) toasts.success({ title: "Settings saved", description: done });
    }
    reload();
  }
  const saved0: SettingsDays = { acknowledgementDays: String(s.acknowledgementDays), reminderFirstDays: String(s.reminderFirstDays), reminderLastDays: String(s.reminderLastDays) };
  function toggle(v: boolean) {
    void save(v, saved0, null);
  }
  function saveDays() {
    const e = settingsDaysErrors(f);
    setDayErrors(e);
    if (Object.keys(e).length) return;
    void save(s.acknowledgementDefault, f, "The days are saved.");
  }
  const dayField = (key: keyof SettingsDays, label: string, hint: string) => (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      min={0}
      value={f[key]}
      hint={hint}
      error={dayErrors[key]}
      disabled={busy || !!lock}
      onChange={(e) => setDays({ ...f, [key]: e.target.value })}
    />
  );

  return (
    <section aria-labelledby="policy-settings-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <h2 id="policy-settings-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
        Policies settings
        <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
      </h2>
      <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}. Each change is a new version, and each document's own setting is versioned with it.</p>
      {lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(lock)}. Documents, new versions and these settings are read-only until an org admin unlocks them in Admin › Policy settings.
        </p>
      )}
      <Check
        label="New documents ask employees to acknowledge each version"
        hint="You can change it for each document."
        checked={s.acknowledgementDefault}
        disabled={busy || !!lock}
        onChange={(v) => toggle(v)}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        {dayField("acknowledgementDays", "Days to acknowledge", "A new version is due this many days after publishing.")}
        {dayField("reminderFirstDays", "First reminder (days before)", "0 turns it off.")}
        {dayField("reminderLastDays", "Last reminder (days before)", "0 turns it off. On the due date, managers and HR are told who is overdue.")}
      </div>
      <div className="grid justify-items-start gap-3">
        {problem && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
            {problem}
          </p>
        )}
        <button type="button" className={buttonClass} disabled={busy || !!lock} onClick={saveDays}>
          <Busy busy={busy} label="Saving…">
            Save the days
          </Busy>
        </button>
      </div>
    </section>
  );
}

export function HrPolicies({
  api,
  timeZone,
  today,
  openUrl = (url) => window.open(url, "_blank", "noopener,noreferrer") ?? window.location.assign(url),
}: {
  api: ApiClient;
  timeZone: string;
  today: string;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => listDocuments(api), [api]);
  const [settings] = useLoad(() => getSettings(api), [api]);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const defaultAck = settings.kind === "ok" ? settings.data.acknowledgementDefault : true;
  const header = (
    <PageHeader
      title="Policies"
      description="Write the handbook and policies as chapters, or publish them as PDFs. Employees read each new version and acknowledge it; you see who hasn't."
      actions={
        <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
          <FilePlus2 aria-hidden="true" className="size-4" />
          Add document
        </button>
      }
    />
  );
  const dialog = adding && (
    <DocumentDialog
      api={api}
      open
      defaultAcknowledgement={defaultAck}
      onOpenChange={setAdding}
      onSaved={(d) => {
        setAdding(false);
        setSelected(d.id);
        reload();
      }}
    />
  );
  if (state.kind === "loading")
    return (
      <>
        {header}
        <LoadingRows rows={3} label="Loading policy documents" />
      </>
    );
  if (state.kind !== "ok")
    return (
      <>
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  const docs = state.data.data;
  const current = docs.find((d) => d.id === selected) ?? null;
  const inUse = docs.filter((d) => !d.archived).length;
  const waiting = docs
    .filter((d) => d.current && d.acknowledgementRequired && !d.archived)
    .reduce((n, d) => n + (d.audience - d.acknowledged), 0);
  return (
    <>
      {header}
      {docs.length === 0 ? (
        <EmptyState title="No policy documents yet">Add the employee handbook or a policy, then publish its first version as a PDF.</EmptyState>
      ) : (
        <>
          <p role="status" className="text-[13px] text-ac-fg-2">
            {inUse} {inUse === 1 ? "document" : "documents"} in use · {waiting} {waiting === 1 ? "acknowledgement is" : "acknowledgements are"} waiting
          </p>
          <ul className="grid gap-2" aria-label="Policy documents">
            {docs.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  aria-pressed={d.id === selected}
                  onClick={() => setSelected(d.id === selected ? null : d.id)}
                  className={cn(
                    cardClass,
                    "grid w-full min-w-0 gap-1 px-4 py-3 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    d.id === selected && "border-ac-primary",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold break-words text-ac-fg">{d.title}</span>
                    {d.archived ? <StatusPill status="archived" label="Archived" /> : !d.current ? <StatusPill status="draft" label="Not published" /> : null}
                  </span>
                  <span className="text-[12px] text-ac-muted">
                    {categoryLabel(d.category)}
                    {d.current ? ` · Version ${d.current.versionNumber}, effective ${dayLabel(d.current.effectiveFrom)}${dueText(d)}` : ""} · {acknowledgedLine(d)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {current && (
            <DocumentDetail
              key={current.id}
              api={api}
              doc={current}
              timeZone={timeZone}
              today={today}
              dueDays={settings.kind === "ok" ? settings.data.acknowledgementDays : 14}
              defaultAcknowledgement={defaultAck}
              onChanged={reload}
              openUrl={openUrl}
            />
          )}
        </>
      )}
      <SettingsCard api={api} />
      {dialog}
    </>
  );
}
