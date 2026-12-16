// Master data (IMP-145, ORG-006): pure helpers for the screen. The lists come in the API's order;
// the help desk routing is a read-only entry of its own under Help desk.

export type ListInfo = {
  key: string;
  group: string;
  name: string;
  description: string;
  editable: boolean;
  values: number;
  hidden: number;
  fixedNote: string | null;
};

/** The routing entry's key in the side list. */
export const ROUTING = "routing";

export type SideItem = { key: string; name: string; summary: string };
export type SideGroup = { group: string; items: SideItem[] };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** The side list's words under a list's name. */
export function listSummary(l: ListInfo): string {
  if (!l.editable) return `${plural(l.values, "value", "values")} · set by the system`;
  if (l.values === 0) return "No values yet";
  return plural(l.values, "value", "values") + (l.hidden ? ` · ${l.hidden} hidden` : "");
}

/** The lists by group, in the API's order, filtered by name; the routing entry joins Help desk. */
export function groupLists(lists: readonly ListInfo[], query: string, routingCount = 4): SideGroup[] {
  const q = query.trim().toLowerCase();
  const out: SideGroup[] = [];
  const add = (group: string, item: SideItem) => {
    if (q && !item.name.toLowerCase().includes(q)) return;
    let g = out.find((x) => x.group === group);
    if (!g) {
      g = { group, items: [] };
      out.push(g);
    }
    g.items.push(item);
  };
  for (const l of lists) add(l.group, { key: l.key, name: l.name, summary: listSummary(l) });
  add("Help desk", { key: ROUTING, name: "Help desk routing", summary: plural(routingCount, "category", "categories") });
  return out;
}

/** A value's check before the API: present, at most 80 characters, not already in the list
 * (ignoring case and outer spaces, hidden values included). A rename may keep its own label. */
export function validateLabel(label: string, existing: readonly string[], own?: string): string | null {
  const t = label.trim();
  if (!t) return "Enter a value.";
  if (t.length > 80) return "Use at most 80 characters.";
  const taken = existing.find((x) => x.toLowerCase() === t.toLowerCase() && x !== own);
  return taken ? `${taken} is already in the list.` : null;
}

/** "Used by": a count only where a record references the list; otherwise never a guess. */
export function usedByText(n: number | null): string {
  if (n === null) return "Not used yet";
  if (n === 0) return "Not used";
  return plural(n, "record", "records");
}
