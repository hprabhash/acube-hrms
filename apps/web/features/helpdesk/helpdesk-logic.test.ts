// The help desk's words and checks (HELP-001; IMP-118; Tickets.dc.html, DESIGN_SPEC_TICKETS.md).
// Every figure comes from the API (IMP-117): the SLA state and percent, the KPIs and what the caller
// may do. This module only words them, in the company's time zone.
import { describe, expect, it } from "vitest";
import type { Ticket, TicketActivity, TicketPerson } from "./helpdesk-client";
import {
  activityWords,
  ageWords,
  applyFilters,
  firstReplyAverage,
  formErrors,
  inSegment,
  matches,
  messageError,
  minutesWords,
  progressSteps,
  queueTitle,
  raisedFlash,
  resolutionWords,
  serverErrors,
  slaCell,
  statusWords,
  targetWords,
  ticketRefusal,
  TOPICS,
  updatedWords,
  whenWords,
} from "./helpdesk-logic";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-15T09:00:00Z"); // 14:30 in Chennai

const tara: TicketPerson = { userId: "u1", name: "Tara T", employeeCode: "ATS-000201" };
const irfan: TicketPerson = { userId: "u2", name: "Irfan IT", employeeCode: null };

function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: "t1",
    number: "HD-2026-0001",
    category: "it",
    priority: "high",
    subject: "VPN disconnects every 20 minutes",
    details: "Since Monday the VPN drops.",
    status: "open",
    requester: tara,
    branch: { id: "b1", name: "Chennai HQ" },
    assignee: null,
    createdAt: "2026-12-15T04:00:00Z",
    updatedAt: "2026-12-15T05:12:00Z",
    firstResponseAt: null,
    resolvedAt: null,
    closedAt: null,
    reopenUntil: null,
    reopenedCount: 0,
    sla: { targetHours: 8, dueAt: "2026-12-15T12:00:00Z", percent: 62, state: "on_track" },
    version: '"1"',
    ...over,
  };
}

