"use client";
// Organisation › Org chart (ORG-007; Organisation.dc.html L1020-1075, CSS L168-176, L290-310,
// L539-550): a pannable, zoomable reporting structure built from the directory (no new API).
// The root card, the first level with team chips, the second level with each manager's team
// behind a toggle, the "Reporting structure" title, the hint and the chart controls. Keyboard:
// arrows pan, + and - zoom, 0 resets, F fits. Additions (recorded, IMP-139): several roots sit
// side by side when the company has more than one person without a manager; a third-level
// member with their own reports shows the count; joiners and leavers are left out.
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  Hand,
  Maximize,
  Minus,
  Plus,
  Users,
} from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listEmployees, type EmployeeSummary } from "@/features/employees/employees-client";
import { buildChart, clampZoom, fitView, initials, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, type ChartNode, type ChartPerson, type View } from "./org-chart-logic";

const PAN = 80;
const HOME: View = { x: 0, y: 0, z: 1 };

/** Every page of the directory (100 at a time), to the end: a partial chart is never shown as
 *  whole (Codex, IMP-139). A cursor that repeats is an error, not an endless loop. */
async function wholeDirectory(api: ApiClient): Promise<Result<EmployeeSummary[]>> {
  const all: EmployeeSummary[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const r = await listEmployees(api, { limit: 100, cursor });
    if (r.kind !== "ok") return r;
    all.push(...r.data.data);
    cursor = r.data.page.nextCursor ?? undefined;
    if (!cursor) return { kind: "ok", data: all };
    if (seen.has(cursor)) return { kind: "error" };
    seen.add(cursor);
  }
}

const toPerson = (e: EmployeeSummary): ChartPerson => ({
  id: e.id,
  name: e.displayName,
  title: e.position?.designation.name ?? "",
  team: e.position?.department.name ?? "",
  managerId: e.position?.reportingManager?.id ?? null,
  status: e.status,
});

