// IMP-163 (owner decisions 2026-12-16 items 7, 8): the pay cycle and template form's checks and
// words, written before the logic.
import { describe, expect, it } from "vitest";
import { afterCutoffKind, afterCutoffReference, cutoffWords, cycleErrors, ordinalDay, payDateWords, templateLine, type CycleDraft } from "./pay-cycle-logic";

const ok: CycleDraft = {
  templateBasicPercent: "50.00",
  templateHraPercent: "40.00",
  templateHraMetroPercent: "50.00",
  gratuityPercent: "4.81",
  maternityMedicalBonus: "3500.00",
};

describe("cycleErrors", () => {
  it("accepts the owner's defaults and a zero balance", () => {
    expect(cycleErrors(ok)).toEqual({});
    expect(cycleErrors({ ...ok, templateBasicPercent: "100", templateHraPercent: "0", templateHraMetroPercent: "0" })).toEqual({});
  });
  it("refuses a split that leaves Special allowance negative, on the HRA rate that does", () => {
    expect(Object.keys(cycleErrors({ ...ok, templateBasicPercent: "80" }))).toEqual(["templateHraPercent", "templateHraMetroPercent"]);
    expect(Object.keys(cycleErrors({ ...ok, templateBasicPercent: "60", templateHraMetroPercent: "70" }))).toEqual(["templateHraMetroPercent"]);
  });
  it("checks each percentage and the bonus", () => {
    expect(cycleErrors({ ...ok, templateBasicPercent: "0" }).templateBasicPercent).toMatch(/more than 0%/);
    expect(cycleErrors({ ...ok, templateHraPercent: "101" }).templateHraPercent).toMatch(/0 to 100/);
    expect(cycleErrors({ ...ok, gratuityPercent: "4.815" }).gratuityPercent).toMatch(/two decimal places/);
    expect(cycleErrors({ ...ok, maternityMedicalBonus: "-1" }).maternityMedicalBonus).toMatch(/rupees/);
    expect(cycleErrors({ ...ok, maternityMedicalBonus: "" }).maternityMedicalBonus).toMatch(/rupees/);
  });
});

describe("words", () => {
  it("says the template, the pay date rule and the cutoff", () => {
    expect(templateLine({ ...ok, hraMetro: true })).toBe("Basic 50% of monthly gross; HRA 50% of Basic (metro rate); Special allowance the balance.");
    expect(templateLine({ ...ok, hraMetro: false })).toBe("Basic 50% of monthly gross; HRA 40% of Basic; Special allowance the balance.");
    expect(payDateWords("last_working_day", 1)).toMatch(/last working day/);
    expect(payDateWords("fixed_day", 28)).toMatch(/^Day 28 of the month paid/);
    // D-16 (7), Z-23a: a weekly off or holiday moves it to the previous working day.
    expect(payDateWords("fixed_day", 28)).toBe("Day 28 of the month paid (its last day in a shorter month), or the working day before it when that day is a weekly off or a holiday.");
    expect(ordinalDay(25)).toBe("the 25th");
    expect(ordinalDay(1)).toBe("the 1st");
    expect(ordinalDay(22)).toBe("the 22nd");
    expect(ordinalDay(13)).toBe("the 13th");
    expect(cutoffWords(25)).toMatch(/after the 25th.*not moved to the next month/);
  });
  it("says what a late input is", () => {
    expect(afterCutoffKind("salary_revision")).toBe("Salary revision");
    expect(afterCutoffReference({ kind: "salary_revision", reference: "2026-11-01" })).toBe("From 1 Nov 2026");
    expect(afterCutoffReference({ kind: "unpaid_leave", reference: "2026-11-26/2026-11-27" })).toBe("26 Nov 2026 to 27 Nov 2026");
    expect(afterCutoffReference({ kind: "unpaid_leave", reference: "2026-11-26" })).toBe("26 Nov 2026");
    expect(afterCutoffReference({ kind: "claim", reference: "RC-2026-014" })).toBe("RC-2026-014");
  });
});
