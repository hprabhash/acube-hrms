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

  // D-77 (UX-C-030): the design's "Today" with its figures and one row a person, in the current month only.
  it("shows today: who is in, working from home, on leave or not checked in, with check-in and location", async () => {
    const day = (over: Record<string, unknown>) => ({
      date: "2026-12-22", kind: "upcoming", punches: [], firstIn: null, lastOut: null, workedMinutes: 0, leave: null, holiday: null,
      correction: null, shift: null, marks: [], workFromHome: false, flag: null, ...over,
    });
    const punchIn = { id: "p1", punchedAt: "2026-12-22T03:52:00Z", direction: "in", source: "web", location: "inside", distanceMetres: 12 };
    const { api } = routedApi((c) =>
      c.search === "?month=2026-12"
        ? [200, { month: "2026-12", data: [
            row("e1", "Asha A", { today: day({ kind: "worked", punches: [punchIn], firstIn: punchIn.punchedAt, marks: ["late"] }) }),
            row("e2", "Bala B", { today: day({ kind: "worked", workFromHome: true }) }),
            row("e3", "Chitra C", { today: day({ kind: "leave", leave: "Casual leave" }) }),
            row("e4", "Dev D", { today: day({}) }),
          ] }]
        : [200, { month: "2026-11", data: [row("e1", "Asha A")] }],
    );
    const user = userEvent.setup();
    const { container } = render(<TeamAttendance api={api} today="2026-12-22" timeZone="Asia/Kolkata" />);
    const card = await screen.findByRole("region", { name: "Today" });
    const figures = within(card).getByRole("list", { name: "Today in figures" });
    expect(figures.textContent).toMatch(/Present1.*Working from home1.*On leave1.*Not checked in1/);
    const table = within(card).getByRole("table", { name: "Your team today" });
    expect(within(table).getByRole("row", { name: /Asha A/ }).textContent).toMatch(/Present.*Late.*09:22.*In the office/);
    expect(within(table).getByRole("row", { name: /Bala B/ }).textContent).toMatch(/Working from home/);
    expect(within(table).getByRole("row", { name: /Chitra C/ }).textContent).toMatch(/Casual leave/);
    expect(within(table).getByRole("row", { name: /Dev D/ }).textContent).toMatch(/Not checked in/);
    await user.click(within(card).getByRole("radio", { name: "Away or late" }));
    expect(within(table).queryByRole("row", { name: /Bala B/ })).toBeNull();
    expect(within(table).getAllByRole("row").slice(1).map((r) => r.querySelector("th")?.textContent)).toEqual([
      expect.stringMatching(/Asha A/), expect.stringMatching(/Chitra C/), expect.stringMatching(/Dev D/),
    ]);
    await user.type(within(card).getByRole("searchbox", { name: "Search people" }), "dev");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    await screen.findByRole("table", { name: "Team attendance, November 2026" });
    expect(screen.queryByRole("region", { name: "Today" })).toBeNull();
  });
});

