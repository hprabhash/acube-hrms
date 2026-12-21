import { describe, expect, it } from "vitest";
import {
  familyKind,
  familyTitle,
  isLocked,
  ruleRows,
  statusLine,
  tagWords,
  validateRule,
  versionInForce,
  SPECS,
  type RuleVersion,
} from "./statutory-rules-spec";

const esi = { ceiling: "21000.00", disabledCeiling: "25000.00", employeePercent: "0.75", employerPercent: "3.25" };
const v = (from: string, rule: Record<string, unknown>, confirmed = false): RuleVersion => ({
  effectiveFrom: from,
  rule,
  source: { ref: "Example", tag: "S", alternative: null },
  origin: "default",
  ruleSha: "a".repeat(64),
  confirmation: confirmed ? { confirmedBy: "Meera Adviser", confirmedAt: "2026-12-20T10:00:00Z" } : null,
});

describe("statutory rule families", () => {
  it("names each family and state", () => {
    expect(familyKind("pt:TN-CHENNAI")).toBe("pt");
    expect(familyTitle("pt:TN-CHENNAI")).toBe("Professional tax, Tamil Nadu (Chennai)");
    expect(familyTitle("lwf:MH")).toBe("Labour welfare fund, Maharashtra");
    expect(familyTitle("esi")).toBe("Employees' State Insurance (ESI)");
    expect(familyTitle("no_pan")).toBe("Tax without a PAN");
  });

  it("says who confirmed a version, or that it awaits the adviser", () => {
    expect(statusLine(v("2025-11-21", esi))).toBe("Owner-approved; awaiting adviser confirmation");
    expect(statusLine(v("2025-11-21", esi, true))).toBe("Confirmed by Meera Adviser on 20 Dec 2026");
    expect(tagWords("C")).toBe("Sources conflict");
    expect(tagWords("P")).toBe("Primary source read");
  });

  it("finds the version in force on a day", () => {
    const list = [v("2025-11-21", esi), v("2027-04-01", { ...esi, ceiling: "22000.00" })];
    expect(versionInForce(list, "2026-12-20")?.effectiveFrom).toBe("2025-11-21");
    expect(versionInForce(list, "2027-04-01")?.effectiveFrom).toBe("2027-04-01");
    expect(versionInForce(list, "2025-01-01")).toBeUndefined();
    expect(isLocked(list)).toBe(false);
    expect(isLocked([v("2025-11-21", esi, true)])).toBe(true);
  });

  it("shows a rule's values in words", () => {
    const rows = ruleRows("esi", esi);
    expect(rows).toContainEqual(["Wage ceiling", "₹21,000 a month"]);
    expect(rows).toContainEqual(["Employee contribution", "0.75%"]);
    const pt = ruleRows("pt:MH", {
      halfYearly: false,
      bands: [
        { above: "7500.00", tax: "175.00" },
        { above: "10000.00", tax: "200.00", february: "300.00" },
      ],
      exemptAge: 65,
      exempt: ["armed_forces"],
    });
    expect(pt).toContainEqual(["Bands", "Above ₹7,500: ₹175; above ₹10,000: ₹200 (February ₹300)"]);
    expect(pt).toContainEqual(["Exempt from age", "65"]);
    expect(pt).toContainEqual(["Exempt classes", "Members of the armed forces"]);
    expect(ruleRows("lwf:MH", { months: [6, 12], employee: "25.00", employer: "75.00" })).toContainEqual([
      "Deducted in",
      "June, December",
    ]);
  });

  it("shows the old-regime deduction limits, and a limit an older version lacks as none (Z-21)", () => {
    const caps = { cap80dd: "75000.00", cap80ddSevere: "125000.00", cap80ddb: "40000.00", cap80ddbSenior: "100000.00",
      cap80gPercent: "10.00", capNps: "50000.00", capSavingsInterest: "10000.00", capSeniorInterest: "50000.00" };
    const rows = ruleRows("tax", { cap80c: "150000.00", ...caps });
    expect(rows).toContainEqual(["Section 80DD limit", "₹75,000"]);
    expect(rows).toContainEqual(["Section 80DD limit, severe disability", "₹1,25,000"]);
    expect(rows).toContainEqual(["Section 80DDB limit for a senior patient", "₹1,00,000"]);
    expect(rows).toContainEqual(["Section 80G: at most this share of income", "10.00%"]);
    expect(rows).toContainEqual(["NPS 80CCD(1B) limit", "₹50,000"]);
    expect(rows).toContainEqual(["Savings interest limit (80TTA)", "₹10,000"]);
    expect(rows).toContainEqual(["Deposit interest limit from 60 (80TTB)", "₹50,000"]);
    expect(ruleRows("tax", { cap80c: "150000.00" })).toContainEqual(["NPS 80CCD(1B) limit", "None set: no deduction"]);
    // A limit left out is allowed (no deduction); a malformed one is not.
    expect(validateRule("tax", { cap80c: "150000.00" })).not.toHaveProperty("capNps");
    expect(validateRule("tax", { capNps: "50,000" })).toHaveProperty("capNps", "Enter rupees, like 21000.00.");
  });

  it("shows the cheap-loan perquisite, its benchmark rate optional (Z-25c, D-17 (7))", () => {
    expect(familyTitle("loan_perquisite")).toBe("Perquisite on loans");
    // Z-25d added the medical switch.
    expect(ruleRows("loan_perquisite", { threshold: "200000.00", medicalExempt: true })).toEqual([
      ["No perquisite while the loans in all are at most", "₹2,00,000"],
      ["Benchmark rate (SBI's on 1 April)", "None set: no perquisite valued"],
      ["Medical-treatment loans exempt but on the insured part", "Yes"],
    ]);
    expect(ruleRows("loan_perquisite", { threshold: "200000.00", benchmarkPercent: "11.00" })).toContainEqual([
      "Benchmark rate (SBI's on 1 April)", "11.00%"]);
    expect(validateRule("loan_perquisite", { threshold: "200000.00", benchmarkPercent: "eleven" })).toHaveProperty("benchmarkPercent");
  });

  it("shows the yearly rent above which Form 124 asks for the landlord's PAN, optional (Z-21e)", () => {
    expect(ruleRows("tax", { cap80c: "150000.00", landlordPanAbove: "100000.00" })).toContainEqual([
      "Landlord's PAN asked above this yearly rent (Form 124)", "₹1,00,000"]);
    expect(ruleRows("tax", { cap80c: "150000.00" })).toContainEqual([
      "Landlord's PAN asked above this yearly rent (Form 124)", "None set: asked at any rent"]);
    expect(validateRule("tax", { landlordPanAbove: "1 lakh" })).toHaveProperty("landlordPanAbove", "Enter rupees, like 21000.00.");
  });

  it("shows the PF rule's higher pension and deferred pension age, both optional (Z-21c)", () => {
    const pf = {
      ceiling: "25000.00", employeePercent: "12.00", employerPercent: "12.00", epsPercent: "8.33", edliPercent: "0.50",
      adminPercent: "0.50", adminMinimum: "500.00", govtEpsCeiling: "15000.00",
    };
    const rows = ruleRows("pf", { ...pf, higherPensionExtraPercent: "1.16", deferredPensionAge: 60 });
    expect(rows).toContainEqual(["Higher pension: further employer EPS above the government limit", "1.16%"]);
    expect(rows).toContainEqual(["Deferred pension: EPS to the age of", "60"]);
    expect(ruleRows("pf", pf)).toContainEqual(["Deferred pension: EPS to the age of", "None set: not offered"]);
    expect(ruleRows("pf", pf)).toContainEqual(["Higher pension: further employer EPS above the government limit", "None set: not offered"]);
    expect(validateRule("pf", pf)).toEqual({});
    expect(validateRule("pf", { ...pf, deferredPensionAge: 80 })).toEqual({ deferredPensionAge: "Enter a whole number from 50 to 70." });
  });

  it("shows the ESI low daily wage, or none when an older version lacks it (Z-21b)", () => {
    expect(ruleRows("esi", { ...esi, lowDailyWage: "176.00" })).toContainEqual(["No employee share up to a daily wage of", "₹176"]);
    expect(ruleRows("esi", esi)).toContainEqual(["No employee share up to a daily wage of", "None set: no exemption"]);
    expect(validateRule("esi", esi)).toEqual({});
  });

  it("checks a rule before it is sent", () => {
    expect(validateRule("esi", esi)).toEqual({});
    expect(validateRule("esi", { ...esi, ceiling: "21,000" })).toEqual({ ceiling: "Enter rupees, like 21000.00." });
    expect(validateRule("esi", { ...esi, employeePercent: "100.5" })).toEqual({
      employeePercent: "Enter a percentage from 0 to 100, like 0.75.",
    });
    expect(
      validateRule("pt:KA", {
        halfYearly: false,
        bands: [
          { above: "25000.00", tax: "200.00" },
          { above: "100.00", tax: "1.00" },
        ],
        exemptAge: 0,
        exempt: [],
      }),
    ).toEqual({ "bands.1.above": "Each band starts above the one before." });
    expect(validateRule("lwf:MH", { months: [], employee: "25.00", employer: "75.00" })).toEqual({
      months: "Choose at least one month.",
    });
    expect(validateRule("gratuity", { daysPerYear: 15, divisor: 0, minYears: 5, fixedTermMinYears: 1, ceiling: "2000000.00", taxFreeCap: "2000000.00" })).toEqual({
      divisor: "Enter a whole number from 1 to 31.",
    });
  });

  it("has a field for every value of every family", () => {
    for (const kind of Object.keys(SPECS)) expect(SPECS[kind as keyof typeof SPECS].fields.length).toBeGreaterThan(0);
  });
});

