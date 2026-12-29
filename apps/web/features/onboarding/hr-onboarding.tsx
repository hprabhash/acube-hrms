"use client";
// HR's onboarding (HR-006; IMP-122 point 8; Onboarding.dc.html, DESIGN_SPEC_ONBOARDING.md): the
// header with "Add new joiner" and the tabs (L1116-1131, L2104-2106), the KPIs (L1133, L2107), the
// joining calendar (L1135-1143, L2121-2122), "Needs your attention" (L1144-1147) and the four-stage
// board (L1149-1167, L2115-2120); the record sheet (onboarding-sheet.tsx) and the add drawer
// (joiner-form.tsx). Every figure, readiness and attention row comes from GET /hr/onboarding
// (IMP-121), where the design hard-coded them. Project additions: attention actions really remind
// (POST remind), assign a buddy (the sheet's edit) or open the record; empty states for the
// calendar and the attention list; the "New joiner's view" tab previews a joiner HR picks, where
// the design fixed one sample person. Holders of onboarding.it and onboarding.view read the same
// page without HR's actions or the joiner's view, with only their own items and figures (IMP-128,
// KL-110). The design's 360ms tab loading (L2092) is not copied: nothing loads.
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { ChartLine, CircleCheck, Clock, FileText, Laptop, Plus, Settings, TriangleAlert, User } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFocusAfter } from "@/components/app/focus-after";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, inputClass, LoadingRows, PageHeader, primaryClass, TabCount, TabIcon, tabClass, tabStripClass } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ghostSmall } from "@/features/announcements/announcement-parts";
import { toasts } from "@/components/app/toast";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { JoinerForm } from "./joiner-form";
import { getOnboarding, getOverview, getSettings, remindJoiner, type Attention, type Card, type Overview } from "./onboarding-client";
import { attentionRow, BAR_WORDS, COLUMNS, countdown, dateTile, longDay, monthName, nextWords, OWNER_FOR_JOINER, plural, READINESS, REMINDED, roleWords, shortDay } from "./onboarding-logic";
import { Bar, ChecklistCard, DayOneCard, FILL, JoinerLayout, Panel, PeopleCard, PersonAvatar, SOFT, TonePill } from "./onboarding-parts";
import { OnboardingSheet, sheetRefusal } from "./onboarding-sheet";

const SUBTITLE = "New joiners from offer to day one: documents, IT setup, buddy and first-week plan.";
const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

// COLS (L2095): offer accepted c4, documents warning, IT setup c2, joined success.
const COLUMN_DOT: Record<keyof typeof COLUMNS, string> = { offer_accepted: "bg-ac-c4", documents: "bg-ac-warning", it_setup: "bg-ac-c2", joined: "bg-ac-success" };

type Opened = { list: readonly Card[]; index: number; edit?: boolean } | null;
type View = "pipeline" | "preview";

