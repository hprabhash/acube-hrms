// Leave policy words (IMP-155; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3): the
// server decides every value and minimum; these only say them.
import { describe, expect, it } from "vitest";
import {
  POLICY_FIELDS,
  carryForwardLine,
  closingProblem,
  closingTotals,
  lawLabel,
  policyProblem,
  typeRule,
  wfhMonthUsed,
  wfhProblem,
} from "./leave-policy-logic";

describe("lawLabel and carryForwardLine", () => {
  it("names the leave law and what happens above the cap", () => {
    expect(lawLabel("karnataka_shops_act")).toBe("Karnataka Shops and Commercial Establishments Act");
    expect(lawLabel("osh_code")).toBe("OSH Code");
    expect(carryForwardLine({ leaveLaw: "karnataka_shops_act", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30" })).toBe(
      "Carry forward up to 45 days; the rest lapses at the year's end.",
    );
    expect(carryForwardLine({ leaveLaw: "osh_code", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30" })).toBe(
      "Carry forward up to 30 days; the rest is encashed at the year's end.",
    );
  });
});

describe("typeRule", () => {
  const base = { annualDays: null, accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false, paid: true };
  it("says an optional holiday type is chosen from the calendar (Z-35b)", () => {
    expect(typeRule({ ...base, kind: "optional_holiday", accrual: "none" })).toBe("Chosen from the holiday calendar's optional days, within the yearly limit");
  });
  it("says how a type gives its days", () => {
    expect(typeRule({ ...base, kind: "regular", accrual: "monthly", accrualPerMonth: "1.5", lapseAtYearEnd: false })).toBe(
      "1.5 days a month; carries forward up to the leave law's cap",
    );
    expect(typeRule({ ...base, kind: "regular", accrual: "monthly", accrualPerMonth: "1", lapseAtYearEnd: false, carryForwardCap: "20" })).toBe(
      "1 day a month; carries forward up to 20 days",
    );
    expect(typeRule({ ...base, kind: "regular", accrual: "yearly_upfront", annualDays: "12" })).toBe("12 days a year in January; lapses at the year's end");
    expect(typeRule({ ...base, kind: "unpaid", accrual: "none", paid: false })).toBe("No limit, unpaid");
    expect(typeRule({ ...base, kind: "maternity", accrual: "none" })).toBe("Per request, from the leave policy");
  });
});

describe("problems", () => {
  it("maps the policy's refusals", () => {
    expect(policyProblem({ kind: "conflict", code: "setting_locked" })).toMatch(/locked/i);
    expect(policyProblem({ kind: "stale" })).toMatch(/changed/i);
    expect(policyProblem({ kind: "conflict", code: "other" })).toBeNull();
  });
  it("maps the year close's refusals", () => {
    expect(closingProblem({ kind: "conflict", code: "year_not_ended" })).toMatch(/has not ended/);
    expect(closingProblem({ kind: "conflict", code: "already_closed" })).toMatch(/already closed/);
    expect(closingProblem({ kind: "conflict", code: "pending_leave" })).toMatch(/pending/);
    expect(closingProblem({ kind: "conflict", code: "negative_balance" })).toMatch(/below zero/);
  });
  it("maps work from home's refusals", () => {
    expect(wfhProblem({ kind: "conflict", code: "wfh_cap_reached" })).toMatch(/monthly limit/);
    expect(wfhProblem({ kind: "conflict", code: "overlapping_request" })).toMatch(/already/);
    expect(wfhProblem({ kind: "invalid", code: "no_working_days" })).toMatch(/working day/);
    expect(wfhProblem({ kind: "conflict", code: "no_approver" })).toMatch(/reporting manager/);
  });
});

describe("closingTotals", () => {
  it("adds the lines", () => {
    const l = (carried: string, refusedCarried: string, lapsed: string, encashed: string) => ({ carried, refusedCarried, lapsed, encashed });
    expect(closingTotals([l("30", "3", "0", "15"), l("5.5", "0", "2", "0")])).toEqual({ carried: "35.5", refusedCarried: "3", lapsed: "2", encashed: "15" });
    expect(closingTotals([])).toEqual({ carried: "0", refusedCarried: "0", lapsed: "0", encashed: "0" });
  });
});

describe("wfhMonthUsed", () => {
  it("counts pending and approved days in the month", () => {
    const r = (startDate: string, days: number, status: "pending" | "approved" | "rejected" | "cancelled") => ({ startDate, days, status });
    expect(wfhMonthUsed([r("2027-03-03", 3, "approved"), r("2027-03-10", 1, "pending"), r("2027-03-12", 2, "cancelled"), r("2027-04-01", 1, "approved")], "2027-03-20")).toBe(4);
  });
});

describe("POLICY_FIELDS", () => {
  it("labels every editable value once, with its unit", () => {
    const keys = POLICY_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("maternityWeeks");
    expect(keys).toContain("wfhMonthlyCap");
    expect(POLICY_FIELDS.find((f) => f.key === "paternityDays")?.unit).toBe("working days");
  });
  it("sets the optional holidays a year (Z-35b; D-25 (2))", () => {
    expect(POLICY_FIELDS.find((f) => f.key === "optionalHolidayLimit")).toMatchObject({ unit: "days a year", group: "optional" });
  });
});
