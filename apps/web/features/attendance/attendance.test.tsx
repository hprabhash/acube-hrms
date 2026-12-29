// Attendance (06-01, 06-02; ATT): formatting, checking in and out, the month calendar and a
// day's punches, corrections with their refusals and cancel, HR's corrections list, and
// corrections in the approvals inbox.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "@/features/leave/approvals";
import { clock, daysBefore, type AttendanceDay, hours, monthName, shiftMonth } from "./attendance-client";
import { AttendanceCorrections } from "./corrections";
import { DayPanel, dayWords, MonthCalendar, MonthStats } from "./month-view";
import { MyAttendance } from "./my-attendance";

const TZ = "Asia/Kolkata";
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });
const punch = (id: string, at: string, direction: "in" | "out") => ({ id, punchedAt: at, direction, source: "web" });
const day = (date: string, over: Record<string, unknown> = {}) => ({
  date,
  kind: "upcoming",
  punches: [],
  firstIn: null,
  lastOut: null,
  workedMinutes: 0,
  leave: null,
  holiday: null,
  correction: null,
  shift: null,
  marks: [],
  workFromHome: false,
  flag: null,
  ...over,
});
// December 2026: the 1st (Tue) worked 09:00–18:30 IST; the 2nd no record; the 3rd a holiday;
// the 4th leave; the 5th and 6th weekly offs; the 7th has a pending correction; the rest upcoming.
function december() {
  return Array.from({ length: 31 }, (_, i) => {
    const d = `2026-12-${String(i + 1).padStart(2, "0")}`;
    if (i === 0)
      return day(d, {
        kind: "worked",
        punches: [punch("p1", "2026-12-01T03:30:00Z", "in"), punch("p2", "2026-12-01T13:00:00Z", "out")],
        firstIn: "2026-12-01T03:30:00Z",
        lastOut: "2026-12-01T13:00:00Z",
        workedMinutes: 570,
      });
    if (i === 1) return day(d, { kind: "no_record" });
    if (i === 2) return day(d, { kind: "holiday", holiday: "Founders' Day" });
    if (i === 3) return day(d, { kind: "leave", leave: "Casual leave" });
    if (i === 4 || i === 5) return day(d, { kind: "weekly_off" });
    if (i === 6) return day(d, { kind: "no_record", correction: "pending" });
    return day(d, { kind: i < 10 ? "no_record" : "upcoming" });
  });
}
const correction = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  workDate: "2026-12-07",
  checkIn: "09:00",
  checkOut: "18:00",
  reason: "Forgot to check in",
  status: "pending",
  approvalRequestId: "ap1",
  decisionComment: null,
  createdAt: "2026-12-08T05:00:00Z",
  ...over,
});

function attendanceApi(over: (c: Call) => [number, unknown?] | null = () => null, checkedIn = false) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/attendance/today")
      return [200, { date: "2026-12-10", checkedIn, punches: checkedIn ? [punch("t1", "2026-12-10T03:45:00Z", "in")] : [] }];
    if (c.url === "/me/attendance/days") return [200, { month: "2026-12", lateDays: 0, correctionDays: 60, data: december() }];
    if (c.url === "/me/attendance/corrections" && c.method === "GET") return [200, page([correction("c1"), correction("c2", { workDate: "2026-11-20", status: "rejected", decisionComment: "You were on leave" })])];
    return [500];
  });
}

describe("formatting", () => {
  it("writes times, hours and months as people read them", () => {
    expect(clock("2026-12-01T03:30:00Z", TZ)).toBe("09:00");
    expect(clock("2026-12-01T13:05:00Z", TZ)).toBe("18:35");
    expect(hours(570)).toBe("9h 30m");
    expect(hours(5)).toBe("5m");
    expect(hours(61)).toBe("1h 01m");
    expect(monthName("2026-12")).toBe("December 2026");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(daysBefore("2026-03-01", 1)).toBe("2026-02-28");
  });
});

