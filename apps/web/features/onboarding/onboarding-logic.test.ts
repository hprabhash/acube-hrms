// Onboarding's words and checks (HR-006; IMP-122; Onboarding.dc.html, DESIGN_SPEC_ONBOARDING.md):
// the countdown (when(), L2112), dates, readiness (RT, L2114), the attention list's rows built from
// the API's kinds (project: derived, L2123-2125 were hard-coded), the KPI sub-texts (L2107), and the
// "Add a new joiner" form's checks (L1994, L2136-2140) and its 422 placement.
import { describe, expect, it } from "vitest";
import type { Attention, Card } from "./onboarding-client";
import {
  attentionRow,
  countdown,
  dateTile,
  dayMonth,
  emptyJoiner,
  joinerErrors,
  joinerServerErrors,
  longDay,
  monthName,
  nextWords,
  READINESS,
  roleWords,
  shortDay,
  toJoinerInput,
  updateErrors,
  type JoinerDraft,
} from "./onboarding-logic";

const card = (over: Partial<Card> = {}): Card => ({
  id: "o1",
  employee: { id: "e1", employeeCode: "ATS-000113", displayName: "Rahul Menon" },
  designation: { id: "g1", name: "Engineer" },
  branch: { id: "b1", name: "Chennai HQ" },
  department: { id: "d1", name: "Platform" },
  joiningDate: "2026-12-21",
  daysToJoining: 6,
  stage: "documents",
  readiness: "at_risk",
  progress: { done: 5, total: 13, percent: 38, groups: [] },
  manager: null,
  buddy: null,
  blockerNote: null,
  lastRemindedAt: null,
  ...over,
});

describe("dates", () => {
  it("writes days the way the design does", () => {
    expect(dayMonth("2026-12-07")).toBe("7 Dec");
    expect(dateTile("2027-01-04")).toEqual({ day: "4", month: "Jan" });
    expect(longDay("2026-12-07")).toBe("Monday, 7 December");
    expect(shortDay("2026-12-07")).toBe("Mon 7 Dec");
    expect(monthName("2026-12-15")).toBe("December");
  });

  it("counts down to the joining day (when(), L2112)", () => {
    expect(countdown(card({ daysToJoining: 6 }))).toBe("In 6 days");
    expect(countdown(card({ daysToJoining: 1 }))).toBe("Tomorrow");
    expect(countdown(card({ daysToJoining: 0 }))).toBe("Today");
    // Joined cards say when (L2117).
    expect(countdown(card({ stage: "joined", joiningDate: "2026-12-13", daysToJoining: -2 }))).toBe("Joined 13 Dec");
    // A date passed without joining (a project addition; the design only had joined people there).
    expect(countdown(card({ daysToJoining: -1 }))).toBe("Due yesterday");
    expect(countdown(card({ daysToJoining: -3 }))).toBe("Due 3 days ago");
  });
});

describe("readiness (RT, L2114)", () => {
  it("names each state with the design's tone", () => {
    expect(READINESS.at_risk).toEqual(["At risk", "error"]);
    expect(READINESS.behind).toEqual(["Behind", "warning"]);
    expect(READINESS.on_track).toEqual(["On track", "info"]);
    expect(READINESS.joined).toEqual(["Joined", "success"]);
    expect(READINESS.withdrawn).toEqual(["Withdrawn", "neutral"]);
  });

  it("says the role as designation and branch (L2116)", () => {
    expect(roleWords(card())).toBe("Engineer · Chennai HQ");
    expect(roleWords(card({ designation: { id: "", name: "" } }))).toBe("Chennai HQ");
  });
});

describe("KPI words (L2107)", () => {
  it("names the next joining date and how many join then", () => {
    expect(nextWords({ nextJoiningDate: "2026-12-21", nextJoiningCount: 2 })).toBe("Next: 21 Dec · 2 people");
    expect(nextWords({ nextJoiningDate: "2026-12-21", nextJoiningCount: 1 })).toBe("Next: 21 Dec · 1 person");
    expect(nextWords({ nextJoiningDate: null, nextJoiningCount: 0 })).toBe("Nobody due yet");
  });
});

