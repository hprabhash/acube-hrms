// UX-C-030 (D-80 (7); Attendance.dc.html L2356): on a team row not checked in today, "Remind" tells
// the person in the app and by email, once a day; the row then shows "Reminded". Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamAttendance } from "./team-attendance";

const day = (over: Record<string, unknown>) => ({
  date: "2026-12-22", kind: "upcoming", punches: [], firstIn: null, lastOut: null, workedMinutes: 0, leave: null, holiday: null,
  correction: null, shift: null, marks: [], workFromHome: false, flag: null, ...over,
});
const row = (id: string, name: string, today: Record<string, unknown>) => ({
  employee: { id, employeeCode: `ATS-00000${id.slice(-1)}`, displayName: name },
  workedDays: 1, leaveDays: 0, workFromHomeDays: 0, lateDays: 0, earlyLeaveDays: 0, missedCheckOuts: 0, openFlags: 0, workedMinutes: 480, today: day(today),
});

describe("UX-C-030 check-in reminder", () => {
  it("reminds a report who has not checked in, once", async () => {
    let answer: { reminded: number; alreadyToday: number; notPending: number } = { reminded: 1, alreadyToday: 0, notPending: 0 };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/attendance/team/reminders") return [200, answer];
      return [200, { month: "2026-12", data: [row("e1", "Asha A", { kind: "worked", firstIn: "2026-12-22T03:52:00Z" }), row("e4", "Dev D", {}), row("e5", "Esha E", {})] }];
    });
    const user = userEvent.setup();
    const { container } = render(<TeamAttendance api={api} today="2026-12-22" timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "Your team today" });
    expect(within(within(table).getByRole("row", { name: /Asha A/ })).queryByRole("button", { name: /Remind/ })).toBeNull();
    await user.click(within(table).getByRole("button", { name: "Remind Dev D to check in" }));
    expect(await screen.findByRole("status", { name: "Reminder sent to Dev D" })).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ url: "/attendance/team/reminders", method: "POST", body: { employeeIds: ["e4"] } });
    expect(within(within(table).getByRole("row", { name: /Dev D/ })).getByText("Reminded")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: "Remind Dev D to check in" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    answer = { reminded: 0, alreadyToday: 1, notPending: 0 };
    await user.click(within(table).getByRole("button", { name: "Remind Esha E to check in" }));
    expect(await screen.findByRole("status", { name: "Already reminded today" })).toBeTruthy();
    expect(within(within(table).getByRole("row", { name: /Esha E/ })).getByText("Reminded")).toBeTruthy();
  });

  it("says so when the person needs no reminder now", async () => {
    const { api } = routedApi((c) =>
      c.url === "/attendance/team/reminders" ? [200, { reminded: 0, alreadyToday: 0, notPending: 1 }] : [200, { month: "2026-12", data: [row("e4", "Dev D", {})] }],
    );
    const user = userEvent.setup();
    render(<TeamAttendance api={api} today="2026-12-22" />);
    await user.click(await screen.findByRole("button", { name: "Remind Dev D to check in" }));
    expect(await screen.findByRole("status", { name: "No reminder needed" })).toBeTruthy();
  });
});
