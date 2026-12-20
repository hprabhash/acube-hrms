// Late unpaid leave (Z-23b, PAY-005; owner decision D-16 (1)): leave approved or cancelled after a
// month was paid is charged (a negative earning) or refunded in a later run, one payslip line a month.
// Two months' lines share the code LOP_ADJ, so each must still be its own row.
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PayBreakdown } from "./run";

afterEach(() => vi.restoreAllMocks());

describe("late unpaid leave on the payslip", () => {
  it("shows each month's charge or refund as its own earning, a charge below zero", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <PayBreakdown
        items={[
          { code: "BASIC", name: "Basic", kind: "earning", value: "50000.00" },
          { code: "LOP_ADJ", name: "Unpaid leave charged for Sep 2026", kind: "earning", value: "-3225.81" },
          { code: "LOP_ADJ", name: "Unpaid leave refunded for Oct 2026", kind: "earning", value: "1612.90" },
        ]}
        gross="48387.09"
        deductions="0.00"
        net="48387.09"
        employer={[]}
        taxable="48387.09"
        projected="0.00"
      />,
    );
    const earnings = screen.getByRole("table", { name: "Earnings" });
    const charged = within(earnings).getByRole("row", { name: /Unpaid leave charged for Sep 2026/ });
    expect(charged.textContent).toContain("−₹3,225.81");
    expect(within(earnings).getByRole("row", { name: /Unpaid leave refunded for Oct 2026/ }).textContent).toContain("₹1,612.90");
    expect(error.mock.calls.flat().join(" ")).not.toMatch(/same key/);
  });
});
