// The overtime report (Z-32g1; owner decision D-22b (5)): HR sees the month's counted overtime, per
// person and week, with how each week was counted. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { OvertimeReport } from "./overtime";

const month = (m: string, data: unknown[]) => ({ month: m, weeklyLimitMinutes: 2880, data });
const asha = {
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  minutes: 270,
  eligible: true,
  payableMinutes: 30,
  approval: { minutes: 30, approvedBy: "Meena M", approvedAt: "2026-12-01T05:00:00Z" },
  weeks: [
    { weekStart: "2026-11-02", workedMinutes: 2940, dailyExcessMinutes: 180, weeklyExcessMinutes: 60, minutes: 180 },
    { weekStart: "2026-11-09", workedMinutes: 500, dailyExcessMinutes: 20, weeklyExcessMinutes: 0, minutes: 30 },
  ],
};

describe("OvertimeReport", () => {
  it("lists each person's weeks with how they were counted, and moves between months", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      const m = new URLSearchParams(c.search).get("month");
      if (c.url === "/attendance/overtime") return [200, m === "2026-11" ? month("2026-11", [asha]) : month(m ?? "", [])];
      return [404, {}];
    });
    const { container } = render(<OvertimeReport api={api} today="2026-12-22" />);
    expect(await screen.findByText("None for December 2026.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    const table = await screen.findByRole("table", { name: "Overtime, November 2026" });
    expect(within(table).getByRole("row", { name: /Asha A.*Approved 30 m of 30 m payable, by Meena M.*4 h 30 m/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Week of 2 Nov 2026.*49 h.*3 h.*1 h.*3 h/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Week of 9 Nov 2026.*8 h 20 m.*20 m.*0 m.*30 m/ })).toBeTruthy();
    expect(screen.getByText(/beyond each day's state daily cap or beyond 48 h in the week, whichever is more/)).toBeTruthy();
    expect(screen.getByText(/Counted for everyone; paid only/)).toBeTruthy();
    expect(calls.map((c) => new URLSearchParams(c.search).get("month"))).toEqual(["2026-12", "2026-11"]);
    expect(await axeViolations(container)).toEqual([]);
  });
});