describe("MyAttendance", () => {
  it("shows today, the month's facts and a day's punches, with no access problems", async () => {
    const { api } = attendanceApi();
    const user = userEvent.setup();
    const { container } = render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    expect(await screen.findByText(/You haven't checked in today/)).toBeTruthy();
    const stats = await screen.findByRole("list", { name: "This month" });
    // The export's figures (UX-C-025): Days present and Work from home; "No record" is an addition.
    expect(within(stats).getByText("Days present").nextSibling?.textContent).toBe("1");
    expect(within(stats).getByText("Work from home").nextSibling?.textContent).toBe("0");
    expect(within(stats).getByText("No record")).toBeTruthy();
    expect(within(stats).getByText("On leave").nextSibling?.textContent).toBe("1");
    expect(within(stats).getByText("Average day").nextSibling?.textContent).toBe("9h 30m");
    const days = screen.getByRole("list", { name: "Days of December 2026" });
    expect(within(days).getByRole("button", { name: /^Thursday, 3 December, Founders' Day/ })).toBeTruthy();
    expect(within(days).getByRole("button", { name: /^Monday, 7 December, No record.*correction pending/ })).toBeTruthy();
    await user.click(within(days).getByRole("button", { name: /Tuesday, 1 December/ }));
    const panel = screen.getByRole("region", { name: "Tuesday, 1 December" });
    expect(within(panel).getByRole("list", { name: "Punches" }).textContent).toContain("09:00");
    expect(within(panel).getByText("9h 30m")).toBeTruthy();
    expect(within(panel).getByText("09:00 – 18:30")).toBeTruthy();
    // UX-C-026: the rules the month is read against, from what the month carries.
    const rules = screen.getByRole("region", { name: "Attendance rules" });
    expect(within(rules).getByText("Up to 60 days back")).toBeTruthy();
    // UX-C-027: the export's legend wording, with Holiday and No record as additions.
    expect(screen.getByRole("list", { name: "Key" }).textContent).toBe("PresentLate or left earlyWFHLeaveHolidayNo record");
    expect(await axeViolations(container)).toEqual([]);
  });

  // D-77 (UX-C-026): the rules in force today, from the person's own month.
  it("lists the grace time, half-day and early-leave rules and the office radius in Attendance rules", async () => {
    const rules = { graceMinutes: 10, halfDayMinutes: 270, earlyLeaveMinutes: 0, geofenceRadiusMetres: 150 };
    const month = (r: unknown) => (c: Call): [number, unknown] | null =>
      c.url === "/me/attendance/days" ? [200, { month: "2026-12", lateDays: 0, correctionDays: 60, data: december(), rules: r }] : null;
    const { unmount } = render(<MyAttendance api={attendanceApi(month(rules)).api} today="2026-12-10" timeZone={TZ} />);
    const card = await screen.findByRole("region", { name: "Attendance rules" });
    const rows = Object.fromEntries(within(card).getAllByRole("term").map((t) => [t.textContent, t.nextElementSibling?.textContent]));
    expect(rows).toMatchObject({
      "Grace time": "10 minutes, then late",
      "Half day": "Under 4h 30m worked",
      "Early leave": "Not marked",
      "Office location": "Within 150 m of the office",
    });
    unmount();
    render(<MyAttendance api={attendanceApi(month({ ...rules, geofenceRadiusMetres: null, halfDayMinutes: 0, earlyLeaveMinutes: 15 })).api} today="2026-12-10" timeZone={TZ} />);
    const off = await screen.findByRole("region", { name: "Attendance rules" });
    const offRows = Object.fromEntries(within(off).getAllByRole("term").map((t) => [t.textContent, t.nextElementSibling?.textContent]));
    expect(offRows).toMatchObject({ "Half day": "Not flagged", "Early leave": "More than 15 minutes early", "Office location": "Not checked" });
  });

  it("checks in, then shows the new state", async () => {
    let inNow = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/me/attendance/punches") {
        inNow = true;
        return [201, punch("n1", "2026-12-10T03:47:00Z", "in")];
      }
      if (c.url === "/me/attendance/today") return [200, { date: "2026-12-10", checkedIn: inNow, punches: inNow ? [punch("n1", "2026-12-10T03:47:00Z", "in")] : [] }];
      if (c.url === "/me/attendance/days") return [200, { month: "2026-12", lateDays: 0, correctionDays: 60, data: december() }];
      if (c.url === "/me/attendance/corrections") return [200, page([])];
      return [500];
    });
    const user = userEvent.setup();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Check in" }));
    expect((await screen.findByRole("status", { name: "Checked in" })).textContent).toContain("Checked in at 09:17.");
    expect(await screen.findByRole("button", { name: "Check out" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ direction: "in" });
  });

  it("asks for a correction from a day, and places a refusal on its field", async () => {
    let pending = false;
    const { api, calls } = attendanceApi((c) => {
      if (c.url === "/me/attendance/corrections" && c.method === "POST") {
        if (!pending) {
          pending = true;
          return [409, { code: "correction_pending" }];
        }
        return [201, correction("c9", { workDate: "2026-12-02", checkIn: "09:15", checkOut: "18:15" })];
      }
      return null;
    });
    const user = userEvent.setup();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    const days = await screen.findByRole("list", { name: "Days of December 2026" });
    await user.click(within(days).getByRole("button", { name: /Wednesday, 2 December/ }));
    await user.click(within(screen.getByRole("region", { name: "Wednesday, 2 December" })).getByRole("button", { name: "Request correction" }));
    const dialog = await screen.findByRole("dialog", { name: "Request correction" });
    expect((within(dialog).getByLabelText("Day") as HTMLInputElement).value).toBe("2026-12-02");
    await user.clear(within(dialog).getByLabelText("Correct check-out"));
    await user.type(within(dialog).getByLabelText("Correct check-out"), "08:00");
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("Check-out comes after check-in.")).toBeTruthy();
    expect(within(dialog).getByText("Say what happened, for your approver.")).toBeTruthy();
    expect(within(dialog).getByText("Choose what needs fixing.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    // UX-C-029: the export's segmented "What needs fixing?"; the API has no field, so it leads the reason.
    await user.click(within(dialog).getByRole("radio", { name: "Missed check-in" }));
    await user.clear(within(dialog).getByLabelText("Correct check-in"));
    await user.type(within(dialog).getByLabelText("Correct check-in"), "09:15");
    await user.clear(within(dialog).getByLabelText("Correct check-out"));
    await user.type(within(dialog).getByLabelText("Correct check-out"), "18:15");
    await user.type(within(dialog).getByLabelText("Reason"), "Client visit");
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("A correction for this day is already waiting for a decision.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("status", { name: "Correction requested" })).textContent).toContain("Your correction for 2 Dec 2026 (09:15 – 18:15) is waiting for approval.");
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ workDate: "2026-12-02", checkIn: "09:15", checkOut: "18:15", reason: "Missed check-in: Client visit" });
  });

  // Z-32b (owner decision D-22b (3), (7)): a night shift's correction ends the next day; a day in
  // a month whose payroll is approved cannot be corrected.
  it("corrects a night shift across midnight and explains an approved payroll month", async () => {
    let closed = true;
    const { api, calls } = attendanceApi((c) => {
      if (c.url === "/me/attendance/corrections" && c.method === "POST") {
        if (closed) {
          closed = false;
          return [409, { code: "period_closed" }];
        }
        return [201, correction("c9", { workDate: "2026-12-02", checkIn: "22:00", checkOut: "06:00", checkOutNextDay: true })];
      }
      return null;
    });
    const user = userEvent.setup();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    const days = await screen.findByRole("list", { name: "Days of December 2026" });
    await user.click(within(days).getByRole("button", { name: /Wednesday, 2 December/ }));
    await user.click(within(screen.getByRole("region", { name: "Wednesday, 2 December" })).getByRole("button", { name: "Request correction" }));
    const dialog = await screen.findByRole("dialog", { name: "Request correction" });
    await user.clear(within(dialog).getByLabelText("Correct check-in"));
    await user.type(within(dialog).getByLabelText("Correct check-in"), "22:00");
    await user.clear(within(dialog).getByLabelText("Correct check-out"));
    await user.type(within(dialog).getByLabelText("Correct check-out"), "06:00");
    await user.type(within(dialog).getByLabelText("Reason"), "Night shift, phone died");
    await user.click(within(dialog).getByRole("radio", { name: "Missed check-out" }));
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("Check-out comes after check-in.")).toBeTruthy();
    await user.click(within(dialog).getByLabelText("Check-out is the next day (night shift)"));
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("The payroll for this month is approved, so its days can no longer be corrected.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("status", { name: "Correction requested" })).textContent).toContain("Your correction for 2 Dec 2026 (22:00 – 06:00 next day) is waiting for approval.");
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({
      workDate: "2026-12-02",
      checkIn: "22:00",
      checkOut: "06:00",
      checkOutNextDay: true,
      reason: "Missed check-out: Night shift, phone died",
    });
  });

  // KL-119 (owner decision D-22b (3); IMP-388): the company's correction window, not a fixed 60 days.
  it("offers a correction only within the company's window", async () => {
    const { api } = attendanceApi((c) => (c.url === "/me/attendance/days" ? [200, { month: "2026-12", lateDays: 0, correctionDays: 5, data: december() }] : null));
    const user = userEvent.setup();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    const days = await screen.findByRole("list", { name: "Days of December 2026" });
    await user.click(within(days).getByRole("button", { name: /Wednesday, 2 December/ }));
    const old = screen.getByRole("region", { name: "Wednesday, 2 December" });
    expect(within(old).queryByRole("button", { name: "Request correction" })).toBeNull();
    await user.click(within(days).getByRole("button", { name: /Tuesday, 8 December/ }));
    await user.click(within(screen.getByRole("region", { name: "Tuesday, 8 December" })).getByRole("button", { name: "Request correction" }));
    const dialog = await screen.findByRole("dialog", { name: "Request correction" });
    const date = within(dialog).getByLabelText(/^Day/);
    expect(date.getAttribute("min")).toBe("2026-12-05");
  });

  it("lists my corrections and cancels a pending one", async () => {
    const { api, calls } = attendanceApi((c) => (c.url === "/me/attendance/corrections/c1/cancel" ? [200, correction("c1", { status: "cancelled" })] : null));
    const user = userEvent.setup();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    const table = await screen.findByRole("table", { name: "My corrections" });
    expect(within(table).getByText("You were on leave")).toBeTruthy();
    expect(within(table).getAllByRole("button")).toHaveLength(1);
    await user.click(within(table).getByRole("button", { name: "Cancel the correction for 7 Dec 2026" }));
    expect((await screen.findByRole("status", { name: "Correction cancelled" })).textContent).toContain("Your correction for 7 Dec 2026 is cancelled.");
    expect(calls.some((c) => c.url === "/me/attendance/corrections/c1/cancel" && c.method === "POST")).toBe(true);
  });

  it("explains a missing employee record", async () => {
    const { api } = routedApi(() => [409, { code: "no_employee_record" }]);
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} />);
    expect((await screen.findAllByText(/not linked to an employee record/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
  });
});

describe("AttendanceCorrections", () => {
  it("lists corrections by status and shows more", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/attendance/corrections") return [500];
      if (c.search.includes("cursor=p2")) return [200, page([correction("c3", { employee: { id: "e3", employeeCode: "ATS-000003", displayName: "Meena K" } })])];
      return [200, page([correction("c1")], "p2")];
    });
    const user = userEvent.setup();
    const { container } = render(<AttendanceCorrections api={api} />);
    const table = await screen.findByRole("table", { name: "Corrections" });
    expect(within(table).getByRole("link", { name: "Asha A" }).getAttribute("href")).toBe("/hr/employees/e1");
    expect(calls[0]?.search).toContain("status=pending");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Meena K" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    // UX-C-033: search people and filter by type, over the rows loaded.
    await user.type(screen.getByRole("searchbox", { name: "Search people" }), "meena");
    expect(screen.queryByRole("link", { name: "Asha A" })).toBeNull();
    expect(screen.getByRole("link", { name: "Meena K" })).toBeTruthy();
    await user.clear(screen.getByRole("searchbox", { name: "Search people" }));
    // The type is picked in the Filter tool, where the branch is too (features/attendance/corrections-branch.test.tsx).
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: /Type/ })).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /^Missed check-in/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(await screen.findByText("No corrections match the search or filters.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Filter, 1 applied" }));
    await user.click(await screen.findByRole("menuitem", { name: "Clear filters" }));
    expect(await screen.findByRole("link", { name: "Asha A" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(calls.at(-1)?.search).not.toContain("status=");
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("Approvals inbox with corrections", () => {
  it("shows corrections under their own tab, and approves one", async () => {
    const approval = (id: string, requestType: string, subjectId: string) => ({
      id,
      requestType,
      subjectId,
      status: "pending",
      submittedAt: "2026-12-09T05:00:00Z",
      decidedAt: null,
      requestedBy: { id: "u1", displayName: "Arjun S" },
      steps: [{ id: `${id}-s1`, stepNumber: 1, status: "pending", approver: { id: "u2", displayName: "Asha A" }, decidedBy: null, decidedAt: null, comment: null }],
    });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([approval("ap1", "attendance.correction", "c1")])];
      if (c.url === "/attendance/corrections/c1") return [200, correction("c1", { employee: { id: "e2", employeeCode: "ATS-000002", displayName: "Arjun S" } })];
      if (c.url === "/approvals/requests/ap1/steps/ap1-s1/decision") return [200, approval("ap1", "attendance.correction", "c1")];
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone={TZ} />);
    // The inbox opens on the first tab with something waiting (UX-C-018).
    const tab = await screen.findByRole("button", { name: /Attendance corrections 1/ });
    expect(tab.getAttribute("aria-pressed")).toBe("true");
    await user.click(tab);
    expect(screen.getByText("Forgot to check in")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Approve Arjun S's correction for 7 Dec 2026" }));
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toContain("Approved Arjun S's correction for 7 Dec 2026.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ decision: "approve" });
  });
});

describe("dayWords", () => {
  it("says an approved work-from-home day is present from home (IMP-155, item 21)", () => {
    const home = day("2026-12-08", { kind: "worked", workFromHome: true }) as AttendanceDay;
    expect(dayWords(home, "2026-12-10")).toBe("Work from home");
    expect(dayWords({ ...home, workedMinutes: 480, lastOut: "2026-12-08T12:30:00Z" }, "2026-12-10")).toBe("Worked 8h 00m from home");
  });

  // Review CL-S9-1 #3: a check-in with no check-out reads as still checked in only today.
  it("names an open check-in on a past day as having no check-out", () => {
    const open = day("2026-12-08", { kind: "worked", punches: [punch("p9", "2026-12-08T03:30:00Z", "in")], firstIn: "2026-12-08T03:30:00Z" }) as AttendanceDay;
    expect(dayWords(open, "2026-12-10")).toBe("No check-out");
    expect(dayWords({ ...open, date: "2026-12-10" }, "2026-12-10")).toBe("Checked in");
  });
});

// IMP-147: the late mark on the calendar and in the day, the day's shift, and the month's late days.
describe("late marks and shifts", () => {
  const shift = { id: "s1", name: "General", startTime: "09:00", endTime: "18:00" };
  const late = day("2026-12-08", {
    kind: "worked",
    punches: [punch("p1", "2026-12-08T03:50:00Z", "in"), punch("p2", "2026-12-08T12:30:00Z", "out")],
    firstIn: "2026-12-08T03:50:00Z",
    lastOut: "2026-12-08T12:30:00Z",
    workedMinutes: 520,
    shift,
    marks: ["late", "over_daily_limit"],
  }) as AttendanceDay;
  it("marks a late day on the calendar, in words", () => {
    render(<MonthCalendar month="2026-12" days={[late]} selected={null} today="2026-12-16" timeZone="Asia/Kolkata" onSelect={() => {}} onMonth={() => {}} />);
    expect(screen.getByRole("button", { name: /Tuesday, 8 December.*Late/ })).toBeTruthy();
  });
  it("shows the day's shift and its marks", () => {
    render(<DayPanel day={late} today="2026-12-16" timeZone="Asia/Kolkata" />);
    expect(screen.getByText(/Late · Over the daily limit/)).toBeTruthy();
    expect(screen.getByText("Shift")).toBeTruthy();
    expect(screen.getByText("General · 09:00–18:00")).toBeTruthy();
  });
  it("counts the late days, recorded only", () => {
    render(<MonthStats days={[late, day("2026-12-09", { kind: "worked", workedMinutes: 480, marks: [] }) as AttendanceDay]} />);
    const stats = screen.getByRole("list", { name: "This month" });
    expect(within(stats).getByText("Late marks")).toBeTruthy();
    expect(within(stats).getByText("Recorded only, never leave or pay")).toBeTruthy();
  });
});

// D-75 (UX-C-023): Download report in the page header exports the month on screen, for holders
// of attendance.own_export only.
describe("MyAttendance export", () => {
  it("draws the page header with Download report, which exports the month on screen", async () => {
    const user = userEvent.setup();
    const { api, calls } = attendanceApi();
    const header = { title: "Attendance", description: "Your check-ins.", actions: <a href="/leave">Apply leave or WFH</a> };
    const { unmount } = render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} header={header} />);
    expect(screen.getByRole("heading", { level: 1, name: "Attendance" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download report" })).toBeNull();
    unmount();
    render(<MyAttendance api={api} today="2026-12-10" timeZone={TZ} header={header} canExport />);
    await screen.findByRole("list", { name: "Days of December 2026" });
    await user.click(screen.getByRole("button", { name: "Show November 2026" }));
    await screen.findByRole("list", { name: "Days of November 2026" });
    await user.click(screen.getByRole("button", { name: "Download report" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/me/attendance/exports")?.body).toEqual({ month: "2026-11" }));
  });
});