describe("statuses, priorities and categories (STT, PRT, CI: L2288, L2309)", () => {
  it("words each status for the requester and for a handler", () => {
    expect(statusWords("open", "requester")).toEqual(["Open", "warning"]);
    expect(statusWords("in_progress", "requester")).toEqual(["In progress", "info"]);
    expect(statusWords("waiting", "requester")).toEqual(["Waiting on you", "warning"]);
    // Agents see "Waiting on requester" (L2321, L2328).
    expect(statusWords("waiting", "handler")).toEqual(["Waiting on requester", "warning"]);
    expect(statusWords("resolved", "handler")).toEqual(["Resolved", "success"]);
    expect(statusWords("closed", "requester")).toEqual(["Closed", "neutral"]);
  });

  it("puts open, in-progress and waiting tickets under Open, the rest under Resolved (L2313)", () => {
    expect((["open", "in_progress", "waiting"] as const).every((s) => inSegment(s, "open"))).toBe(true);
    expect((["resolved", "closed"] as const).every((s) => inSegment(s, "done") && !inSegment(s, "open"))).toBe(true);
    expect((["open", "closed"] as const).every((s) => inSegment(s, "all"))).toBe(true);
  });

  it("searches the number, subject, requester and category (L2322)", () => {
    const t = ticket();
    for (const q of ["hd-2026-0001", "vpn", "TARA", "it", "  "]) expect(matches(t, q), q).toBe(true);
    expect(matches(t, "payslip")).toBe(false);
    expect(matches(ticket({ category: "facilities" }), "facil")).toBe(true);
  });

  it("filters by category, priority and status, with is and is not, several values a field (UX-E-202)", () => {
    const list = [ticket({ id: "a" }), ticket({ id: "b", category: "hr", priority: "low", status: "waiting" }), ticket({ id: "c", category: "facilities" })];
    expect(applyFilters(list, []).map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(applyFilters(list, [{ field: "category", values: ["hr"], not: false }]).map((t) => t.id)).toEqual(["b"]);
    expect(applyFilters(list, [{ field: "category", values: ["hr"], not: true }]).map((t) => t.id)).toEqual(["a", "c"]);
    expect(applyFilters(list, [{ field: "category", values: ["hr", "facilities"], not: false }]).map((t) => t.id)).toEqual(["b", "c"]);
    expect(applyFilters(list, [{ field: "priority", values: ["high"], not: false }, { field: "status", values: ["open"], not: false }]).map((t) => t.id)).toEqual(["a", "c"]);
  });
});

describe("times, in the company's time zone", () => {
  it("says when a ticket was updated, as the design does (Today 10:42, Yesterday, 28 Nov)", () => {
    expect(updatedWords("2026-12-15T05:12:00Z", TZ, NOW)).toBe("Today 10:42");
    // 23:30 UTC on the 14th is already the 15th in Chennai.
    expect(updatedWords("2026-12-14T23:30:00Z", TZ, NOW)).toBe("Today 05:00");
    expect(updatedWords("2026-12-14T05:00:00Z", TZ, NOW)).toBe("Yesterday");
    expect(updatedWords("2026-11-28T05:00:00Z", TZ, NOW)).toBe("28 Nov");
    expect(updatedWords("2025-11-28T05:00:00Z", TZ, NOW)).toBe("28 Nov 2025");
  });

  it("gives a full time for messages and activity", () => {
    expect(whenWords("2026-12-15T05:12:00Z", TZ)).toBe("15 Dec 2026, 10:42");
  });

  it("gives a ticket's age (L2319: 40m, 3h, 1d)", () => {
    expect(ageWords("2026-12-15T08:20:00Z", NOW)).toBe("40m");
    expect(ageWords("2026-12-15T06:00:00Z", NOW)).toBe("3h");
    expect(ageWords("2026-12-13T09:00:00Z", NOW)).toBe("2d");
    expect(ageWords("2026-12-15T09:00:30Z", NOW)).toBe("0m");
  });

  it("words durations and targets", () => {
    expect(minutesWords(72)).toBe("1h 12m");
    expect(minutesWords(45)).toBe("45m");
    expect(minutesWords(120)).toBe("2h");
    expect(resolutionWords(null)).toBe("None resolved yet");
    expect(resolutionWords(1)).toBe("Avg 1 hour");
    expect(resolutionWords(5.2)).toBe("Avg 5.2 hours");
    expect(resolutionWords(38.4)).toBe("Avg 1.6 days");
    expect(targetWords(1)).toBe("1 hour");
    expect(targetWords(8)).toBe("8 hours");
    expect(targetWords(24)).toBe("1 day");
    expect(targetWords(72)).toBe("3 days");
    expect(targetWords(30)).toBe("30 hours");
  });

  it("averages the first reply over the tickets that have one", () => {
    expect(firstReplyAverage([ticket()])).toBeNull();
    expect(
      firstReplyAverage([
        ticket({ firstResponseAt: "2026-12-15T05:00:00Z" }), // 60 minutes
        ticket({ firstResponseAt: "2026-12-15T06:00:00Z" }), // 120 minutes
        ticket(),
      ]),
    ).toBe(90);
  });
});

describe("the SLA meter (L2319, L1349)", () => {
  it("shows an active ticket's age and what is left, in warning from due soon", () => {
    expect(slaCell(ticket(), NOW)).toEqual({ percent: 62, label: "5h old", sub: "38% left", tone: "default" });
    expect(slaCell(ticket({ sla: { targetHours: 8, dueAt: "2026-12-15T12:00:00Z", percent: 88, state: "due_soon" } }), NOW)).toEqual({ percent: 88, label: "5h old", sub: "Due soon", tone: "warning" });
  });

  it("shows a breached ticket full and in error (a project addition: the design had no overdue state)", () => {
    expect(slaCell(ticket({ sla: { targetHours: 4, dueAt: "2026-12-15T08:00:00Z", percent: 125, state: "breached" } }), NOW)).toEqual({ percent: 100, label: "5h old", sub: "Overdue", tone: "error" });
  });

  it("says Met or Missed once resolved or closed (Missed is a project addition)", () => {
    expect(slaCell(ticket({ status: "resolved", sla: { targetHours: 8, dueAt: "2026-12-15T12:00:00Z", percent: 40, state: "met" } }), NOW)).toEqual({ percent: 100, label: "Met", sub: "Within SLA", tone: "success" });
    expect(slaCell(ticket({ status: "closed", sla: { targetHours: 8, dueAt: "2026-12-15T12:00:00Z", percent: 140, state: "missed" } }), NOW)).toEqual({ percent: 100, label: "Missed", sub: "Past the SLA", tone: "error" });
  });
});

describe("the form's checks (L2176) and the API's refusals", () => {
  const ok = { category: "it" as const, priority: "normal" as const, subject: "VPN drops", details: "Every 20 minutes." };
  it("asks for every field, as the design words it", () => {
    expect(formErrors(ok)).toEqual({});
    expect(formErrors({ category: null, priority: null, subject: " ", details: "" })).toEqual({
      category: "Team is required.",
      subject: "Subject is required.",
      details: "Details is required.",
      priority: "Priority is required.",
    });
  });

  it("checks the lengths the API checks (subject 3 to 150, details up to 5000)", () => {
    expect(formErrors({ ...ok, subject: "ab" }).subject).toBe("Enter a subject of 3 to 150 characters.");
    expect(formErrors({ ...ok, subject: "x".repeat(151) }).subject).toBe("Enter a subject of 3 to 150 characters.");
    expect(formErrors({ ...ok, details: "x".repeat(5001) }).details).toBe("Keep the details to 5000 characters.");
  });

  it("places the API's 422 answers on their fields", () => {
    expect(serverErrors({ subject: "length", details: "length", category: "unknown", priority: "unknown" })).toEqual({
      subject: "Enter a subject of 3 to 150 characters.",
      details: "Keep the details to 5000 characters.",
      category: "Team is required.",
      priority: "Priority is required.",
    });
    expect(serverErrors({ other: "x" })).toEqual({});
  });

  it("checks a message: required for a reply or a question, optional for a resolution note", () => {
    expect(messageError("reply", " ")).toBe("Message is required.");
    expect(messageError("ask", "")).toBe("Question is required.");
    expect(messageError("resolve", "")).toBeUndefined();
    expect(messageError("reply", "x".repeat(5001))).toBe("Keep it to 5000 characters.");
    expect(messageError("reply", "Version 5.2")).toBeUndefined();
  });

  it("words each refusal (IMP-117 as built: 404, 403, 409 codes)", () => {
    expect(ticketRefusal({ kind: "conflict", code: "not_active" })).toBe("This ticket was resolved or closed since. Refresh to see it.");
    expect(ticketRefusal({ kind: "conflict", code: "not_askable" })).toBe("Only an open or in-progress ticket can wait on the requester.");
    expect(ticketRefusal({ kind: "conflict", code: "closed" })).toBe("This ticket is already closed.");
    expect(ticketRefusal({ kind: "conflict", code: "not_reopenable" })).toBe("This ticket can no longer be reopened. Raise a new one.");
    expect(ticketRefusal({ kind: "not_found" })).toBe("This ticket is no longer visible to you. Refresh the page.");
    expect(ticketRefusal({ kind: "forbidden" })).toBe("You can't do this on this ticket. A handler never handles their own ticket.");
    expect(ticketRefusal({ kind: "error" })).toBe("Something went wrong. Check your connection and try again.");
  });
});

describe("activity", () => {
  const at = "2026-12-15T05:00:00Z";
  const a = (over: Partial<TicketActivity>): TicketActivity => ({ kind: "status", actor: irfan, fromStatus: null, toStatus: null, assignee: null, at, ...over });
  it("words each event for whoever reads it", () => {
    expect(activityWords(a({ kind: "raised", actor: tara, toStatus: "open" }), "handler")).toBe("Raised by Tara T");
    expect(activityWords(a({ kind: "assigned", assignee: irfan }), "requester")).toBe("Picked up by Irfan IT");
    expect(activityWords(a({ kind: "taken_over", assignee: irfan }), "requester")).toBe("Taken over by Irfan IT");
    expect(activityWords(a({ fromStatus: "open", toStatus: "in_progress" }), "requester")).toBe("In progress");
    expect(activityWords(a({ fromStatus: "in_progress", toStatus: "waiting" }), "requester")).toBe("Irfan IT asked you a question");
    expect(activityWords(a({ fromStatus: "in_progress", toStatus: "waiting" }), "handler")).toBe("Irfan IT asked the requester a question");
    expect(activityWords(a({ actor: tara, fromStatus: "waiting", toStatus: "in_progress" }), "handler")).toBe("Tara T replied; back in progress");
    expect(activityWords(a({ fromStatus: "in_progress", toStatus: "resolved" }), "requester")).toBe("Resolved by Irfan IT");
    expect(activityWords(a({ actor: tara, fromStatus: "open", toStatus: "closed" }), "handler")).toBe("Closed by Tara T");
    expect(activityWords(a({ actor: tara, fromStatus: "resolved", toStatus: "open" }), "handler")).toBe("Reopened by Tara T");
    expect(activityWords(a({ kind: "auto_closed", actor: null, fromStatus: "resolved", toStatus: "closed" }), "requester")).toBe("Closed: the reopen window ended");
  });

  it("draws the design's three steps (L2330)", () => {
    expect(progressSteps(ticket())).toEqual([
      { label: "Ticket raised", sub: "By Tara T", state: "done" },
      { label: "Waiting to be picked up", sub: "", state: "current" },
      { label: "Working on it", sub: "", state: "todo" },
    ]);
    expect(progressSteps(ticket({ status: "in_progress", assignee: irfan })).map((s) => [s.label, s.state])).toEqual([
      ["Ticket raised", "done"],
      ["Picked up by Irfan IT", "done"],
      ["Working on it", "current"],
    ]);
    expect(progressSteps(ticket({ status: "resolved", assignee: irfan })).map((s) => [s.label, s.state])).toEqual([
      ["Ticket raised", "done"],
      ["Picked up by Irfan IT", "done"],
      ["Resolved", "done"],
    ]);
    expect(progressSteps(ticket({ status: "closed" })).map((s) => [s.label, s.state])[2]).toEqual(["Closed", "done"]);
  });
});

describe("titles, topics and confirmations", () => {
  it("names the queue page by the queues handled (L2297)", () => {
    expect(queueTitle(["it", "facilities"])).toBe("IT help desk");
    expect(queueTitle(["hr"])).toBe("HR help desk");
    expect(queueTitle(["payroll"])).toBe("Payroll help desk");
    expect(queueTitle(["it", "hr", "payroll", "facilities"])).toBe("Help desk queue");
    expect(queueTitle(["reports"])).toBe("Reports help desk");
    expect(queueTitle(["it", "hr", "payroll", "facilities", "reports"])).toBe("Help desk queue");
    expect(queueTitle([])).toBe("Help desk queue");
  });

  it("keeps the design's six topics as presets over the categories (L2306)", () => {
    expect(TOPICS.map((t) => [t.label, t.hint, t.category])).toEqual([
      ["Password or account", "Reset, unlock or set up two-factor", "it"],
      ["VPN or network", "VPN drops, Wi-Fi, slow internet", "it"],
      ["Payslip or tax", "Deductions, TDS, Form 16", "payroll"],
      ["Leave or attendance", "Balance, missed check-in, WFH", "hr"],
      ["Personal details", "Address, bank, emergency contact", "hr"],
      ["Access card or desk", "Card not working, desk, parking", "facilities"],
    ]);
  });

  it("quotes the SLA target of the ticket just raised, not a made-up promise (L2335)", () => {
    expect(raisedFlash(ticket({ category: "payroll", priority: "normal", sla: { targetHours: 24, dueAt: "2026-12-16T04:00:00Z", percent: 0, state: "on_track" } }))).toEqual({
      title: "HD-2026-0001 raised",
      detail: "The Payroll team's target for a normal ticket is 1 day.",
    });
  });
});
