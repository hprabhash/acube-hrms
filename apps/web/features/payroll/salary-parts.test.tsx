// Mid-month revisions on the payslip (Z-23e, PAY-005; owner decision D-16 (5)): a month paid from two
// salary revisions shows both parts, with their dates, paid days and salary. One part shows nothing
// extra.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";

import { PayBreakdown } from "./run";

const props = {
  items: [{ code: "BASIC", name: "Basic", kind: "earning" as const, value: "105000.00" }],
  gross: "105000.00",
  deductions: "0.00",
  net: "105000.00",
  employer: [] as [string, string][],
  taxable: "105000.00",
  projected: "0.00",
};

describe("salary parts on the payslip", () => {
  it("shows each revision's part of the month with its dates, days and salary", async () => {
    const { container } = render(
      <PayBreakdown
        {...props}
        parts={[
          { from: "2026-11-01", to: "2026-11-15", paidDays: 13, value: "43333.00" },
          { from: "2026-11-16", to: "2026-11-30", paidDays: 14.5, value: "61667.00" },
        ]}
      />,
    );
    const table = screen.getByRole("table", { name: "Salary in parts" });
    const rows = within(table).getAllByRole("row").map((r) => r.textContent);
    expect(rows).toEqual(["1 Nov 2026 to 15 Nov 2026 · 13 days paid₹43,333", "16 Nov 2026 to 30 Nov 2026 · 14.5 days paid₹61,667"]);
    expect(screen.getByText(/salary changed during the month/i)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows nothing extra for a month paid from one salary, or parts computed without their salary", () => {
    const { rerender } = render(<PayBreakdown {...props} parts={[{ from: "2026-11-01", to: "2026-11-30", paidDays: 30, value: "105000.00" }]} />);
    expect(screen.queryByRole("table", { name: "Salary in parts" })).toBeNull();
    rerender(
      <PayBreakdown
        {...props}
        parts={[
          { from: "2026-11-01", to: "2026-11-15", paidDays: 15, value: null },
          { from: "2026-11-16", to: "2026-11-30", paidDays: 15, value: null },
        ]}
      />,
    );
    const table = screen.getByRole("table", { name: "Salary in parts" });
    expect(within(table).getAllByRole("row")[0]!.textContent).toBe("1 Nov 2026 to 15 Nov 2026 · 15 days paid—");
  });
});
