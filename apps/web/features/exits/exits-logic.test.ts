// The exits module's words and checks (IMP-126; Exits.dc.html, Profile.dc.html Separation;
// DESIGN_SPEC_EXITS.md): the table's segment, search and filters, the notice and clearance cells,
// the employee's six steps, the forms' checks after a submit attempt plus the API's rules, and the
// refusals in words.
import { describe, expect, it } from "vitest";
import {
  addDays,
  applyFilters,
  cancelError,
  clearanceCell,
  confirmErrors,
  dayWords,
  exitRefusal,
  flagError,
  inSegment,
  interviewErrors,
  leavingBy,
  matches,
  noticeCell,
  resignErrors,
  resignServerErrors,
  separationSteps,
  settingsErrors,
  startErrors,
  statusWords,
  TYPE_WORDS,
} from "./exits-logic";
import { exitOf, summary } from "./exits-test-data";

describe("dates", () => {
  it("writes dates as the design does and counts days", () => {
    expect(dayWords("2023-03-03")).toBe("3 Mar 2023");
    expect(dayWords("2026-12-31")).toBe("31 Dec 2026");
    expect(addDays("2026-12-15", 365)).toBe("2027-12-15");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    // "Leaving this month" ends on the month's last day (L2348 "By 31 Dec").
    expect(leavingBy("2026-12-15")).toBe("By 31 Dec");
    expect(leavingBy("2027-02-03")).toBe("By 28 Feb");
  });
});

describe("the table", () => {
  it("puts settled and closed exits under Completed and the rest under In progress (L2353)", () => {
    for (const s of [
      "submitted",
      "accepted",
      "confirmed",
      "clearing",
      "settling",
    ] as const) {
      expect(inSegment(s, "active"), s).toBe(true);
      expect(inSegment(s, "done"), s).toBe(false);
    }
    for (const s of ["settled", "closed"] as const)
      expect(inSegment(s, "done"), s).toBe(true);
    expect(inSegment("settled", "all")).toBe(true);
  });

  it("searches the name, role line, code and type (L2356)", () => {
    const x = summary();
    expect(matches(x, "kavya")).toBe(true);
    expect(matches(x, "qa engineer")).toBe(true);
    expect(matches(x, "coimbatore")).toBe(true);
    expect(matches(x, "ATS-000120")).toBe(true);
    expect(matches(x, "resignation")).toBe(true);
    expect(matches(x, "termination")).toBe(false);
    expect(matches(x, "  ")).toBe(true);
  });

  it("filters with is and is not", () => {
    const rows = [
      summary({ id: "a" }),
      summary({ id: "b", separationType: "end_of_contract" }),
      summary({ id: "c", status: "settled" }),
    ];
    expect(
      applyFilters(rows, [
        { field: "separationType", values: ["resignation"], not: false },
      ]).map((x) => x.id),
    ).toEqual(["a", "c"]);
    expect(
      applyFilters(rows, [
        { field: "separationType", values: ["resignation"], not: true },
      ]).map((x) => x.id),
    ).toEqual(["b"]);
    expect(
      applyFilters(rows, [
        { field: "status", values: ["settled"], not: false },
      ]).map((x) => x.id),
    ).toEqual(["c"]);
    // Several values of one field (UX-E-312): any of them matches; "is not" leaves all of them out.
    expect(
      applyFilters(rows, [
        { field: "separationType", values: ["resignation", "end_of_contract"], not: false },
      ]).map((x) => x.id),
    ).toEqual(["a", "b", "c"]);
    expect(
      applyFilters(rows, [
        { field: "separationType", values: ["resignation", "end_of_contract"], not: true },
      ]).map((x) => x.id),
    ).toEqual([]);
    expect(TYPE_WORDS.end_of_contract).toBe("End of contract");
  });

  it("words the notice from the days to the last working day", () => {
    expect(
      noticeCell(
        summary({
          status: "submitted",
          finalLastWorkingDay: null,
          daysToLastWorkingDay: 40,
        }),
      ),
    ).toEqual({ text: "Not confirmed yet", warn: false });
    expect(
      noticeCell(summary({ status: "confirmed", daysToLastWorkingDay: 16 })),
    ).toEqual({ text: "Serving · 16 days left", warn: false });
    expect(
      noticeCell(summary({ status: "clearing", daysToLastWorkingDay: 1 })),
    ).toEqual({ text: "Serving · 1 day left", warn: false });
    expect(
      noticeCell(summary({ status: "clearing", daysToLastWorkingDay: 0 })),
    ).toEqual({ text: "Last day today", warn: true });
    expect(
      noticeCell(summary({ status: "clearing", daysToLastWorkingDay: -3 })),
    ).toEqual({ text: "Served", warn: false });
    expect(
      noticeCell(summary({ status: "settled", daysToLastWorkingDay: -40 })),
    ).toEqual({ text: "Served", warn: false });
  });

  it("shows the clearance as n of the teams, warning below two (L2357)", () => {
    expect(
      clearanceCell(summary({ clearanceDone: 0, clearanceTotal: 0 })),
    ).toEqual({ label: "Not started", percent: 0, warn: false });
    expect(
      clearanceCell(summary({ clearanceDone: 1, clearanceTotal: 4 })),
    ).toEqual({ label: "1 of 4 teams", percent: 25, warn: true });
    expect(
      clearanceCell(summary({ clearanceDone: 4, clearanceTotal: 4 })),
    ).toEqual({ label: "4 of 4 teams", percent: 100, warn: false });
  });

  it("names each status with a tone", () => {
    expect(statusWords("submitted")).toEqual(["Submitted", "warning"]);
    expect(statusWords("confirmed")).toEqual(["On notice", "info"]);
    expect(statusWords("settled")).toEqual(["Settled", "success"]);
    expect(statusWords("cancelled")).toEqual(["Cancelled", "neutral"]);
  });
});

