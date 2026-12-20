// Payroll run and payslip words and figures (IMP-081): money in the Indian grouping, the
// month's name, the six steps of a run, and the review checks built from the run's counts.
import { describe, expect, it } from "vitest";
import {
  FLAG_WORDS,
  pfPartText,
  arrearsCalc,
  arrearsTaxYear,
  changePercent,
  employedIn,
  fileStem,
  money,
  monthName,
  nextPeriod,
  previousPeriod,
  signedMoney,
  reviewChecks,
  runName,
  runSteps,
  taxYearOf,
  taxYearSlips,
  type RunLike,
  dayRange,
  unpaidLeaveText,
  days,
} from "./payroll-logic";

const run = (over: Partial<RunLike> = {}): RunLike => ({
  status: "draft",
  computedAt: null,
  approvedAt: null,
  disbursedAt: null,
  youComputed: false,
  totals: {
    employees: 0,
    gross: "0.00",
    deductions: "0.00",
    net: "0.00",
    employerContributions: "0.00",
    held: 0,
    heldNet: "0.00",
    released: 0,
    releasedNet: "0.00",
  },
  ...over,
});

describe("money", () => {
  it("groups rupees the Indian way and drops zero paise", () => {
    expect(money("24863400.00")).toBe("₹2,48,63,400");
    expect(money("95133.00")).toBe("₹95,133");
    expect(money("999.00")).toBe("₹999");
    expect(money("0.00")).toBe("₹0");
  });
  it("keeps paise when there are some, and marks a negative", () => {
    expect(money("1234.50")).toBe("₹1,234.50");
    expect(money("-1500.00")).toBe("−₹1,500");
  });
});

describe("months", () => {
  it("names a period", () => {
    expect(monthName("2026-11")).toBe("November 2026");
  });
  it("suggests the month after the newest run, or the current month", () => {
    expect(nextPeriod(["2026-10", "2026-11"], "2026-12-12")).toBe("2026-12");
    expect(nextPeriod(["2026-12"], "2026-12-12")).toBe("2027-01");
    expect(nextPeriod([], "2026-12-12")).toBe("2026-12");
  });
  it("places a period in its April-to-March tax year", () => {
    expect(taxYearOf("2026-11")).toBe(2026);
    expect(taxYearOf("2027-03")).toBe(2026);
    expect(taxYearOf("2027-04")).toBe(2027);
  });
  it("keeps the payslips of one tax year, oldest first", () => {
    const s = (period: string) => ({ period });
    expect(taxYearSlips([s("2026-11"), s("2026-10"), s("2026-03")], "2026-11").map((x) => x.period)).toEqual([
      "2026-10",
      "2026-11",
    ]);
  });
});

describe("runSteps", () => {
  const states = (r: RunLike) => runSteps(r).map((s) => s.state);
  it("starts at the inputs while a run is a draft", () => {
    expect(runSteps(run()).map((s) => s.label)).toEqual(["Inputs", "Compute", "Statutory", "Review", "Approve", "Disburse"]);
    expect(states(run())).toEqual(["current", "todo", "todo", "todo", "todo", "todo"]);
  });
  it("is at review once computed", () => {
    expect(states(run({ status: "computed", computedAt: "2026-11-27T08:00:00Z" }))).toEqual([
      "done",
      "done",
      "done",
      "current",
      "todo",
      "todo",
    ]);
  });
  it("is at disburse once approved, and done once paid", () => {
    expect(states(run({ status: "approved" }))).toEqual(["done", "done", "done", "done", "done", "current"]);
    expect(states(run({ status: "disbursed" }))).toEqual(["done", "done", "done", "done", "done", "done"]);
  });
  it("says a draft that was computed before needs computing again", () => {
    expect(runSteps(run({ computedAt: "2026-11-27T08:00:00Z" }))[1]!.sub).toBe("Changed since; compute again");
  });
});

