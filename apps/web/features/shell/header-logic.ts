// The top bar's pure rules (design export 2026-12-12, Main.dc.html header; IMP-075):
// breadcrumbs from the menu, the one quick action a user's codes allow, and the search
// palette's matching. Everything here comes from the permission-filtered menu, so the
// palette never offers a page the sidebar hides. The API still checks every call.
import type { IconName, MenuSection } from "./navigation";

/** The design draws an icon before Home, a section and a menu page (Main.dc.html crumbsOf). */
export type CrumbIcon = { home: true } | { section: string } | { item: IconName };

export interface Crumb {
  label: string;
  /** Present when the crumb leads somewhere other than the current page. */
  href?: string;
  icon?: CrumbIcon;
}

/** The menu item that owns a path: the longest href that is the path or its parent. */
function owner(menu: MenuSection[], pathname: string) {
  let best: { section: MenuSection; item: MenuSection["items"][number] } | null = null;
  for (const section of menu)
    for (const item of section.items) {
      const hit =
        item.href === "/"
          ? pathname === "/"
          : pathname === item.href || pathname.startsWith(item.href + "/");
      if (hit && (!best || item.href.length > best.item.href.length)) best = { section, item };
    }
  return best;
}

/**
 * Breadcrumbs as the design draws them: the section, then the page (Main.dc.html
 * `crumbs: ["People", "Employees"]`). The dashboard and pages outside the menu sit
 * under Home. A sub-page adds its own title after a link to its section's page.
 */
export function crumbsFor(menu: MenuSection[], pathname: string, title: string): Crumb[] {
  const home: Crumb = { label: "Home", href: "/", icon: { home: true } };
  const hit = owner(menu, pathname);
  if (!hit) return [home, { label: title }];
  const item = { item: hit.item.icon };
  if (hit.item.href === "/") return [home, { label: title, icon: item }];
  const section: Crumb = { label: hit.section.label, icon: { section: hit.section.id } };
  if (pathname === hit.item.href) return [section, { label: title, icon: item }];
  return [section, { label: hit.item.label, href: hit.item.href, icon: item }, { label: title }];
}

export type QuickActionId = "add-employee" | "review-approvals" | "apply-leave";

export interface QuickAction {
  id: QuickActionId;
  label: string;
  href: string;
}

/**
 * The event the top bar sends when its quick action targets the page already open: a
 * link to the same page would not remount the screen, so the screen listens instead.
 */
export const QUICK_ACTION_EVENT = "acube:quick-action";

/** Opens the screen's dialog when the top bar asks for `id` (IMP-075). */
export function onQuickAction(id: QuickActionId, open: () => void): () => void {
  const listener = (e: Event) => {
    if ((e as CustomEvent<QuickActionId>).detail === id) open();
  };
  window.addEventListener(QUICK_ACTION_EVENT, listener);
  return () => window.removeEventListener(QUICK_ACTION_EVENT, listener);
}

/** Removes a quick action's one-shot parameter from the address, keeping the rest. */
export function dropParam(name: string) {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(name)) return;
  url.searchParams.delete(name);
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/**
 * The design's one quick action per role (Main.dc.html QUICK), chosen from the codes
 * instead of a role name: HR adds an employee, a manager reviews approvals, anyone with
 * an employee record applies for leave. Each opens a real dialog or page.
 */
export function quickActionFor(codes: ReadonlySet<string>, hasEmployee: boolean): QuickAction | null {
  if (codes.has("employees.records.manage") && codes.has("employees.directory.view"))
    return { id: "add-employee", label: "Add employee", href: "/hr/employees?new=1" };
  if (codes.has("approvals.decide")) return { id: "review-approvals", label: "Review approvals", href: "/team/approvals" };
  if (hasEmployee) return { id: "apply-leave", label: "Apply leave", href: "/leave?apply=1" };
  return null;
}

export type PaletteGroup = "Pages" | "People" | "Actions";

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  /** The section a page sits in, or what an action does. */
  hint: string;
  href?: string;
  icon?: IconName;
  /** The keys of the shortcut that does the same, for display only. */
  keys?: string[];
}

const ACTIONS: PaletteItem[] = [
  { id: "toggle-theme", group: "Actions", label: "Switch light or dark theme", hint: "Appearance", keys: ["Ctrl", "Shift", "L"] },
  { id: "toggle-sidebar", group: "Actions", label: "Collapse or expand the sidebar", hint: "Navigation", keys: ["Ctrl", "B"] },
];

/** The palette's rows for a query: the menu's pages, then the actions, in that order. */
export function paletteItems(menu: MenuSection[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  const pages: PaletteItem[] = menu.flatMap((s) =>
    s.items.map((i) => ({ id: i.id, group: "Pages" as const, label: i.label, hint: s.label, href: i.href, icon: i.icon })),
  );
  const all = [...pages, ...ACTIONS];
  if (!q) return all;
  return all.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(q));
}