export function HrOnboarding({
  api,
  manages,
  organization,
  canSettings = false,
}: {
  api: ApiClient;
  /** onboarding.manage: add, remind, move, withdraw. */
  manages: boolean;
  organization: string;
  /** Z-52d: all-branch onboarding.manage, which reads and changes the settings. */
  canSettings?: boolean;
}) {
  const [state, reload] = useLoad(() => getOverview(api), [api]);
  // The calendar window and the day-one plan; all-branch managers only, so it may be refused.
  const [settings] = useLoad(() => getSettings(api), [api]);
  const [view, setView] = useState<View>("pipeline");
  const [opened, setOpened] = useState<Opened>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const tabsId = useId();
  const focusAfter = useFocusAfter();

  // Outcomes are toasts (D-68).
  const say = (f: { title: string; detail: string }) => toasts.success({ title: f.title, description: f.detail });
  const open = (c: Card, list: readonly Card[], edit = false) => setOpened({ list, index: Math.max(0, list.findIndex((x) => x.id === c.id)), edit });

  async function remind(a: Attention) {
    setBusy(a.onboardingId);
    const r = await remindJoiner(api, a.onboardingId);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't record the reminder", description: sheetRefusal(r) });
    say({ title: `Reminder recorded for ${first(a.employee.displayName)}`, detail: REMINDED });
    reload();
  }

  const data = state.kind === "ok" ? state.data : null;
  // Everyone on the page, once: the calendar's order, then the rest of the board.
  const everyone: Card[] = data ? [...data.calendar, ...data.board.flatMap((c) => c.data).filter((c) => !data.calendar.some((x) => x.id === c.id))] : [];
  const waiting = data ? everyone.filter((c) => c.stage !== "joined").length : undefined;
  const weeks = settings.kind === "ok" ? settings.data.thresholds.calendarWeeks : null;

  let body: ReactNode;
  if (state.kind === "loading") body = <LoadingRows rows={5} label="Loading onboarding" />;
  else if (state.kind !== "ok") body = <ErrorState message={`The onboarding pipeline could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else if (view === "pipeline")
    body = (
      <Pipeline
        data={state.data}
        weeks={weeks}
        manages={manages}
        busy={busy}
        onOpen={(c, list) => open(c, list)}
        onAttention={(a, action) => {
          const card = everyone.find((c) => c.id === a.onboardingId);
          if (action === "remind") return void remind(a);
          if (card) open(card, everyone, action === "assign");
        }}
      />
    );
  else if (manages) body = <Preview api={api} people={everyone} organization={organization} agenda={settings.kind === "ok" ? settings.data.agenda : settings.kind === "loading" ? [] : null} />;

  // The joiner's view only for managers: IT and payroll receive only their own items (IMP-128),
  // so a preview built from them would not be what the joiner sees.
  const tabs: [View, string, number | undefined, TabIconName][] = [
    ["pipeline", "HR pipeline", waiting, "users"],
    ...(manages ? [["preview", "New joiner's view", undefined, "user"] as [View, string, undefined, TabIconName]] : []),
  ];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === view);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? tabs.length - 1 : 0;
    const to = step ? tabs[(i + step) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    setView(to[0]);
    document.getElementById(`${tabsId}-${to[0]}`)?.focus();
  }

  const current = opened ? opened.list[opened.index] : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Onboarding"
        description={SUBTITLE}
        actions={
          (manages || canSettings) && (
            <>
              {canSettings && (
                <Link href="/hr/onboarding/settings" className={cn(buttonClass, "h-8 px-3.5")}>
                  <Settings aria-hidden="true" className="size-4" />
                  Settings
                </Link>
              )}
              {manages && (
                <button type="button" className={cn(primaryClass, "h-8 px-3.5")} onClick={() => setAdding(true)}>
                  <Plus aria-hidden="true" className="size-4" />
                  Add new joiner
                </button>
              )}
            </>
          )
        }
        tabs={
          <div role="tablist" aria-label="Sections" onKeyDown={tabKeys} className={tabStripClass}>
            {tabs.map(([t, label, n, icon]) => (
              <button
                key={t}
                id={`${tabsId}-${t}`}
                type="button"
                role="tab"
                aria-selected={view === t}
                aria-controls={`${tabsId}-pane`}
                tabIndex={view === t ? 0 : -1}
                onClick={() => setView(t)}
                className={tabClass(view === t)}
              >
                <TabIcon icon={icon} />
                {label}
                {n !== undefined && (
                  <>
                    {" "}
                    <TabCount n={n} />
                  </>
                )}
              </button>
            ))}
          </div>
        }
      />
      <div id={`${tabsId}-pane`} role="tabpanel" aria-labelledby={`${tabsId}-${view}`} className="flex min-w-0 flex-col gap-5">
        {body}
      </div>
      {adding && (
        <JoinerForm
          api={api}
          onClose={() => setAdding(false)}
          onDone={(saved, d) => {
            setAdding(false);
            say({
              title: `${d.firstName.trim()} ${d.lastName.trim()} added`,
              detail: d.sendWelcomeEmail
                ? `Welcome requested for ${saved.personalEmail}. The email to their personal address isn't sent yet; a joiner who can sign in gets a notification.`
                : "Their checklist is ready.",
            });
            reload();
          }}
        />
      )}
      {opened && current && (
        <OnboardingSheet
          key={opened.edit ? `${current.id}-edit` : current.id}
          api={api}
          id={current.id}
          manages={manages}
          startEditing={opened.edit}
          position={{
            index: opened.index,
            total: opened.list.length,
            prev: opened.list[opened.index - 1]?.employee.displayName,
            next: opened.list[opened.index + 1]?.employee.displayName,
          }}
          onMove={(by) => setOpened((o) => (o ? { ...o, edit: false, index: Math.min(o.list.length - 1, Math.max(0, o.index + by)) } : o))}
          onClose={() => setOpened(null)}
          onChanged={reload}
          onWithdrawn={(x) => {
            setOpened(null);
            // The card that opened the sheet leaves the board, so focus goes to the section's tab.
            focusAfter(() => [document.getElementById(`${tabsId}-${view}`)]);
            say({ title: `${x.employee.displayName} withdrawn`, detail: "Their employee record is closed." });
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---- The HR pipeline tab ----

function Pipeline({
  data,
  weeks,
  manages,
  busy,
  onOpen,
  onAttention,
}: {
  data: Overview;
  weeks: number | null;
  manages: boolean;
  busy: string | null;
  onOpen: (c: Card, list: readonly Card[]) => void;
  onAttention: (a: Attention, action: "remind" | "assign" | "open") => void;
}) {
  const k = data.kpis;
  return (
    <>
      {/* The KPI card (`.pr-card.pr-stats` L1133, kpi() L2087-2089): icon chips in the design's
          tones, ChartLine for a count, Clock for the warning and CircleCheck for the success. */}
      <div className={cn(cardClass, "overflow-hidden [&>section]:border-t-0")}>
        <KpiStrip label="Onboarding at a glance">
          <HkKpi icon={ChartLine} tone="primary" label={`Joining in ${monthName(data.today)}`} value={k.joiningThisMonth} sub={nextWords(k)} />
          <HkKpi icon={Clock} tone="warning" label="Documents pending" value={k.documentsPending} sub={`Across ${plural(k.documentsPendingJoiners, "joiner")}`} subTone="warning" />
          <HkKpi icon={ChartLine} tone="primary" label="IT setups due" value={k.itSetupsDue} sub="Joiners with IT items pending" />
          <HkKpi
            icon={CircleCheck}
            tone="success"
            label="Avg time to ready"
            value={k.averageDaysToReady === null ? "—" : plural(k.averageDaysToReady, "day")}
            sub="Offer accepted → all set"
            subTone="success"
          />
        </KpiStrip>
      </div>
      <div className="grid items-start gap-5 min-[1101px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel
          title="Joining calendar"
          text="Who starts when, and whether they'll be ready"
          aside={weeks !== null && <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-ac-surface-2 px-[9px] text-[12px] font-semibold text-ac-fg-2">{`Next ${weeks} weeks`}</span>}
        >
          {data.calendar.length ? (
            <ul className="flex flex-col">
              {data.calendar.map((c) => (
                <CalendarRow key={c.id} card={c} onOpen={() => onOpen(c, data.calendar)} />
              ))}
            </ul>
          ) : (
            <p className="px-[18px] py-6 text-center text-[13px] text-ac-muted">Nobody is joining in this window.</p>
          )}
        </Panel>
        <Panel
          title="Needs your attention"
          text="Things that will stop someone starting on time"
          aside={
            <span className={cn("grid h-6 min-w-6 place-items-center rounded-full px-[7px] text-[12px] font-bold tabular-nums", data.attention.length ? SOFT.error : SOFT.neutral)}>{data.attention.length}</span>
          }
        >
          {data.attention.length ? (
            <ul>
              {data.attention.map((a) => (
                <AttentionItem key={`${a.kind}-${a.onboardingId}`} a={a} manages={manages} busy={busy === a.onboardingId} onAct={(action) => onAttention(a, action)} />
              ))}
            </ul>
          ) : (
            <p className="px-[18px] py-6 text-center text-[13px] text-ac-muted">Nothing needs attention.</p>
          )}
        </Panel>
      </div>
      <Panel title="Pipeline" text="Open a person to see their checklist, send a reminder or move them on">
        <div className="grid gap-3 bg-ac-surface-2 p-3.5 sm:grid-cols-2 min-[1101px]:grid-cols-4">
          {data.board.map((col) => {
            const stage = col.stage as keyof typeof COLUMNS;
            return (
              <section key={col.stage} aria-label={COLUMNS[stage]} className="flex min-w-0 flex-col gap-2.5">
                <div className="flex items-center gap-2 px-1 py-0.5 text-[13px] font-semibold text-ac-fg">
                  <i aria-hidden="true" className={cn("size-2 rounded-full", COLUMN_DOT[stage])} />
                  <span className="flex-1">{COLUMNS[stage]}</span>
                  <b className="grid h-5 min-w-5 place-items-center rounded-full border border-ac-border bg-ac-card px-1.5 text-[11px] tabular-nums">{col.count}</b>
                </div>
                {col.data.length > 0 && (
                  <ul className="flex flex-col gap-2.5">
                    {col.data.map((c) => (
                      <BoardCard key={c.id} card={c} dot={COLUMN_DOT[stage]} onOpen={() => onOpen(c, col.data)} />
                    ))}
                  </ul>
                )}
                {col.data.length === 0 && <div className="rounded-xl border border-dashed border-ac-border-strong p-[18px] text-center text-[12px] text-ac-muted">Nobody here</div>}
              </section>
            );
          })}
        </div>
      </Panel>
    </>
  );
}

/**
 * `.ob-day` (L701-714): the whole row opens the record. The name is the button and covers the row
 * (so its name is what it shows, WCAG 2.5.3); the role describes it. On phones the bar and pill
 * wrap under the name.
 */
function CalendarRow({ card: c, onOpen }: { card: Card; onOpen: () => void }) {
  const rest = useId();
  const tile = dateTile(c.joiningDate);
  const [word, tone] = READINESS[c.readiness];
  const soon = c.daysToJoining <= 7;
  return (
    <li className="relative grid w-full grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 border-t border-ac-border px-[18px] py-2.5 text-ac-fg first:border-t-0 hover:bg-ac-surface-2 has-[button:focus-visible]:ring-[3px] has-[button:focus-visible]:ring-ac-ring/50 has-[button:focus-visible]:ring-inset sm:grid-cols-[44px_minmax(0,1.3fr)_minmax(120px,1fr)_104px]">
      <span className={cn("flex size-11 flex-col items-center justify-center rounded-[10px] leading-none", soon ? "bg-ac-primary text-ac-primary-fg" : "bg-ac-surface-2 text-ac-fg")}>
        <b className="text-[16px] font-bold">{tile.day}</b>
        <small className="mt-0.5 text-[10px] font-semibold tracking-[.04em] uppercase">{tile.month}</small>
      </span>
      <span className="min-w-0">
        <button
          type="button"
          aria-describedby={rest}
          onClick={onOpen}
          className="block max-w-full cursor-pointer truncate text-left text-[13px] font-semibold text-ac-fg outline-none after:absolute after:inset-0 after:content-['']"
        >
          {c.employee.displayName}
        </button>
        <span id={rest} className="block break-words text-[12px] text-ac-muted">
          {roleWords(c)}
        </span>
      </span>
      <span className="col-start-2 flex flex-col gap-[5px] sm:col-start-auto">
        <span className="flex justify-between gap-2 text-[12px] text-ac-fg-2">
          <span className="tabular-nums">{`${c.progress.done}/${c.progress.total}`}</span>
          <span>{countdown(c)}</span>
        </span>
        <Bar percent={c.progress.percent} fill={FILL[tone]} />
      </span>
      <TonePill tone={tone} className="col-start-2 justify-self-start sm:col-start-auto sm:justify-self-end">
        {word}
      </TonePill>
    </li>
  );
}

// "Needs your attention" icons (L2123): the buddy row uses `user`.
const ATT_ICON = { alert: TriangleAlert, laptop: Laptop, user: User, file: FileText };

function AttentionItem({ a, manages, busy, onAct }: { a: Attention; manages: boolean; busy: boolean; onAct: (action: "remind" | "assign" | "open") => void }) {
  const row = attentionRow(a, manages);
  const Icon = ATT_ICON[row.icon];
  const name = a.employee.displayName;
  const [label, aria] = row.action === "remind" ? ["Remind", `Remind ${name}`] : row.action === "assign" ? ["Assign", `Assign a buddy to ${name}`] : ["Open", `Open ${name}`];
  return (
    <li className="flex items-center gap-3 border-t border-ac-border px-[18px] py-[11px] first:border-t-0">
      <span aria-hidden="true" className={cn("grid size-[30px] shrink-0 place-items-center rounded-[9px]", SOFT[row.tone])}>
        <Icon className="size-3.5" strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block text-[13px] font-semibold break-words text-ac-fg">{row.title}</strong>
        <small className="block text-[12px] break-words text-ac-muted">{row.detail}</small>
      </span>
      <button type="button" aria-label={aria} className={ghostSmall} disabled={busy} onClick={() => onAct(row.action)}>
        <Busy busy={busy} label={`${label}: in progress`}>
          {label}
        </Busy>
      </button>
    </li>
  );
}

/**
 * `.ob-card` (L729-740): the whole card opens the record; hover lifts 1px (none with reduced
 * motion). The name is the button and covers the card, as on the calendar.
 */
function BoardCard({ card: c, dot, onOpen }: { card: Card; dot: string; onOpen: () => void }) {
  const rest = useId();
  const [, tone] = READINESS[c.readiness];
  return (
    <li className="relative flex w-full flex-col gap-3 rounded-xl border border-ac-border bg-ac-card p-3 text-ac-fg shadow-xs transition-[border-color,transform] duration-(--duration-fast) ac-lift hover:-translate-y-px hover:border-ac-border-strong has-[button:focus-visible]:ring-[3px] has-[button:focus-visible]:ring-ac-ring/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <span className="flex items-center gap-2.5">
        <PersonAvatar name={c.employee.displayName} />
        <span className="min-w-0 flex-1">
          <button
            type="button"
            aria-describedby={rest}
            onClick={onOpen}
            className="block max-w-full cursor-pointer truncate text-left text-[13px] font-semibold text-ac-fg outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
          >
            {c.employee.displayName}
          </button>
          <span id={rest} className="block break-words text-[12px] text-ac-muted">
            {roleWords(c)}
          </span>
        </span>
      </span>
      <span className="grid grid-cols-3 gap-2">
        {c.progress.groups.map((g) => (
          <span key={g.group} className="flex min-w-0 flex-col gap-1">
            <span className="flex justify-between gap-1 text-[11px] text-ac-muted">
              <span className="truncate">{BAR_WORDS[g.group]}</span>
              <span className="tabular-nums">{`${g.done}/${g.total}`}</span>
            </span>
            <Bar percent={g.total ? (g.done / g.total) * 100 : 0} fill={g.total > 0 && g.done === g.total ? "bg-ac-success" : dot} />
          </span>
        ))}
      </span>
      {c.blockerNote && (
        <span className="flex items-start gap-1.5 rounded-lg bg-ac-warning-soft px-[9px] py-[7px] text-[12px] leading-[1.35] font-medium break-words text-ac-warning">
          <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {c.blockerNote}
        </span>
      )}
      <span className="flex items-center gap-2 border-t border-dashed border-ac-border pt-2.5 text-[12px] text-ac-fg-2">
        {c.manager ? (
          <>
            <PersonAvatar name={c.manager.displayName} size={20} />
            <span className="min-w-0 flex-1 truncate">{first(c.manager.displayName)}</span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate text-ac-muted">No manager</span>
        )}
        <span className={cn("inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap", SOFT[tone])}>{countdown(c)}</span>
      </span>
    </li>
  );
}

// ---- The "New joiner's view" tab: a preview of a chosen joiner's own page ----

function Preview({ api, people, organization, agenda }: { api: ApiClient; people: Card[]; organization: string; agenda: Parameters<typeof DayOneCard>[0]["agenda"] }) {
  const [picked, setPicked] = useState<string>("");
  const pickId = useId();
  const chosen = people.find((p) => p.id === picked) ?? people[0];
  const [state, reload] = useLoad(async () => (chosen ? getOnboarding(api, chosen.id) : ({ kind: "not_found" } as const)), [api, chosen?.id]);
  if (!chosen) return <EmptyState title="Nobody to preview">Add a joiner to see the checklist they get.</EmptyState>;
  let body: ReactNode;
  // The preview stays mounted when another joiner is picked, and a load keeps its last answer until
  // the new one arrives. A record that is not the chosen joiner's is not shown under their name.
  if (state.kind === "loading" || (state.kind === "ok" && state.data.id !== chosen.id)) body = <LoadingRows rows={4} label="Loading the preview" />;
  else if (state.kind !== "ok") body = <ErrorState message={`The preview could not be loaded. ${failMessage(state)}`} onRetry={reload} />;
  else {
    const x = state.data;
    const name = first(x.employee.displayName);
    body = (
      <JoinerLayout
        checklist={
          <ChecklistCard
            label={`${x.employee.displayName}'s checklist`}
            kicker={`Welcome to ${organization}, ${name}`}
            title={x.stage === "joined" ? `You joined on ${longDay(x.joiningDate)}` : `Get ready for ${longDay(x.joiningDate)}`}
            text="Finish these before your first day. HR checks the items that need it."
            percent={x.progress.percent}
            items={x.items}
            owners={OWNER_FOR_JOINER}
          />
        }
        side={
          <>
            <PeopleCard
              people={{
                manager: x.manager && { displayName: x.manager.displayName, designation: null },
                buddy: x.buddy && { displayName: x.buddy.displayName, designation: null },
                hrPartner: x.hrPartner && { displayName: x.hrPartner.displayName, designation: null },
              }}
            />
            <DayOneCard day={shortDay(x.joiningDate)} agenda={agenda} />
          </>
        }
      />
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <label htmlFor={pickId} className="text-[13px] font-semibold text-ac-fg">
            Joiner
          </label>
          <select id={pickId} value={chosen.id} onChange={(e) => setPicked(e.target.value)} className={cn(inputClass, "h-9 w-[260px] max-w-full")}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.employee.displayName}
              </option>
            ))}
          </select>
        </div>
        <p className="min-w-0 flex-1 basis-[240px] text-[12.5px] text-ac-muted">{`What ${first(chosen.employee.displayName)} sees on their own Onboarding page. Tick items for them from their record.`}</p>
      </div>
      {body}
    </>
  );
}