describe("reviewChecks", () => {
  const counts = { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0, noPan: 0 };
  it("lists blocking problems first, then what to look at", () => {
    const checks = reviewChecks({
      problems: [
        { employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, problem: "no_bank" },
        { employee: { id: "e2", code: "ATS-000002", name: "Ravi S" }, problem: "negative_net" },
      ],
      counts: { ...counts, lop: 3, joiners: 2, noSalary: 1, held: 1 },
    });
    expect(checks.map((c) => [c.tag, c.text])).toEqual([
      ["Error", "2 payslips can't be approved"],
      ["Salary", "1 employee has no salary on record"],
      ["LOP", "3 employees have loss-of-pay days"],
      ["New", "2 joiners prorated from their joining date"],
      ["Hold", "1 salary on hold"],
    ]);
    expect(checks[0]!.sub).toBe("Asha A: no primary bank account · Ravi S: deductions are more than pay");
  });
  it("is empty when there is nothing to look at", () => {
    expect(reviewChecks({ problems: [], counts })).toEqual([]);
  });
  it("lists people without a valid PAN as a warning that does not block approval (IMP-096)", () => {
    const [check] = reviewChecks({ problems: [], counts: { ...counts, noPan: 2 } });
    expect([check!.tag, check!.tone, check!.text]).toEqual(["PAN", "warning", "2 employees have no valid PAN"]);
    expect(check!.sub).toMatch(/higher rate \(s\.206AA\)/);
    expect(FLAG_WORDS.no_pan).toBe("No PAN");
  });
  // IMP-187: a member outside EPS at or below a ceiling that rose this month (G.S.R. 847(E)), for HR to
  // enrol; and IMP-108's short loan recovery, which had no words.
  it("names the EPS enrolment and short loan recovery flags", () => {
    expect(FLAG_WORDS.eps_enrol).toBe("Enrol in EPS?");
    expect(FLAG_WORDS.loan_short).toBe("Loan not fully recovered");
  });
  // Z-21c (KL-163): a joiner above the ceiling, for payroll to check the EPS membership.
  it("names the EPS check flag", () => {
    expect(FLAG_WORDS.eps_check).toBe("Check EPS membership");
  });
  // IMP-187: each side of a month whose PF wage ceiling changed, as the line charged it.
  it("words a split month's PF wage parts", () => {
    expect(pfPartText({ from: "2026-09-01", to: "2026-09-16", ceiling: "15000.00", wages: "8000.00" })).toBe("1–16 Sep, ceiling ₹15,000");
    expect(pfPartText({ from: "2026-09-17", to: "2026-09-30", ceiling: "25000.00", wages: "11666.67" })).toBe("17–30 Sep, ceiling ₹25,000");
  });
});

// The comparison with the month before (IMP-091).
describe("variance figures", () => {
  it("names the month before, across a year end", () => {
    expect(previousPeriod("2026-11")).toBe("2026-10");
    expect(previousPeriod("2027-01")).toBe("2026-12");
  });
  it("signs a change, with the minus sign and no sign for zero", () => {
    expect(signedMoney("25000.00")).toBe("+ ₹25,000");
    expect(signedMoney("-3333.50")).toBe("− ₹3,333.50");
    expect(signedMoney("-0.50")).toBe("− ₹0.50");
    expect(signedMoney("0.00")).toBe("₹0");
    expect(signedMoney("-0.00")).toBe("₹0");
  });
  it("gives the change as a share of the month before, to one decimal", () => {
    expect(changePercent("25000.00", "225000.00")).toBe("+11.1%");
    expect(changePercent("-0.50", "100000.00")).toBe("−0.0%");
    expect(changePercent("-22500.00", "225000.00")).toBe("−10.0%");
    expect(changePercent("0.00", "225000.00")).toBe("0.0%");
    // Nothing to compare a share with.
    expect(changePercent("250000.00", "0.00")).toBe("");
  });
});

