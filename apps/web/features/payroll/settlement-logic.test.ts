// The full-and-final settlement's words (IMP-126b; DESIGN_SPEC_EXITS.md "Full & final tab"): the
// statement's amounts (Indian grouping, "−₹" with U+2212 for what is taken off), its status, the
// due dates, who acts next before a settlement exists, when the letters open, the start form's
// checks and a sentence for every refusal the settlement API defines (IMP-125).
import { describe, expect, it } from "vitest";
import {
  dueRows,
  employerInitiated,
  ffStatus,
  gratuityErrors,
  gratuityInputsOf,
  gratuityWorkedWords,
  lettersOpen,
  lineAmount,
  nextStep,
  settlementRefusal,
  startErrors,
  statementRows,
} from "./settlement-logic";
import { detailOf, settlementOf } from "./settlement-test-data";
import { runRefusal } from "./payroll-client";

describe("settlement logic", () => {
  it("checks the gratuity inputs: days from 0 to 366, and a forfeiture's amount and reason with its ground (Z-22a)", () => {
    const none = { days: "", ground: "" as const, forfeited: "", reason: "" };
    expect(gratuityErrors(none)).toEqual({});
    expect(gratuityErrors({ ...none, days: "367" })).toEqual({ days: "Enter whole days from 0 to 366." });
    expect(gratuityErrors({ ...none, days: "24.5" })).toEqual({ days: "Enter whole days from 0 to 366." });
    expect(gratuityErrors({ ...none, ground: "misconduct" })).toEqual({
      forfeited: "Enter the amount forfeited in rupees, for example 25000.",
      reason: "Give the reason in 3 to 500 characters.",
    });
    expect(gratuityErrors({ ...none, ground: "damage", forfeited: "25000.50", reason: "Damaged the server rack" })).toEqual({});
  });

  it("reads the gratuity inputs as the API takes them: null when empty, the forfeiture only with a ground (Z-22a)", () => {
    expect(gratuityInputsOf({ days: "", ground: "", forfeited: "900", reason: "x" })).toEqual({ gratuityDaysWorked: null, gratuityForfeiture: null });
    expect(gratuityInputsOf({ days: " 245 ", ground: "moral_turpitude", forfeited: "120000", reason: " Theft at the site " })).toEqual({
      gratuityDaysWorked: 245,
      gratuityForfeiture: { forfeited: "120000", ground: "moral_turpitude", reason: "Theft at the site" },
    });
  });

  it("words the days worked before exit: payroll's entry, attendance's count or none (Z-22a)", () => {
    expect(gratuityWorkedWords(settlementOf({ gratuityDaysCounted: 231 }))).toBe("231 days, from attendance");
    expect(gratuityWorkedWords(settlementOf({ gratuityDaysCounted: 231, gratuityDaysEntered: 244 }))).toBe("244 days (entered by payroll; attendance shows 231)");
    expect(gratuityWorkedWords(settlementOf({ gratuityDaysEntered: 244 }))).toBe("244 days (entered by payroll)");
    expect(gratuityWorkedWords(settlementOf())).toBe("Attendance shows none");
  });

  it("words each line's amount with its sign: earnings plain, deductions and recoveries with −₹", () => {
    const [basic, leave, gratuity, epf, recovery, pt, info] = settlementOf().lines;
    expect(lineAmount(basic!)).toBe("₹28,065");
    expect(lineAmount(leave!)).toBe("₹23,077");
    expect(lineAmount(gratuity!)).toBe("₹11,81,425");
    expect(lineAmount(epf!)).toBe("−₹1,800");
    expect(lineAmount(recovery!)).toBe("−₹2,000");
    expect(lineAmount(pt!)).toBe("₹0");
    expect(lineAmount(info!)).toBe("₹2,000");
    expect(lineAmount({ ...epf!, value: "1234.50" })).toBe("−₹1,234.50");
  });

  it("splits the counted lines from the notes, in the API's order", () => {
    const { counted, notes } = statementRows(settlementOf());
    expect(counted.map((l) => l.code)).toEqual(["BASIC", "LEAVE_ENCASHMENT", "GRATUITY", "EPF", "NOTICE_RECOVERY", "PT"]);
    expect(notes.map((l) => l.code)).toEqual(["NOTICE_SHORTFALL"]);
    const shuffled = settlementOf({ lines: [...settlementOf().lines].reverse() });
    expect(statementRows(shuffled).counted[0]!.code).toBe("BASIC");
  });

  it("gives the design's F&F status: Not started, Calculating, Awaiting approval, Approved, Paid", () => {
    expect(ffStatus(null)).toEqual(["Not started", "neutral"]);
    expect(ffStatus("settling", "draft")).toEqual(["Calculating", "info"]);
    expect(ffStatus("settling", "computed")).toEqual(["Awaiting approval", "warning"]);
    expect(ffStatus("settling")).toEqual(["Awaiting approval", "warning"]);
    expect(ffStatus("settled")).toEqual(["Approved, to be paid", "primary"]);
    expect(ffStatus("closed")).toEqual(["Paid", "success"]);
  });

  it("lists the due dates with overdue flags; gratuity only when it is payable", () => {
    const s = settlementOf({ due: { settlement: "2027-02-02", gratuity: "2027-02-28", letters: "2027-02-08", settlementOverdue: true, gratuityOverdue: false } });
    expect(dueRows(s)).toEqual([
      { label: "Settlement due", date: "2 Feb 2027", overdue: true },
      { label: "Gratuity due", date: "28 Feb 2027", overdue: false },
      { label: "Letters due", date: "8 Feb 2027", overdue: false },
    ]);
    const none = settlementOf({ lines: settlementOf().lines.filter((l) => l.code !== "GRATUITY") });
    expect(dueRows(none).map((r) => r.label)).toEqual(["Settlement due", "Letters due"]);
    const paid = settlementOf({ status: "closed" });
    expect(dueRows(paid).every((r) => !r.overdue)).toBe(true);
  });

  it("says who acts next before a settlement exists", () => {
    const at = (status: Parameters<typeof nextStep>[0]["status"], lwd: string | null) => nextStep({ status, finalLastWorkingDay: lwd }, "2026-12-15");
    expect(at("submitted", null)).toBe("The manager accepts the resignation, then HR confirms the terms. Payroll settles the exit after the last working day.");
    expect(at("accepted", null)).toBe("HR confirms the terms next. Payroll settles the exit after the last working day.");
    expect(at("clearing", "2026-12-31")).toBe("Payroll opens the settlement after the last working day, 31 Dec 2026. Clearance never holds it.");
    expect(at("confirmed", "2026-12-15")).toBe("Payroll opens the settlement after the last working day, 15 Dec 2026. Clearance never holds it.");
    expect(at("clearing", "2026-12-14")).toBe("The last working day has passed. Payroll opens the settlement next, under Payroll runs › Settlements.");
    expect(at("withdrawn", null)).toBe("This exit was withdrawn, so there is no settlement.");
    expect(at("cancelled", "2026-12-31")).toBe("This exit was cancelled, so there is no settlement.");
  });

  it("opens the letters from the last working day of a confirmed exit (the API's rule, not the design's after-Paid)", () => {
    const x = (status: Parameters<typeof lettersOpen>[0]["status"], lwd: string | null) => lettersOpen({ status, finalLastWorkingDay: lwd }, "2026-12-15");
    expect(x("clearing", "2026-12-15")).toBe(true);
    expect(x("clearing", "2026-12-16")).toBe(false);
    expect(x("settling", "2026-11-30")).toBe(true);
    expect(x("closed", "2026-06-30")).toBe(true);
    expect(x("accepted", "2026-12-01")).toBe(false);
    expect(x("withdrawn", "2026-12-01")).toBe(false);
    expect(x("confirmed", null)).toBe(false);
  });

  it("checks the start form: pay date from the LWD's month, notice pay in lieu only on employer-initiated exits", () => {
    expect(employerInitiated("termination")).toBe(true);
    expect(employerInitiated("retirement")).toBe(true);
    expect(employerInitiated("end_of_contract")).toBe(true);
    expect(employerInitiated("resignation")).toBe(false);
    const lwd = "2026-12-31";
    expect(startErrors({ payDate: "", inLieu: "", leave: "" }, lwd)).toEqual({ payDate: "Choose the pay date." });
    expect(startErrors({ payDate: "2026-11-30", inLieu: "", leave: "" }, lwd)).toEqual({ payDate: "The pay date is on or after 1 Dec 2026, the first of the last working day's month." });
    expect(startErrors({ payDate: "2026-12-01", inLieu: "366", leave: "1.234" }, lwd)).toEqual({
      inLieu: "Enter whole days from 0 to 365.",
      leave: "Enter days as a number with up to two decimals, for example 12.5.",
    });
    expect(startErrors({ payDate: "2027-01-02", inLieu: "15", leave: "12.5" }, lwd)).toEqual({});
  });

  it("puts every refusal of the settlement API into a sentence", () => {
    const codes = [
      "no_salary",
      "no_settings",
      "invalid_inputs",
      "settlement_exists",
      "not_confirmed",
      "not_due",
      "run_locked",
      "not_computed",
      "inputs_changed",
      "arrears_changed",
      // Z-23f's leave_adjusted had no sentence (found in Z-27g); Z-27g adds leave_encashed.
      "leave_adjusted",
      "leave_encashed",
      "claims_open",
      "earlier_run_unlocked",
      "run_problems",
      "not_approved",
      "already_disbursed",
      "settled_leaver",
      "settlement_run",
      "bank_scope",
      "all_held",
    ];
    for (const code of codes) {
      const said = settlementRefusal({ kind: "conflict", code });
      expect(said, code).not.toBe("This conflicts with an existing record.");
      expect(said.endsWith("."), code).toBe(true);
    }
    expect(settlementRefusal({ kind: "conflict", code: "inputs_changed" })).toBe(
      "The records this settlement reads changed since it was computed. Compute it again, then approve.",
    );
    expect(settlementRefusal({ kind: "forbidden", code: "maker_checker" })).toBe("You computed this settlement, so someone else approves it.");
    expect(settlementRefusal({ kind: "forbidden", code: "own_settlement" })).toBe("This is your own settlement: someone else handles it.");
    expect(settlementRefusal({ kind: "forbidden" })).toBe("You don't have permission to do this.");
    expect(settlementRefusal({ kind: "forbidden", code: "bank_scope" })).toBe(
      "Your access to bank details does not cover everyone paid in this run. Ask your organisation administrator.",
    );
    expect(settlementRefusal({ kind: "not_found" })).toBe("This settlement is no longer there, or isn't yours to see. Refresh the page.");
    // D-08: the export limits on the bank advice.
    expect(settlementRefusal({ kind: "conflict", code: "export_running" })).toBe("Another export is running in your company. Try again when it finishes.");
    expect(settlementRefusal({ kind: "conflict", code: "export_limit" })).toBe("You have reached today's export limit. Try again tomorrow.");
    expect(settlementRefusal({ kind: "invalid", fields: { "": "too_many_rows" } })).toMatch(/more than 100,000 payments/);
    expect(detailOf().runStatus).toBe("computed");
  });

  it("words the monthly run's new refusals: a settled leaver still paid, and a settlement opened as a run", () => {
    expect(runRefusal("settled_leaver")).toBe(
      "Someone in this run has a full-and-final settlement that already pays this month. Compute the run again to leave them out, then approve.",
    );
    expect(runRefusal("settlement_run")).toBe("This is a full-and-final settlement: work on it under Payroll runs › Settlements.");
  });
});
