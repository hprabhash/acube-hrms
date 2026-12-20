// The cheap-loan perquisite on the payslip (Z-25c, KL-105; owner decision D-17 (7)): in taxable pay
// and not paid, said in words when there is one; nothing extra without.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PayBreakdown } from "./run";

const props = {
  items: [{ code: "BASIC", name: "Basic", kind: "earning" as const, value: "105000.00" }],
  gross: "105000.00",
  deductions: "0.00",
  net: "105000.00",
  employer: [] as [string, string][],
  taxable: "107750.00",
  projected: "1300000.00",
};

describe("the loan perquisite on the payslip", () => {
  it("says the taxable pay includes it and it is not paid", () => {
    render(<PayBreakdown {...props} perquisite="2750.00" />);
    expect(screen.getByText(/includes ₹2,750 perquisite on loans from the company, taxed and not paid/)).toBeTruthy();
  });

  it("says nothing without one", () => {
    const { rerender } = render(<PayBreakdown {...props} perquisite="0.00" />);
    expect(screen.queryByText(/perquisite/)).toBeNull();
    rerender(<PayBreakdown {...props} />);
    expect(screen.queryByText(/perquisite/)).toBeNull();
  });
});
