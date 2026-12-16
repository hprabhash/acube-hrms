// Shifts & rules (IMP-147, ATT-004; BR-ATT-001 provisional defaults): how a shift is shown,
// and the body a shift form sends.
import type { Schemas } from "@acube/api-client";
import { hours } from "./attendance-client";

export type Shift = Schemas["Shift"];
export type SafeguardItem = Schemas["SafeguardItem"];
type ShiftShape = Pick<Shift, "kind" | "startTime" | "endTime" | "breakMinutes" | "weekdays" | "coreStart" | "coreEnd" | "netMinutes">;

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Mon–Fri", "Mon–Sat", "Every day", or the days listed. */
export function weekdaysLabel(w: readonly number[]): string {
  const s = [...w].sort((a, b) => a - b).join(",");
  if (s === "1,2,3,4,5") return "Mon–Fri";
  if (s === "1,2,3,4,5,6") return "Mon–Sat";
  if (s === "1,2,3,4,5,6,7") return "Every day";
  return [...w].sort((a, b) => a - b).map((d) => DAY[d - 1]).join(", ");
}

/** The week offered in the shift form. */
export const WEEK_OPTIONS = [
  { value: "1,2,3,4,5", label: "Monday to Friday" },
  { value: "1,2,3,4,5,6", label: "Monday to Saturday" },
  { value: "1,2,3,4,5,6,7", label: "Every day" },
];

/** "Mon–Fri · 60 min break"; a flexi shift's core hours. */
export function shiftSub(s: ShiftShape): string {
  const week = weekdaysLabel(s.weekdays);
  if (s.kind === "flexi") return `${week} · core hours ${s.coreStart}–${s.coreEnd}`;
  return s.breakMinutes > 0 ? `${week} · ${s.breakMinutes} min break` : `${week} · no break`;
}

/** "09:00–18:00", "(next day)" when it ends after midnight; a flexi shift's hours a day. */
export function shiftTime(s: ShiftShape): string {
  if (s.kind === "flexi") return `${hours(s.netMinutes).replace(/ 00m$/, "")} a day`;
  return `${s.startTime}–${s.endTime}${s.endTime <= s.startTime ? " (next day)" : ""}`;
}

/** The shift form's values as a create or a change. */
export function shiftBody(v: Record<string, string>, editing: boolean): Schemas["ShiftCreate"] | Schemas["ShiftPatch"] {
  const weekdays = (v.weekdays || "1,2,3,4,5").split(",").map(Number);
  const flexi = v.kind === "flexi";
  const base = {
    name: (v.name ?? "").trim(),
    ...(editing ? {} : { kind: (flexi ? "flexi" : "fixed") as Schemas["ShiftKind"] }),
    startTime: v.startTime ?? "",
    endTime: v.endTime ?? "",
    breakMinutes: Number(v.breakMinutes || 0),
    weekdays,
    ...(flexi ? { coreStart: v.coreStart, coreEnd: v.coreEnd, netMinutes: Math.round(Number(v.netHours || 0) * 60) } : {}),
    ...(editing && v.status ? { active: v.status === "active" } : {}),
  };
  return base as Schemas["ShiftCreate"];
}

const SAFEGUARDS: Record<SafeguardItem, string> = {
  transport: "Transport to and from home",
  gps: "GPS tracking of the transport",
  verified_drivers: "Drivers with verified backgrounds",
  guards: "Security guards on the premises",
  cctv: "CCTV at the workplace",
  lighting: "Lighting on the premises and the way out",
  emergency_numbers: "Emergency numbers displayed",
  icc: "Internal committee against sexual harassment",
};
export const SAFEGUARD_ITEMS = Object.keys(SAFEGUARDS) as SafeguardItem[];

export function safeguardLabel(k: SafeguardItem): string {
  return SAFEGUARDS[k];
}