describe("the employee's six steps (Profile L2668-2679)", () => {
  const state = (x: Parameters<typeof separationSteps>[0]) =>
    separationSteps(x).map((s) => s.state);
  it("follows the exit's status", () => {
    expect(state(null)).toEqual([
      "todo",
      "todo",
      "todo",
      "todo",
      "todo",
      "todo",
    ]);
    expect(state(exitOf({ status: "submitted" }))).toEqual([
      "done",
      "current",
      "todo",
      "todo",
      "todo",
      "todo",
    ]);
    expect(state(exitOf({ status: "accepted" }))).toEqual([
      "done",
      "done",
      "current",
      "todo",
      "todo",
      "todo",
    ]);
    expect(state(exitOf({ status: "confirmed" }))).toEqual([
      "done",
      "done",
      "current",
      "todo",
      "todo",
      "todo",
    ]);
    expect(state(exitOf({ status: "clearing" }))).toEqual([
      "done",
      "done",
      "done",
      "current",
      "todo",
      "todo",
    ]);
    expect(state(exitOf({ status: "settling" }))).toEqual([
      "done",
      "done",
      "done",
      "done",
      "done",
      "current",
    ]);
    expect(state(exitOf({ status: "settled" }))).toEqual([
      "done",
      "done",
      "done",
      "done",
      "done",
      "done",
    ]);
    expect(state(exitOf({ status: "withdrawn" }))).toEqual([
      "todo",
      "todo",
      "todo",
      "todo",
      "todo",
      "todo",
    ]);
  });

  it("keeps the design's labels and names the notice owed", () => {
    const steps = separationSteps(
      exitOf({ status: "submitted", noticeDays: 30 }),
    );
    expect(steps.map((s) => s.label)).toEqual([
      "Resignation submitted",
      "Manager acceptance",
      "Notice period & handover",
      "Exit clearance",
      "Exit interview",
      "Full & final settlement",
    ]);
    expect(steps[2]!.sub).toBe("30 days");
    expect(separationSteps(null, 60)[2]!.sub).toBe("60 days");
  });
});

