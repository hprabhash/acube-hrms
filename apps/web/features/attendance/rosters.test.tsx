// Weekly rotating rosters (Z-32h; owner decision D-22b (6)): the rosters on an employee's Shift card,
// setting one with a grid of shift choices, the short-notice warning, and ending one. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Rosters } from "./rosters";

const general = { id: "s1", name: "General", startTime: "09:00", endTime: "18:00" };
const late = { id: "s2", name: "Late", startTime: "13:00", endTime: "21:00" };
const shifts = [
  { ...general, kind: "fixed", active: true },
  { ...late, kind: "fixed", active: true },
  { id: "s3", name: "Old", startTime: "08:00", endTime: "16:00", kind: "fixed", active: false },
] as never;

type Day = typeof general | null;
type R = { id: string; startsOn: string; endsOn: string | null; weeks: Day[][]; createdAt: string };

function server(initial: R[] = []) {
  let list = [...initial];
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/employees/e1/rosters") return [200, { data: list }];
    if (c.method === "POST" && c.url === "/employees/e1/rosters") {
      const b = c.body as { startsOn: string; weeks: (string | null)[][] };
      if (new Date(b.startsOn + "T00:00:00Z").getUTCDay() !== 1)
        return [422, { type: "/problems/validation", title: "Invalid", status: 422, errors: [{ pointer: "/startsOn", code: "not_monday" }] }];
      const r: R = {
        id: "r" + (list.length + 1),
        startsOn: b.startsOn,
        endsOn: null,
        weeks: b.weeks.map((w) => w.map((d) => (d === "s1" ? general : d === "s2" ? late : null))),
        createdAt: "2026-12-22T05:00:00Z",
      };
      list = [r, ...list];
      return [200, { roster: r, warnings: [{ code: "short_notice", message: "The roster starts in 13 days, with less than 21 days' notice." }] }];
    }
    if (c.method === "POST" && c.url === "/employees/e1/rosters/r9/end") {
      list = list.map((r) => (r.id === "r9" ? { ...r, endsOn: (c.body as { endsOn: string }).endsOn } : r));
      return [200, list.find((r) => r.id === "r9")];
    }
    return [404, {}];
  });
}

describe("Rosters", () => {
  it("sets a two-week roster from a grid, and shows the short-notice warning", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    const { container } = render(<Rosters api={api} employeeId="e1" today="2026-12-22" canManage shifts={shifts} />);
    expect(await screen.findByText("No roster: the shift assignment or the branch's shift applies.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Set a roster" }));
    const dialog = await screen.findByRole("dialog", { name: "Set a roster" });
    // Only active shifts are offered.
    expect(within(within(dialog).getByLabelText("Week 1, Monday")).queryByRole("option", { name: /Old/ })).toBeNull();
    await user.clear(within(dialog).getByLabelText("Starts on (a Monday)"));
    await user.type(within(dialog).getByLabelText("Starts on (a Monday)"), "2027-01-05");
    await user.selectOptions(within(dialog).getByLabelText("Weeks in the rotation"), "2");
    for (const d of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await user.selectOptions(within(dialog).getByLabelText(`Week 1, ${d}`), "s1");
    await user.selectOptions(within(dialog).getByLabelText("Week 2, Monday"), "s2");
    await user.click(within(dialog).getByRole("button", { name: "Set roster" }));
    expect(await within(dialog).findByText("A roster starts on a Monday.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Starts on (a Monday)"));
    await user.type(within(dialog).getByLabelText("Starts on (a Monday)"), "2027-01-04");
    await user.click(within(dialog).getByRole("button", { name: "Set roster" }));
    expect((await screen.findByRole("status", { name: "Roster set" })).textContent).toContain("Roster set. The roster starts in 13 days, with less than 21 days' notice.");
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({
      startsOn: "2027-01-04",
      weeks: [
        ["s1", "s1", "s1", "s1", "s1", null, null],
        ["s2", null, null, null, null, null, null],
      ],
    });
    const table = await screen.findByRole("table", { name: "Roster from 4 Jan 2027" });
    expect(within(table).getByRole("row", { name: /Week 1 General General General General General Rest Rest/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Week 2 Late Rest/ })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("ends the roster in force, and is read-only without attendance.manage", async () => {
    const user = userEvent.setup();
    const open: R = { id: "r9", startsOn: "2026-11-02", endsOn: null, weeks: [[general, general, general, general, general, null, null]], createdAt: "2026-11-01T05:00:00Z" };
    const { api } = server([open]);
    const { unmount } = render(<Rosters api={api} employeeId="e1" today="2026-12-22" canManage={false} shifts={[]} />);
    expect(await screen.findByText("From 2 Nov 2026 · 1 week · in force")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /roster/i })).toBeNull();
    unmount();
    render(<Rosters api={api} employeeId="e1" today="2026-12-22" canManage shifts={shifts} />);
    await user.click(await screen.findByRole("button", { name: "End the roster from 2 Nov 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "End the roster" });
    await user.clear(within(dialog).getByLabelText("Last day"));
    await user.type(within(dialog).getByLabelText("Last day"), "2026-12-31");
    await user.click(within(dialog).getByRole("button", { name: "End roster" }));
    expect(await screen.findByText("From 2 Nov 2026 · 1 week · until 31 Dec 2026")).toBeTruthy();
  });
});
