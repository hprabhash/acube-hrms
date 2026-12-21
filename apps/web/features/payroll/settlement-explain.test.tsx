// Z-27g (owner decision D-14 (6)): every settlement line is explained: what the head is, in plain
// words, and how this amount was worked out (the API's basis), wherever the statement is shown.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { lineMeaning } from "./settlement-explain";
import { SettlementStatement } from "./settlement-parts";
import { settlementOf } from "./settlement-test-data";

const line = (code: string, kind: "earning" | "deduction" | "recovery" | "info", wage = false) =>
  ({ position: 1, code, label: code, kind, value: "1.00", wage, basis: "b" }) as Parameters<typeof lineMeaning>[0];

describe("lineMeaning", () => {
  it("names each head the settlement computes", () => {
    for (const code of [
      "LEAVE_ENCASHMENT", "LEAVE_ENC", "SICK_LEAVE_PAY", "NOTICE_PAY", "GRATUITY", "GRATUITY_REVIEW", "GRATUITY_INTEREST",
      "GRATUITY_NOT_COVERED", "RETRENCHMENT", "RETRENCHMENT_NOT_DUE", "RESKILLING_FUND", "STATUTORY_BONUS",
      "BONUS_WITHHELD", "SERVICE_COMPENSATION", "SERVICE_COMPENSATION_NOT_DUE", "CLAIMS", "TDS", "NOTICE_RECOVERY",
      "NOTICE_SHORTFALL", "RECEIVABLE_LOAN", "RECEIVABLE_NOTICE", "RECEIVABLE_DEFICIT", "RECEIVABLE_ADJUST",
      "FINAL_MONTH_PAID", "ARREARS", "LOAN", "ADV", "EPF", "ESI", "PT", "LWF",
    ]) {
      const kind = ["TDS", "EPF", "ESI", "PT", "LWF"].includes(code) ? "deduction" : "earning";
      expect(lineMeaning(line(code, kind)), code).not.toBe(lineMeaning(line("UNKNOWN_HEAD", kind)));
    }
    expect(lineMeaning(line("LEAVE_ENCASHMENT", "earning"))).toContain("earned leave");
    expect(lineMeaning(line("TDS", "deduction"))).toContain("Income tax");
  });

  it("falls back on the salary lines and on the line's kind", () => {
    expect(lineMeaning(line("BASIC", "earning", true))).toContain("final month");
    expect(lineMeaning(line("UNKNOWN_HEAD", "earning"))).toBe("Paid to you in this settlement.");
    expect(lineMeaning(line("UNKNOWN_HEAD", "deduction"))).toBe("Deducted from what is paid to you.");
    expect(lineMeaning(line("UNKNOWN_HEAD", "recovery"))).toBe("Recovered from what is due to you.");
    expect(lineMeaning(line("UNKNOWN_HEAD", "info"))).toBe("Shown for information; not counted in the net.");
  });
});

describe("SettlementStatement explains each line", () => {
  it("shows each line's working, and what the head is on request", async () => {
    const { container } = render(<SettlementStatement s={settlementOf()} />);
    // The working is shown everywhere, not only on payroll's page.
    expect(screen.getByText("Fixed gross 60000.00 ÷ 26 × 10 days of earned leave")).toBeTruthy();
    const about = screen.getByRole("button", { name: "What is Leave encashment?" });
    expect(about.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(about);
    expect(about.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(about.getAttribute("aria-controls")!)!;
    expect(within(panel).getByText(/earned leave/)).toBeTruthy();
    // Every counted line and note has one.
    expect(screen.getAllByRole("button", { name: /^What is / })).toHaveLength(7);
    expect(await axeViolations(container)).toEqual([]);
  });
});
