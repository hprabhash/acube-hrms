// Z-36 (owner decision D-26 (5) to (8)): project income in the browser. Amounts stay in their own
// currency and are never converted; sums are exact, in hundredths.
import type { Schemas } from "@acube/api-client";

export type IncomeRow = Schemas["ProjectIncomeRow"];
export type IncomeBy = "row" | "client" | "project" | "month";

const cents = (s: string) => Math.round(Number(s) * 100);
const amount = (c: number) => (c / 100).toFixed(2);
const hours = (h: number) => Math.round(h * 100) / 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "May 2026" for 2026-05. */
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** The financial year (April to March) holding a day, as the reports take it. */
export function financialYear(day: string, start?: number): { from: string; to: string; label: string } {
  const y = Number(day.slice(0, 4));
  const first = start ?? (Number(day.slice(5, 7)) >= 4 ? y : y - 1);
  return { from: `${first}-04-01`, to: `${first + 1}-03-31`, label: `${first}–${String(first + 1).slice(2)}` };
}

export type IncomeTotal = { currency: string; approvedHours: number; approved: string; pendingHours: number; pending: string };

type Sum = { approvedHours: number; approved: number; pendingHours: number; pending: number };
const add = (s: Sum, r: IncomeRow) => {
  s.approvedHours += r.approvedHours;
  s.approved += cents(r.approvedAmount);
  s.pendingHours += r.pendingHours;
  s.pending += cents(r.pendingAmount);
};
const done = (s: Sum) => ({ approvedHours: hours(s.approvedHours), approved: amount(s.approved), pendingHours: hours(s.pendingHours), pending: amount(s.pending) });

/** Totals for each currency, in the order the currencies first appear sorted by code. */
export function incomeTotals(rows: readonly IncomeRow[]): IncomeTotal[] {
  const by = new Map<string, Sum>();
  for (const r of rows) {
    const s = by.get(r.currency) ?? { approvedHours: 0, approved: 0, pendingHours: 0, pending: 0 };
    add(s, r);
    by.set(r.currency, s);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, s]) => ({ currency, ...done(s) }));
}

export type IncomeGroup = IncomeTotal & { key: string; label: string; detail: string };

/** The rows summed by client, project or month, each currency apart; "row" keeps month and project. */
export function groupIncome(rows: readonly IncomeRow[], by: IncomeBy): IncomeGroup[] {
  const groups = new Map<string, { label: string; detail: string; currency: string; order: string; s: Sum }>();
  for (const r of rows) {
    const [id, label, detail, order] =
      by === "client"
        ? [r.client.id, r.client.name, "", r.client.name]
        : by === "project"
          ? [r.project.id, r.project.name, r.client.name, r.project.name]
          : by === "month"
            ? [r.month, monthLabel(r.month), "", r.month]
            : [`${r.month}|${r.project.id}`, monthLabel(r.month), `${r.project.name} · ${r.client.name}`, `${r.month}|${r.client.name}|${r.project.name}`];
    const key = `${id}|${r.currency}`;
    const g = groups.get(key) ?? { label, detail, currency: r.currency, order: `${order}|${r.currency}`, s: { approvedHours: 0, approved: 0, pendingHours: 0, pending: 0 } };
    add(g.s, r);
    groups.set(key, g);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => a.order.localeCompare(b.order))
    .map(([key, g]) => ({ key, label: g.label, detail: g.detail, currency: g.currency, ...done(g.s) }));
}