export function OrgChart({ api, canOpenProfiles }: { api: ApiClient; canOpenProfiles: boolean }) {
  const [state, reload] = useLoad(() => wholeDirectory(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the organisation chart" />;
  if (state.kind === "signed_out") {
    goToSignIn();
    return null;
  }
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <ChartView people={state.data} canOpenProfiles={canOpenProfiles} />;
}

function ChartView({ people, canOpenProfiles }: { people: EmployeeSummary[]; canOpenProfiles: boolean }) {
  const chart = useMemo(() => buildChart(people.map(toPerson)), [people]);
  const [view, setView] = useState<View>(HOME);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  // Glide only after the reader moves the chart: the first fit is applied at once.
  const [moved, setMoved] = useState(false);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  // Managers on the second level: the ones whose team sits behind a toggle.
  const toggles = useMemo(() => chart.roots.flatMap((r) => r.kids.flatMap((a) => a.kids.filter((b) => b.kids.length > 0).map((b) => b.person.id))), [chart]);

  // Open fitted when the chart is wider than the screen, so the top of the structure is in view.
  useLayoutEffect(() => {
    const vp = viewport.current?.getBoundingClientRect();
    const el = layer.current;
    if (!vp || !el || el.scrollWidth <= vp.width) return;
    // Never below 50% at first: smaller is unreadable; the reader can still zoom out or pan.
    const v = fitView({ width: vp.width - 32, height: vp.height - 120 }, { width: el.scrollWidth, height: el.scrollHeight });
    setView({ ...v, z: Math.max(0.5, v.z) });
  }, [chart]);

  if (chart.people === 0)
    return <EmptyState title="No reporting structure yet">Add employees and their reporting managers to see the chart.</EmptyState>;

  const pan = (dx: number, dy: number) => (setMoved(true), setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy })));
  const zoom = (dz: number) => (setMoved(true), setView((v) => ({ ...v, z: clampZoom(v.z + dz) })));
  const fit = () => {
    setMoved(true);
    const vp = viewport.current?.getBoundingClientRect();
    const el = layer.current;
    if (!vp || !el) return setView(HOME);
    setView(fitView({ width: vp.width, height: vp.height - 120 }, { width: el.scrollWidth, height: el.scrollHeight }));
  };

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => pan(PAN, 0),
      ArrowRight: () => pan(-PAN, 0),
      ArrowUp: () => pan(0, PAN),
      ArrowDown: () => pan(0, -PAN),
      "+": () => zoom(ZOOM_STEP),
      "=": () => zoom(ZOOM_STEP),
      "-": () => zoom(-ZOOM_STEP),
      "0": () => setView((v) => ({ ...v, z: 1 })),
      f: fit,
      F: fit,
    };
    const run = act[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  }

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("a,button")) return;
    drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (d) setView((v) => ({ ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
  }
  function onUp() {
    drag.current = null;
    setDragging(false);
  }

  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));
  const pct = `${Math.round(view.z * 100)}%`;

  return (
    <section aria-label="Organisation chart" className="relative overflow-hidden rounded-xl border border-ac-border bg-ac-bg">
      <div
        ref={viewport}
        // The design's pannable viewport (L1022): focusable, with its own keys.
        role="application"
        aria-roledescription="Pannable chart"
        aria-label="Organisation chart. Drag to move, arrow keys to pan, plus and minus to zoom, 0 to reset, F to fit."
        tabIndex={0}
        onKeyDown={onKey}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          zoom(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
        }}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest("a,button")) zoom(ZOOM_STEP);
        }}
        className={cn(
          "relative h-[620px] touch-none overflow-hidden bg-[radial-gradient(var(--color-ac-art-dot)_1.2px,transparent_1.2px)] bg-[length:22px_22px] outline-none select-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-ac-ring)] max-[720px]:h-[520px]",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        <div
          ref={layer}
          data-testid="org-chart-layer"
          className={cn(
            // Separate structures sit side by side, or one above another on a narrow screen.
            "absolute top-[76px] left-1/2 flex w-max gap-12 origin-top max-[720px]:flex-col max-[720px]:items-center",
            moved && !dragging && "transition-transform duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none",
          )}
          style={{ transform: `translate(-50%, 0) translate(${view.x}px, ${view.y}px) scale(${view.z})` }}
        >
          {chart.roots.map((root) => (
            <Tree key={root.person.id} root={root} open={open} toggle={toggle} canOpenProfiles={canOpenProfiles} />
          ))}
        </div>

        <div className="pointer-events-none absolute top-3.5 left-4 z-[3] flex items-center gap-2.5 rounded-xl border border-ac-glass-border bg-ac-glass py-[7px] pr-3.5 pl-[7px] backdrop-blur-md">
          <span className="grid size-[30px] place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
            <Users aria-hidden="true" className="size-3.5" />
          </span>
          <span className="grid">
            <strong className="text-[13px] font-semibold text-ac-fg">Reporting structure</strong>
            <em className="text-[11.5px] text-ac-muted not-italic">Open a manager to see their team</em>
          </span>
        </div>
        <p
          aria-hidden="true"
          className="pointer-events-none absolute top-3.5 right-4 z-[3] inline-flex h-7 items-center gap-1.5 rounded-[14px] border border-ac-glass-border bg-ac-glass px-3 text-[11.5px] text-ac-fg-2 backdrop-blur-md max-[720px]:hidden"
        >
          <Hand className="size-3.5" />
          Drag to move · Ctrl + scroll to zoom · double-click to zoom in
        </p>

        <div
          role="toolbar"
          aria-label="Chart controls"
          className="absolute bottom-4 left-1/2 z-[3] flex max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-ac-glass-border bg-ac-glass p-1 backdrop-blur-md"
        >
          <Group label="Move chart">
            <Ctl label="Move left" onClick={() => pan(PAN, 0)} icon={<ChevronLeft className="size-4" />} />
            <Ctl label="Move up" onClick={() => pan(0, PAN)} icon={<ChevronUp className="size-4" />} />
            <Ctl label="Move down" onClick={() => pan(0, -PAN)} icon={<ChevronDown className="size-4" />} />
            <Ctl label="Move right" onClick={() => pan(-PAN, 0)} icon={<ChevronRight className="size-4" />} />
            <Ctl label="Re-centre" onClick={() => setView((v) => ({ ...v, x: 0, y: 0 }))} icon={<Crosshair className="size-4" />} />
          </Group>
          <span aria-hidden="true" className="mx-[3px] h-5 w-px bg-ac-border" />
          <Group label="Zoom">
            <Ctl label="Zoom out" disabled={view.z <= MIN_ZOOM} onClick={() => zoom(-ZOOM_STEP)} icon={<Minus className="size-4" />} />
            <button
              type="button"
              aria-label={`Zoom ${pct}. Reset to 100%`}
              onClick={() => setView((v) => ({ ...v, z: 1 }))}
              className="h-[30px] min-w-[52px] rounded-lg px-1.5 text-[12px] font-semibold text-ac-fg tabular-nums outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
            >
              {pct}
            </button>
            <Ctl label="Zoom in" disabled={view.z >= MAX_ZOOM} onClick={() => zoom(ZOOM_STEP)} icon={<Plus className="size-4" />} />
            <Ctl label="Fit to screen" onClick={fit} icon={<Maximize className="size-4" />} />
          </Group>
          {toggles.length > 0 && (
            <>
              <span aria-hidden="true" className="mx-[3px] h-5 w-px bg-ac-border" />
              <Group label="Teams">
                <Ctl label="Expand all teams" text="Expand" onClick={() => setOpen(new Set(toggles))} icon={<ChevronsUpDown className="size-4" />} />
                <Ctl label="Collapse all teams" text="Collapse" onClick={() => setOpen(new Set())} icon={<ChevronsDownUp className="size-4" />} />
              </Group>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-px">
      {children}
    </div>
  );
}

function Ctl({ label, text, icon, onClick, disabled }: { label: string; text?: string; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <IconTip tip={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="inline-flex h-[30px] min-w-[30px] items-center justify-center gap-[5px] rounded-lg px-1.5 text-[12px] font-medium text-ac-fg-2 outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:cursor-not-allowed disabled:opacity-35"
      >
        <span aria-hidden="true" className="grid">
          {icon}
        </span>
        {text && <span aria-hidden="true">{text}</span>}
      </button>
    </IconTip>
  );
}

function Face({ name, size }: { name: string; size: string }) {
  return (
    <span aria-hidden="true" className={cn("grid flex-none place-items-center rounded-full bg-ac-primary font-semibold text-ac-primary-fg", size)}>
      {initials(name)}
    </span>
  );
}

/** A person's name, a link to their profile when the reader may open it. */
function Name({ p, canOpenProfiles, className, children }: { p: ChartPerson; canOpenProfiles: boolean; className?: string; children: ReactNode }) {
  return canOpenProfiles ? (
    <a href={`/hr/employees/${p.id}`} className={cn("text-ac-fg no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50", className)}>
      {children}
    </a>
  ) : (
    <span className={className}>{children}</span>
  );
}

const card = "transition-[transform,box-shadow] duration-200 ease-(--ease-out) ac-lift hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:translate-y-0";
// Connectors (L169-174): a stem above the row, a stem above each child and a rail between them.
const kidsRow = "relative flex justify-center gap-4 pt-7 before:absolute before:top-0 before:left-1/2 before:h-3.5 before:w-px before:bg-ac-border-strong";
const kid =
  "relative flex flex-col items-center pt-3.5 before:absolute before:top-0 before:left-1/2 before:h-3.5 before:w-px before:bg-ac-border-strong after:absolute after:top-0 after:right-[-8px] after:left-[-8px] after:h-px after:bg-ac-border-strong first:after:left-1/2 last:after:right-1/2 only:after:hidden";

function Tree({ root, open, toggle, canOpenProfiles }: { root: ChartNode; open: Set<string>; toggle: (id: string) => void; canOpenProfiles: boolean }) {
  const r = root.person;
  return (
    <div className="flex flex-col items-center">
      <Name
        p={r}
        canOpenProfiles={canOpenProfiles}
        className={cn(
          "flex w-60 items-center gap-3 rounded-xl border border-ac-nav-border bg-[linear-gradient(160deg,var(--color-ac-card),var(--color-ac-primary-soft))] p-3.5 shadow-sm",
          card,
        )}
      >
        <Face name={r.name} size="size-[42px] text-[14px] shadow-[0_0_0_3px_var(--color-ac-card)]" />
        <span className="min-w-0">
          <span className="block text-[14px] font-semibold text-ac-fg">{r.name}</span>
          <span className="block text-[12px] text-ac-muted">{[r.title, r.team].filter(Boolean).join(" · ")}</span>
        </span>
      </Name>
      {root.kids.length > 0 && (
        <div className={kidsRow}>
          {root.kids.map((a) => (
            <div key={a.person.id} className={kid}>
              <Name p={a.person} canOpenProfiles={canOpenProfiles} className={cn("flex w-[200px] items-center gap-2.5 rounded-xl border border-ac-border bg-ac-card p-3 shadow-sm", card)}>
                <Face name={a.person.name} size="size-[34px] text-[12px]" />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-ac-fg">{a.person.name}</span>
                  <span className="block text-[11px] text-ac-muted">{a.person.title}</span>
                  {a.person.team && (
                    <span className="mt-[3px] inline-block h-[18px] rounded-[4px] bg-ac-surface-2 px-1.5 text-[10px] leading-[18px] font-semibold text-ac-fg-2">{a.person.team}</span>
                  )}
                </span>
              </Name>
              {a.kids.length > 0 && (
                <div className="relative flex flex-col items-center gap-2.5 pt-3.5 before:absolute before:top-0 before:left-1/2 before:h-3.5 before:w-px before:bg-ac-border-strong">
                  {a.kids.map((b) => (
                    <Second key={b.person.id} node={b} open={open.has(b.person.id)} toggle={() => toggle(b.person.id)} canOpenProfiles={canOpenProfiles} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Second({ node, open, toggle, canOpenProfiles }: { node: ChartNode; open: boolean; toggle: () => void; canOpenProfiles: boolean }) {
  const b = node.person;
  return (
    <div className={cn("w-[196px] overflow-hidden rounded-[10px] border border-ac-border bg-ac-card", card)}>
      <div className="flex items-center gap-2 px-2.5 py-[9px]">
        <Face name={b.name} size="size-7 text-[10px]" />
        <Name p={b} canOpenProfiles={canOpenProfiles} className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold text-ac-fg">{b.name}</span>
          <span className="block truncate text-[11px] text-ac-muted">{b.title}</span>
        </Name>
        {node.kids.length > 0 && (
          <IconTip tip={`Show the team of ${b.name}`}>
            <button
              type="button"
              aria-expanded={open}
              aria-label={`Show the team of ${b.name}`}
              onClick={toggle}
              className="grid size-6 place-items-center rounded-md border border-ac-border bg-ac-surface-2 text-ac-fg-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
            >
              <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} />
            </button>
          </IconTip>
        )}
      </div>
      {open && (
        <ul className="m-0 list-none border-t border-ac-border bg-ac-surface-2 px-1.5 pt-1 pb-1.5">
          {node.kids.map((m) => (
            <li key={m.person.id}>
              <Name p={m.person} canOpenProfiles={canOpenProfiles} className="flex items-center gap-2 rounded-md px-1.5 py-[5px] hover:bg-ac-hover">
                <Face name={m.person.name} size="size-[22px] text-[9px]" />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold text-ac-fg">{m.person.name}</span>
                  <span className="block truncate text-[10px] text-ac-muted">
                    {m.person.title}
                    {m.total > 0 ? ` · ${m.total} ${m.total === 1 ? "report" : "reports"}` : ""}
                  </span>
                </span>
              </Name>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
