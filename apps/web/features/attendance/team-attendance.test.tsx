// The team attendance view (Z-32c; owner decisions D-01, D-22b (8)): a manager's direct reports'
// month in counts, month by month. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamAttendance } from "./team-attendance";

const row = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  employee: { id, employeeCode: `ATS-00000${id.slice(-1)}`, displayName: name },
  workedDays: 15,
  leaveDays: 1,
  workFromHomeDays: 2,
  lateDays: 1,
  earlyLeaveDays: 0,
  missedCheckOuts: 1,
  openFlags: 2,
  workedMinutes: 8130,
  ...over,
});

describe("TeamAttendance", () => {
  it("lists each direct report's month and moves between months", async () => {
    const { api, calls } = routedApi((c) =>
      c.search === "?month=2026-12"
        ? [200, { month: "2026-12", data: [row("e1", "Asha A"), row("e2", "Ravi R", { openFlags: 0, missedCheckOuts: 0, lateDays: 0 })] }]
        : [200, { month: "2026-11", data: [] }],
    );
    const user = userEvent.setup();
    const { container } = render(<TeamAttendance api={api} today="2026-12-22" />);
    const table = await screen.findByRole("table", { name: "Team attendance, December 2026" });
    const asha = within(table).getByRole("row", { name: /Asha A/ });
    expect(within(asha).getByRole("link", { name: "Asha A" }).getAttribute("href")).toBe("/team/members/e1");
    expect(asha.textContent).toContain("135 h 30 m");
    expect(within(asha).getByText("2 for HR")).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Ravi R/ }).textContent).toContain("None");
    expect(screen.getByText(/Marks are recorded only/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    expect(await screen.findByText("None of your direct reports for November 2026.")).toBeTruthy();
    expect(calls.at(-1)?.search).toBe("?month=2026-11");
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    await screen.findByRole("table", { name: "Team attendance, December 2026" });
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
