// The reporting structure behind Organisation › Org chart (ORG-007; Organisation.dc.html
// L1020-1075), built from the directory's reporting managers: no new API. Pure, so it is
// tested without a browser.
import type { Schemas } from "@acube/api-client";

export type ChartPerson = {
  id: string;
  name: string;
  title: string;
  team: string;
  managerId: string | null;
  status: Schemas["EmployeeStatus"];
};
export type ChartNode = { person: ChartPerson; kids: ChartNode[]; /** everyone below, at any depth */ total: number };
export type Chart = { roots: ChartNode[]; people: number };

/** Joiners before their first day and leavers are not in the reporting structure. */
const SHOWN = new Set<ChartPerson["status"]>(["probation", "active", "on_notice"]);

export function buildChart(all: readonly ChartPerson[]): Chart {
  // Once each, even if a page repeats someone.
  const people = [...new Map(all.filter((p) => SHOWN.has(p.status)).map((p) => [p.id, p])).values()];
  const byId = new Map(people.map((p) => [p.id, p]));
  const reports = new Map<string, ChartPerson[]>();
  for (const p of people) {
    if (p.managerId && p.managerId !== p.id && byId.has(p.managerId)) {
      const list = reports.get(p.managerId) ?? [];
      list.push(p);
      reports.set(p.managerId, list);
    }
  }
  // Breadth first, without recursion, so a chain thousands deep cannot overflow the stack
  // (Codex, IMP-139); `placed` stops a reporting loop.
  const placed = new Set<string>();
  const visited: ChartNode[] = [];
  const plant = (person: ChartPerson): ChartNode => {
    const top: ChartNode = { person, kids: [], total: 0 };
    placed.add(person.id);
    const queue = [top];
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i]!;
      visited.push(node);
      for (const k of reports.get(node.person.id) ?? []) {
        if (placed.has(k.id)) continue;
        placed.add(k.id);
        const child: ChartNode = { person: k, kids: [], total: 0 };
        node.kids.push(child);
        queue.push(child);
      }
    }
    return top;
  };
  const roots = people.filter((p) => !p.managerId || p.managerId === p.id || !byId.has(p.managerId)).map(plant);
  // A reporting loop has no root: start from its first unplaced member.
  for (const p of people) if (!placed.has(p.id)) roots.push(plant(p));
  // Totals and order, deepest first.
  for (let i = visited.length - 1; i >= 0; i--) {
    const n = visited[i]!;
    n.total = n.kids.reduce((s, k) => s + 1 + k.total, 0);
    n.kids.sort(order);
  }
  roots.sort(order);
  return { roots, people: people.length };
}

/** Bigger teams first, then by name. */
function order(a: ChartNode, b: ChartNode) {
  return b.total - a.total || a.person.name.localeCompare(b.person.name);
}

/** Down to 20%, so Fit can show a wide chart whole (Codex, IMP-139). */
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 1.5;
export const ZOOM_STEP = 0.1;

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 10) / 10));
}

export type View = { x: number; y: number; z: number };
type Size = { width: number; height: number };

/** The view that shows the whole chart (measured at 100%), never enlarged, centred. */
export function fitView(viewport: Size, content: Size): View {
  const raw = Math.min(1, viewport.width / Math.max(1, content.width), viewport.height / Math.max(1, content.height));
  return { x: 0, y: 0, z: Math.max(MIN_ZOOM, Math.floor(raw * 10) / 10) };
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]!.charAt(0);
  return (words.length > 1 ? first + words[words.length - 1]!.charAt(0) : first).toUpperCase();
}