describe("attention rows (derived from the data)", () => {
  const a = (over: Partial<Attention>): Attention => ({
    kind: "joiner_items_pending",
    onboardingId: "o1",
    employee: { id: "e1", employeeCode: "ATS-000113", displayName: "Rahul Menon" },
    joiningDate: "2026-12-21",
    daysToJoining: 6,
    pending: 8,
    note: null,
    ...over,
  });

  it("asks a manager to remind a joiner whose own items are pending", () => {
    expect(attentionRow(a({}), true)).toEqual({ tone: "error", icon: "alert", title: "Rahul Menon joins in 6 days", detail: "8 of their items are still pending", action: "remind" });
    expect(attentionRow(a({ daysToJoining: 0, pending: 1 }), true).title).toBe("Rahul Menon joins today");
    expect(attentionRow(a({ daysToJoining: 1, pending: 1 }), true).detail).toBe("1 of their items is still pending");
  });

  it("opens the record for IT items and blockers, and assigns a buddy", () => {
    expect(attentionRow(a({ kind: "it_items_pending", pending: 2 }), true)).toEqual({
      tone: "warning",
      icon: "laptop",
      title: "Rahul Menon's IT setup isn't done",
      detail: "2 IT items pending · joins 21 Dec",
      action: "open",
    });
    expect(attentionRow(a({ kind: "no_buddy", pending: 0 }), true)).toEqual({ tone: "info", icon: "user", title: "Rahul Menon has no buddy", detail: "Joins 21 Dec", action: "assign" });
    expect(attentionRow(a({ kind: "blocker", pending: 0, note: "Release letter pending" }), true)).toEqual({
      tone: "warning",
      icon: "file",
      title: "Rahul Menon has a blocker",
      detail: "Release letter pending",
      action: "open",
    });
  });

  it("only opens the record for people who do not manage onboarding", () => {
    expect(attentionRow(a({}), false).action).toBe("open");
    expect(attentionRow(a({ kind: "no_buddy" }), false).action).toBe("open");
  });
});

describe("the add form", () => {
  const full: JoinerDraft = {
    ...emptyJoiner("b1"),
    firstName: " Karan ",
    lastName: "Shah",
    personalEmail: "karan.shah@personal.example",
    designationId: "g1",
    departmentId: "d1",
    reportingManagerId: "e5",
    joiningDate: "2026-12-29",
    ctc: "7,20,000",
  };

  it("starts with the branch preset and the welcome email on (L2106)", () => {
    const d = emptyJoiner("b1");
    expect(d.branchId).toBe("b1");
    expect(d.sendWelcomeEmail).toBe(true);
    expect(d.buddyEmployeeId).toBe("");
  });

  it("says each missing field as the design does (L1994)", () => {
    expect(joinerErrors(emptyJoiner(""))).toEqual({
      firstName: "First name is required.",
      lastName: "Last name is required.",
      personalEmail: "Personal email is required.",
      designationId: "Designation is required.",
      departmentId: "Department is required.",
      branchId: "Branch is required.",
      reportingManagerId: "Reporting manager is required.",
      joiningDate: "Joining date is required.",
      ctc: "Annual CTC offered is required.",
    });
    expect(joinerErrors(full)).toEqual({});
  });

  it("checks the email and that the CTC is an amount above zero", () => {
    expect(joinerErrors({ ...full, personalEmail: "karan@" }).personalEmail).toBe("Enter a valid email address.");
    for (const ctc of ["0", "abc", "-5", "1.234"]) expect(joinerErrors({ ...full, ctc }).ctc, ctc).toBe("Enter the annual CTC in rupees, above zero.");
    expect(joinerErrors({ ...full, ctc: "720000.50" }).ctc).toBeUndefined();
  });

  it("sends trimmed names, the CTC without separators and no buddy as null", () => {
    expect(toJoinerInput(full)).toEqual({
      firstName: "Karan",
      lastName: "Shah",
      personalEmail: "karan.shah@personal.example",
      designationId: "g1",
      departmentId: "d1",
      branchId: "b1",
      reportingManagerId: "e5",
      buddyEmployeeId: null,
      joiningDate: "2026-12-29",
      ctcOffered: "720000",
      sendWelcomeEmail: true,
    });
    expect(toJoinerInput({ ...full, buddyEmployeeId: "e6" }).buddyEmployeeId).toBe("e6");
  });

  it("places the API's refusals on their fields", () => {
    expect(
      joinerServerErrors({ joiningDate: "range", branchId: "not_covered", reportingManagerId: "not_found", ctcOffered: "range", personalEmail: "format", designationId: "not_found" }),
    ).toEqual({
      joiningDate: "Choose a date from 30 days ago to a year ahead.",
      branchId: "Choose a branch you onboard for.",
      reportingManagerId: "Choose a manager who has joined and not left.",
      ctc: "Enter the annual CTC in rupees, above zero.",
      personalEmail: "Enter a valid email address.",
      designationId: "Choose an active one from the list.",
    });
    expect(joinerServerErrors({ nonsense: "x" })).toEqual({});
  });
});

describe("the edit form", () => {
  it("needs a joining date and keeps the blocker note to 200 characters", () => {
    expect(updateErrors({ buddyEmployeeId: "", blockerNote: "", joiningDate: "" })).toEqual({ joiningDate: "Joining date is required." });
    expect(updateErrors({ buddyEmployeeId: "", blockerNote: "x".repeat(201), joiningDate: "2026-12-21" })).toEqual({ blockerNote: "Keep the note to 200 characters." });
    expect(updateErrors({ buddyEmployeeId: "e1", blockerNote: "x".repeat(200), joiningDate: "2026-12-21" })).toEqual({});
  });
});