describe("the forms", () => {
  const today = "2026-12-15";

  it("checks a resignation after a submit attempt (L2695) and the API's rules", () => {
    expect(resignErrors({ lwd: "", reason: "", note: "" }, today)).toEqual({
      lwd: "Proposed last working day is required.",
      reason: "Reason is required.",
    });
    expect(
      resignErrors({ lwd: "2026-12-14", reason: "Personal", note: "" }, today),
    ).toEqual({ lwd: "Pick a day from today to a year ahead." });
    expect(
      resignErrors({ lwd: "2027-12-16", reason: "Personal", note: "" }, today),
    ).toEqual({ lwd: "Pick a day from today to a year ahead." });
    expect(
      resignErrors(
        { lwd: "2027-12-15", reason: "Personal", note: "x".repeat(2001) },
        today,
      ),
    ).toEqual({ note: "Keep the message to 2000 characters." });
    expect(
      resignErrors({ lwd: today, reason: "Career growth", note: "" }, today),
    ).toEqual({});
    expect(
      resignServerErrors({
        requestedLastWorkingDay: "out_of_range",
        reason: "too_long",
        note: "too_long",
      }),
    ).toEqual({
      lwd: "Pick a day from today to a year ahead.",
      reason: "Reason is required.",
      note: "Keep the message to 2000 characters.",
    });
  });

  it("checks HR's start form", () => {
    expect(
      startErrors(
        { employeeId: "", type: null, lwd: "", reason: "", note: "" },
        today,
      ),
    ).toEqual({
      employeeId: "Employee is required.",
      type: "Separation type is required.",
      lwd: "Last working day is required.",
      reason: "Reason is required.",
    });
    expect(
      startErrors(
        {
          employeeId: "e1",
          type: "termination",
          lwd: "2026-09-15",
          reason: "Misconduct",
          note: "",
        },
        today,
      ),
    ).toEqual({ lwd: "Pick a day from 90 days ago to a year ahead." });
    expect(
      startErrors(
        {
          employeeId: "e1",
          type: "termination",
          lwd: "2026-09-16",
          reason: "r".repeat(201),
          note: "",
        },
        today,
      ),
    ).toEqual({ reason: "Keep the reason to 200 characters." });
  });

  it("checks the confirmation: the last working day, and a reason for any waiver", () => {
    expect(
      confirmErrors(
        { type: "resignation", lwd: "", waived: "0", waiverReason: "" },
        today,
      ),
    ).toEqual({ lwd: "Final last working day is required." });
    expect(
      confirmErrors(
        {
          type: "resignation",
          lwd: "2027-01-29",
          waived: "-1",
          waiverReason: "",
        },
        today,
      ),
    ).toEqual({ waived: "Enter whole days, 0 or more." });
    expect(
      confirmErrors(
        {
          type: "resignation",
          lwd: "2027-01-29",
          waived: "2",
          waiverReason: " ",
        },
        today,
      ),
    ).toEqual({ waiverReason: "Say why the days are waived." });
    expect(
      confirmErrors(
        {
          type: "resignation",
          lwd: "2027-01-29",
          waived: "2",
          waiverReason: "Handover done",
        },
        today,
      ),
    ).toEqual({});
  });

  it("needs a reason to cancel, a note to flag, and an interview date not in the future", () => {
    expect(cancelError("")).toBe("Reason is required.");
    expect(cancelError("x".repeat(501))).toBe(
      "Keep the reason to 500 characters.",
    );
    expect(cancelError("Appeal upheld")).toBeUndefined();
    expect(flagError(" ")).toBe("Say what is still open.");
    expect(flagError("Laptop not returned")).toBeUndefined();
    expect(
      interviewErrors(
        { on: "2026-12-16", notes: "", rehire: null },
        "2026-12-01",
        today,
      ),
    ).toEqual({ on: "Pick a day from the resignation to today." });
    expect(
      interviewErrors(
        { on: "2026-11-30", notes: "", rehire: null },
        "2026-12-01",
        today,
      ),
    ).toEqual({ on: "Pick a day from the resignation to today." });
    expect(
      interviewErrors(
        { on: "", notes: "n".repeat(4001), rehire: "yes" },
        "2026-12-01",
        today,
      ),
    ).toEqual({ notes: "Keep the notes to 4000 characters." });
    expect(
      interviewErrors(
        { on: "2026-12-12", notes: "", rehire: "review" },
        "2026-12-01",
        today,
      ),
    ).toEqual({});
  });

  it("checks the settings: whole days from 0 to 365", () => {
    expect(settingsErrors({ probation: "30", confirmed: "60" })).toEqual({});
    expect(settingsErrors({ probation: "-1", confirmed: "366" })).toEqual({
      probation: "Enter whole days from 0 to 365.",
      confirmed: "Enter whole days from 0 to 365.",
    });
    expect(settingsErrors({ probation: "1.5", confirmed: "" })).toEqual({
      probation: "Enter whole days from 0 to 365.",
      confirmed: "Enter whole days from 0 to 365.",
    });
  });
});

describe("refusals", () => {
  it("words each conflict the API names", () => {
    expect(exitRefusal({ kind: "conflict", code: "already_open" })).toBe(
      "A separation is already in progress for this person.",
    );
    expect(exitRefusal({ kind: "conflict", code: "not_withdrawable" })).toBe(
      "It has been accepted, so it can't be withdrawn here any more. Ask HR to cancel it.",
    );
    expect(exitRefusal({ kind: "conflict", code: "lwd_passed" })).toBe(
      "The last working day has passed, so this exit can no longer be cancelled.",
    );
    expect(exitRefusal({ kind: "conflict", code: "manager_pending" })).toBe(
      "The manager hasn't accepted the resignation yet.",
    );
    expect(exitRefusal({ kind: "stale" })).toBe(
      "Someone else changed this exit. Refresh and try again.",
    );
    expect(exitRefusal({ kind: "not_found" })).toBe(
      "This exit is no longer visible to you. Refresh the page.",
    );
  });
});