// Z-27a (owner decisions D-14 (2) and D-10): the settlement's legal due dates are a family too.
describe("the settlement family", () => {
  const rule = { wageDueWorkingDays: 2, dueFrom: "lwd", gratuityDueDays: 30, lettersDueDays: 10 };
  it("shows the due dates in words", () => {
    expect(familyTitle("settlement")).toBe("Full and final settlement due dates");
    expect(ruleRows("settlement", rule)).toEqual([
      ["Wages paid within (working days)", "2"],
      ["Counted from", "The last working day"],
      ["Gratuity paid within (days)", "30"],
      ["Service certificate and relieving letter within (days)", "10"],
    ]);
    expect(ruleRows("settlement", { ...rule, dueFrom: "acceptance" })[1]).toEqual(["Counted from", "The resignation's acceptance"]);
  });
  it("checks the form", () => {
    expect(validateRule("settlement", rule)).toEqual({});
    expect(validateRule("settlement", { ...rule, dueFrom: "whenever", wageDueWorkingDays: 31 })).toEqual({
      wageDueWorkingDays: "Enter a whole number from 0 to 30.",
      dueFrom: "Choose one.",
    });
  });
});

// Z-27c (owner decisions D-14 and D-10): the settlement's statutory heads are a family too.
describe("the exit compensation family", () => {
  const rule = {
    retrenchmentDaysPerYear: 15,
    retrenchmentDivisor: 26,
    retrenchmentMinYears: 1,
    partYearMonths: 6,
    reskillingDays: 15,
    retrenchmentTaxFree: "500000.00",
    telanganaDaysPerYear: 15,
    telanganaMinYears: 1,
    telanganaWithGratuity: false,
    bonusMinEmployees: 20,
    bonusMinDays: 30,
  };
  it("shows the heads in words", () => {
    expect(familyTitle("exit_compensation")).toBe("Retrenchment, Telangana compensation and bonus at exit");
    expect(ruleRows("exit_compensation", rule)).toEqual([
      ["Retrenchment: days' average pay a year", "15"],
      ["Retrenchment: a day's pay is the monthly pay ÷", "26"],
      ["Retrenchment: minimum years of service", "1"],
      ["A part of a year counts above (months)", "6"],
      ["Re-skilling fund: days' wages", "15"],
      ["Retrenchment compensation tax-free up to", "₹5,00,000"],
      ["Telangana: days' average wages a year", "15"],
      ["Telangana: minimum years of service", "1"],
      ["Telangana compensation paid with gratuity", "No"],
      ["Statutory bonus: persons employed at least", "20"],
      ["Statutory bonus: days worked in the year at least", "30"],
    ]);
  });
  it("checks the form", () => {
    expect(validateRule("exit_compensation", rule)).toEqual({});
    expect(validateRule("exit_compensation", { ...rule, retrenchmentDivisor: 0, partYearMonths: 12 })).toEqual({
      retrenchmentDivisor: "Enter a whole number from 1 to 31.",
      partYearMonths: "Enter a whole number from 0 to 11.",
    });
  });
});