describe("off-cycle runs (IMP-092)", () => {
  it("names a run by its label and month, or by the month alone", () => {
    expect(runName({ period: "2026-11", label: "Diwali bonus" })).toBe("Diwali bonus · November 2026");
    expect(runName({ period: "2026-11", label: null })).toBe("November 2026");
  });

  it("keeps each run's export files apart", () => {
    expect(fileStem({ period: "2026-11", label: null })).toBe("2026-11");
    expect(fileStem({ period: "2026-11", label: "Diwali bonus" })).toBe("2026-11-off-cycle-diwali-bonus");
    expect(fileStem({ period: "2026-11", label: "  Q3 / Q4 award!! " })).toBe("2026-11-off-cycle-q3-q4-award");
    expect(fileStem({ period: "2026-11", label: "दिवाली" })).toBe("2026-11-off-cycle");
  });

  it("starts an off-cycle run's steps with its own inputs", () => {
    expect(runSteps({ ...run(), kind: "off_cycle" })[0]!.sub).toBe("One-time pay and holds");
    expect(runSteps(run())[0]!.sub).toBe("Loss of pay, one-time pay and holds");
  });

  it("knows who was employed on some day of the month", () => {
    expect(employedIn("2026-11", "2024-01-01", null)).toBe(true);
    expect(employedIn("2026-11", "2026-11-30", null)).toBe(true);
    expect(employedIn("2026-11", "2026-12-01", null)).toBe(false);
    expect(employedIn("2026-11", "2024-01-01", "2026-11-01")).toBe(true);
    expect(employedIn("2026-11", "2024-01-01", "2026-10-31")).toBe(false);
    expect(employedIn("2024-02", "2024-02-29", null)).toBe(true);
  });
});

describe("arrears (IMP-093)", () => {

  it("says how the arrears were worked out", () => {
    expect(arrearsCalc([{ period: "2026-10", value: "2500.00" }])).toBe("₹2,500 for Oct 2026");
    expect(arrearsCalc([{ period: "2026-07", value: "1250.00" }, { period: "2026-08", value: "1250.00" }, { period: "2026-09", value: "1250.00" }])).toBe(
      "₹1,250 a month × 3 months (Jul 2026 to Sep 2026)",
    );
    expect(arrearsCalc([{ period: "2026-09", value: "2500.00" }, { period: "2026-10", value: "1250.50" }])).toBe("Sep 2026 ₹2,500 · Oct 2026 ₹1,250.50");
  });

  it("marks arrears for an earlier tax year, which can get relief", () => {
    expect(arrearsTaxYear("2026-11", [{ period: "2026-09" }])).toBe("Same tax year");
    expect(arrearsTaxYear("2026-04", [{ period: "2026-03" }, { period: "2026-04" }])).toBe("Earlier tax year · relief");
    expect(arrearsTaxYear("2027-02", [{ period: "2026-12" }])).toBe("Same tax year");
  });
});

describe("unpaid leave in loss of pay (IMP-095)", () => {
  it("shortens a request's dates and counts its days", () => {
    expect(dayRange("2026-11-12", "2026-11-12")).toBe("12 Nov");
    expect(dayRange("2026-11-12", "2026-11-16")).toBe("12–16 Nov");
    expect(dayRange("2026-11-30", "2026-12-01")).toBe("30 Nov – 1 Dec");
    expect(dayRange("2026-12-31", "2027-01-01")).toBe("31 Dec 2026 – 1 Jan 2027");
    expect(unpaidLeaveText({ leaveType: "Leave without pay", startDate: "2026-11-12", endDate: "2026-11-12", days: 1 })).toBe("Leave without pay, 12 Nov: 1 day");
    expect(unpaidLeaveText({ leaveType: "Leave without pay", startDate: "2026-11-12", endDate: "2026-11-16", days: 2.5 })).toBe("Leave without pay, 12–16 Nov: 2½ days");
    expect(days(0.5)).toBe("½");
  });
});
