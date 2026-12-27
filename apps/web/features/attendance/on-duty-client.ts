// Browser calls and words for on duty (UX-A-034; owner decision D-82, 2026-12-27; IMP-400): whole
// days or part of one day away from the office for work, with the place and the reason; the leave
// approver decides it. An approved day counts as present. Every answer goes through the shared
// result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";
import { shortDay } from "./attendance-client";

export type OnDuty = Schemas["OnDutyRequest"];
export type OnDutyCreate = Schemas["OnDutyCreate"];

export const myOnDuty = (api: ApiClient) => call<Schemas["OnDutyList"]>(() => api.GET("/me/on-duty"));
export const requestOnDuty = (api: ApiClient, body: OnDutyCreate) =>
  call<OnDuty>(() => api.POST("/me/on-duty", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const cancelOnDuty = (api: ApiClient, id: string) =>
  call<OnDuty>(() => api.POST("/me/on-duty/{onDutyId}/cancel", { params: { path: { onDutyId: id } } }));
export const getOnDuty = (api: ApiClient, id: string) => call<OnDuty>(() => api.GET("/on-duty/{onDutyId}", { params: { path: { onDutyId: id } } }));

/** "29 Dec 2026", "29 Dec 2026 – 31 Dec 2026", or "29 Dec 2026, 14:00–17:30" for a part day. */
export function onDutyWhen(o: Pick<OnDuty, "startDate" | "endDate" | "fromTime" | "toTime">): string {
  if (o.fromTime && o.toTime) return `${shortDay(o.startDate)}, ${o.fromTime}–${o.toTime}`;
  return o.startDate === o.endDate ? shortDay(o.startDate) : `${shortDay(o.startDate)} – ${shortDay(o.endDate)}`;
}

/** How long: "3 working days", "1 working day" or the part day's hours. */
export function onDutyLength(o: Pick<OnDuty, "days" | "fromTime" | "toTime">): string {
  if (o.days != null) return `${o.days} working ${o.days === 1 ? "day" : "days"}`;
  return "Part of the day";
}

/** The API's refusals in words, by field where it names one. */
export function onDutyProblem(r: Result<unknown>): { field?: "startDate" | "endDate" | "toTime" | "place" | "reason"; message: string } | null {
  if (r.kind === "conflict" && r.code === "overlapping_request")
    return { field: "startDate", message: "You already have on duty, work from home or leave asked for or approved on these dates." };
  if (r.kind === "conflict" && r.code === "no_approver") return { message: "Nobody can approve your request yet. Ask HR to set your reporting manager." };
  if (r.kind === "conflict" && r.code === "no_employee_record") return { message: "Your account is not linked to an employee record. Ask HR to link it." };
  if (r.kind === "invalid") {
    if (r.fields.startDate === "no_working_days") return { field: "startDate", message: "These dates have no working days." };
    const f = Object.keys(r.fields)[0];
    if (f === "endDate") return { field: "endDate", message: "Keep the dates in one month, the end on or after the start; a part day is one day." };
    if (f === "toTime" || f === "fromTime") return { field: "toTime", message: "Give both times, the end after the start." };
    if (f === "place") return { field: "place", message: "Say where, in 2 to 120 characters." };
    if (f === "reason") return { field: "reason", message: "Give a reason of 3 to 500 characters." };
  }
  return null;
}
