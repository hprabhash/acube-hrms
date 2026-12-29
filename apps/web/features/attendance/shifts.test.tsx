// Shifts & rules and an employee's shift (IMP-147, ATT-004; BR-ATT-001 provisional defaults).
// Fictional data.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { areas } from "@/features/policy-settings/test-fixtures";
import { EmployeeAttendance } from "./employee-attendance";
import { EmployeeShift, ShiftsAndRules } from "./shifts";

const SRC = "Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17, KA Shops and Establishments Act";
const rules = [
  { stateCode: "IN-KA", name: "Karnataka", dailyCapMinutes: 540, nightStart: "19:00", nightEnd: "06:00", source: SRC },
  { stateCode: "IN-TN", name: "Tamil Nadu", dailyCapMinutes: 480, nightStart: "20:00", nightEnd: "06:00", source: SRC },
  { stateCode: "*", name: "State not set", dailyCapMinutes: 480, nightStart: "19:00", nightEnd: "07:00", source: SRC },
];
const general = {
  id: "s1",
  name: "General",
  kind: "fixed",
  startTime: "09:00",
  endTime: "18:00",
  breakMinutes: 60,
  weekdays: [1, 2, 3, 4, 5],
  coreStart: null,
  coreEnd: null,
  netMinutes: 480,
  crossesMidnight: false,
  active: true,
  source: "Provisional default (BR-ATT-001)",
  branches: [{ id: "b1", name: "Chennai head office" }],
  version: '"1"',
};
const us = { ...general, id: "s2", name: "US support", startTime: "18:30", endTime: "03:30", crossesMidnight: true, source: null, branches: [], version: '"2"' };
const settings = (items: string[] = [], confirmedBy: string | null = null) => ({
  graceMinutes: 15,
  halfDayMinutes: 270,
  absentFlagEnabled: true,
  earlyLeaveMinutes: 15,
  missedCheckOutFlagDays: 3,
  correctionDays: 60,
  flagReviewDay: 1,
  overtimeWeeklyMinutes: 2880,
  overtimeRatePercent: 200,
  overtimeDayDivisor: 26,
  overtimeDailyMinutes: 480,
  source: "Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)",
  safeguards: {
    items,
    complete: items.length === 8 && confirmedBy !== null,
    confirmedAt: confirmedBy ? "2026-12-15T05:00:00Z" : null,
    confirmedBy,
    rule: "Women may work in the state's night hours only with their written consent and these safeguards in place (OSH Code s.43). Recorded, not judged.",
  },
  rules,
  version: '"3"',
});

function server(opts: { onWrite?: (c: Call) => Reply | undefined } = {}) {
  let shifts = [general, us];
  let st = settings();
  return routedApi((c) => {
    const special = opts.onWrite?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/shifts") return [200, { data: shifts, rules }];
    if (c.method === "GET" && c.url === "/attendance-settings") return [200, st];
    if (c.method === "GET" && c.url === "/attendance/geofences") return [200, { data: [] }];
    if (c.method === "GET" && c.url === "/attendance/devices") return [200, { devicesEnabled: false, data: [] }];
    if (c.method === "GET" && c.url === "/branches") return [200, { data: [{ id: "b1", code: "HO", name: "Chennai head office", city: "Chennai", state: "Tamil Nadu", stateCode: "IN-TN", defaultShiftId: "s1", status: "active", version: '"4"' }], page: { nextCursor: null } }];
    if (c.method === "POST" && c.url === "/shifts") {
      const s = { ...general, ...(c.body as object), id: "s3", source: null, branches: [], version: '"9"' };
      shifts = [...shifts, s];
      return [201, s];
    }
    if (c.method === "PUT" && c.url === "/attendance-settings/night-safeguards") {
      st = settings((c.body as { items: string[] }).items, "Hema HR");
      return [200, st];
    }
    if (c.method === "PUT" && c.url === "/attendance-settings") {
      st = { ...st, ...(c.body as object) };
      return [200, st];
    }
    if (c.method === "GET" && c.url === "/policy-settings") return [200, { data: [] }];
    return [500];
  });
}

describe("ShiftsAndRules", () => {
  it("lists the shifts, the rules, the state limits with sources and the safeguards", async () => {
    const { api } = server();
    const { container } = render(<ShiftsAndRules api={api} canManage={false} />);
    const shifts = await screen.findByRole("region", { name: "Shifts" });
    expect(within(shifts).getByText("General")).toBeTruthy();
    expect(within(shifts).getAllByText(/Mon–Fri · 60 min break/)).toHaveLength(2);
    expect(within(shifts).getByText("09:00–18:00")).toBeTruthy();
    expect(within(shifts).getByText("18:30–03:30 (next day)")).toBeTruthy();
    expect(within(shifts).getByText(/Chennai head office/)).toBeTruthy();
    expect(within(shifts).getByText(/Provisional default/)).toBeTruthy();
    const rulesCard = screen.getByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Late mark")).toBeTruthy();
    expect(within(rulesCard).getByText(/After a 15-minute grace · recorded only/)).toBeTruthy();
    // IMP-157 (owner decision 2026-12-16 item 3): flags for HR, never automatic.
    expect(within(rulesCard).getByText("Half day")).toBeTruthy();
    expect(within(rulesCard).getByText("Under 4 h 30 m worked · flagged for HR")).toBeTruthy();
    expect(within(rulesCard).getByText("Absent?")).toBeTruthy();
    expect(within(rulesCard).getByText("No check-in and no leave · flagged for HR to confirm as loss of pay")).toBeTruthy();
    expect(within(rulesCard).getByText(/Source: Default set on 16 Dec 2026/)).toBeTruthy();
    expect(within(rulesCard).getByText(/^Not used$/)).toBeTruthy();
    expect(within(rulesCard).getByText(/Requested and approved like leave · counts as present/)).toBeTruthy();
    expect(within(rulesCard).queryByRole("button", { name: /Change/ })).toBeNull();
    const limits = screen.getByRole("table", { name: /State limits/ });
    expect(within(limits).getByRole("row", { name: /Karnataka 9h 00m 19:00–06:00/ })).toBeTruthy();
    expect(within(limits).getByRole("row", { name: /State not set 8h 00m 19:00–07:00/ })).toBeTruthy();
    expect(within(limits).getAllByText("Provisional default: KA Shops and Establishments Act").length).toBe(3);
    const guards = screen.getByRole("region", { name: "Night-work safeguards" });
    expect(within(guards).getByText(/Not complete/)).toBeTruthy();
    expect(within(guards).getByText(/OSH Code s\.43/)).toBeTruthy();
    // Read-only: no controls.
    expect(screen.queryByRole("button", { name: /Add shift/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit General/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Confirm safeguards/ })).toBeNull();
    expect(within(guards).getByRole("checkbox", { name: "Transport to and from home" })).toHaveProperty("disabled", true);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("does not read the branches without the structure view, and says where each shift is used (Codex IMP-147)", async () => {
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage canSeeBranches={false} />);
    await screen.findByRole("region", { name: "Shifts" });
    expect(screen.queryByRole("region", { name: "Branch shifts" })).toBeNull();
    expect(screen.getByText(/Each shift names the branches it is the default for/)).toBeTruthy();
    expect(calls.some((c) => c.url === "/branches")).toBe(false);
  });

  it("shows a failed branch list with a retry, not nothing", async () => {
    const { api } = server({ onWrite: (c) => (c.method === "GET" && c.url === "/branches" ? [500] : undefined) });
    render(<ShiftsAndRules api={api} canManage canSeeBranches />);
    const region = await screen.findByRole("region", { name: "Branch shifts" });
    expect(await within(region).findByRole("button", { name: /Try again/ })).toBeTruthy();
  });

  it("adds a shift, and shows the spread-over refusal on the end time", async () => {
    const user = userEvent.setup();
    let posted: unknown = null;
    const { api } = server({
      onWrite: (c) => {
        if (c.method === "POST" && c.url === "/shifts" && (c.body as { name: string }).name === "Too long")
          return [422, { type: "/problems/validation-failed", title: "Some fields need attention", status: 422, code: "validation_failed", errors: [{ pointer: "/endTime", code: "spread_over", message: "A shift may span at most 12 hours." }] }];
        if (c.method === "POST" && c.url === "/shifts") posted = c.body;
        return undefined;
      },
    });
    render(<ShiftsAndRules api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add shift" }));
    const dialog = await screen.findByRole("dialog", { name: "Add shift" });
    await user.type(within(dialog).getByLabelText("Name"), "Too long");
    await user.type(within(dialog).getByLabelText("Start"), "08:00");
    await user.type(within(dialog).getByLabelText("End"), "21:00");
    await user.click(within(dialog).getByRole("button", { name: "Add shift" }));
    expect(await within(dialog).findByText(/at most 12 hours from start to end/)).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.type(within(dialog).getByLabelText("Name"), "Early");
    await user.click(within(dialog).getByRole("button", { name: "Add shift" }));
    expect(await screen.findByText("Early")).toBeTruthy();
    expect(posted).toMatchObject({ name: "Early", kind: "fixed", startTime: "08:00", endTime: "21:00", weekdays: [1, 2, 3, 4, 5] });
  });

  it("confirms the safeguards checked", async () => {
    const user = userEvent.setup();
    let put: unknown = null;
    const { api } = server({
      onWrite: (c) => {
        if (c.method === "PUT" && c.url === "/attendance-settings/night-safeguards") put = c.body;
        return undefined;
      },
    });
    render(<ShiftsAndRules api={api} canManage />);
    const guards = await screen.findByRole("region", { name: "Night-work safeguards" });
    await user.click(within(guards).getByRole("checkbox", { name: "Transport to and from home" }));
    await user.click(within(guards).getByRole("checkbox", { name: "GPS tracking of the transport" }));
    await user.click(within(guards).getByRole("button", { name: "Confirm safeguards" }));
    expect(await within(guards).findByText(/Confirmed by Hema HR/)).toBeTruthy();
    expect(put).toEqual({ items: ["transport", "gps"] });
  });

  it("changes the grace minutes", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Change grace" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the grace minutes" });
    await user.clear(within(dialog).getByLabelText("Grace minutes"));
    await user.type(within(dialog).getByLabelText("Grace minutes"), "10");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/After a 10-minute grace · recorded only/)).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings");
    expect(put?.body).toEqual({ graceMinutes: 10 });
    expect(put?.headers.get("If-Match")).toBe('"3"');
  });

  // Z-52b (KL-121): a rule change dated ahead, as the Effective-From header; the screen says when.
  it("dates a rule change ahead when the area takes it", async () => {
    const user = userEvent.setup();
    const { api, calls } = server({
      onWrite: (c) =>
        c.method === "GET" && c.url === "/policy-settings"
          ? [200, { data: [{ area: "attendance", title: "Attendance rules and shifts", lock: null, schedulable: true, closedThrough: "2026-11-30" }] }]
          : undefined,
    });
    render(<ShiftsAndRules api={api} canManage today="2026-12-23" />);
    await user.click(await screen.findByRole("button", { name: "Change grace" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the grace minutes" });
    await user.clear(within(dialog).getByLabelText("Grace minutes"));
    await user.type(within(dialog).getByLabelText("Grace minutes"), "10");
    await user.click(within(dialog).getByRole("radio", { name: "From a later day" }));
    fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2027-02-01" } });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toContain("The change applies from 1 Feb 2027");
    const put = calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings");
    expect(put?.headers.get("Effective-From")).toBe("2027-02-01");
    expect(put?.body).toEqual({ graceMinutes: 10 });
  });

  it("changes the half-day threshold in hours, and turns it off with 0 (IMP-157)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Change half day" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the half-day threshold" });
    const input = within(dialog).getByLabelText("Half day below (hours)");
    expect((input as HTMLInputElement).value).toBe("4.5");
    await user.clear(input);
    await user.type(input, "4.1");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(/0 to 12 hours, in quarter hours/)).toBeTruthy();
    await user.clear(input);
    await user.type(input, "5");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Under 5 h worked · flagged for HR")).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings");
    expect(put?.body).toEqual({ graceMinutes: 15, halfDayMinutes: 300 });
    await user.click(screen.getByRole("button", { name: "Change half day" }));
    const again = await screen.findByRole("dialog", { name: "Change the half-day threshold" });
    await user.clear(within(again).getByLabelText("Half day below (hours)"));
    await user.type(within(again).getByLabelText("Half day below (hours)"), "0");
    await user.click(within(again).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Off · no half-day flags")).toBeTruthy();
  });

  // Z-32a (owner decision D-22b (1), (2)): early leave is a mark only; a missed check-out prompts a
  // correction and is flagged for HR after the working days set.
  it("shows and changes the early-leave minutes and the missed check-out days", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Early leave")).toBeTruthy();
    expect(within(rulesCard).getByText("Checked out over 15 minutes before the shift ends · recorded only, never leave or pay")).toBeTruthy();
    expect(within(rulesCard).getByText("Missed check-out")).toBeTruthy();
    expect(within(rulesCard).getByText("A check-in without a check-out asks for a correction · flagged for HR after 3 working days")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change early leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the early-leave minutes" });
    await user.clear(within(dialog).getByLabelText("Early leave after (minutes before the end)"));
    await user.type(within(dialog).getByLabelText("Early leave after (minutes before the end)"), "300");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give 0 to 240 minutes.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Early leave after (minutes before the end)"));
    await user.type(within(dialog).getByLabelText("Early leave after (minutes before the end)"), "30");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText(/Checked out over 30 minutes/);
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings")?.body).toEqual({ graceMinutes: 15, earlyLeaveMinutes: 30 });
    await user.click(screen.getByRole("button", { name: "Change missed check-out" }));
    const days = await screen.findByRole("dialog", { name: "Change the missed check-out days" });
    await user.clear(within(days).getByLabelText("Flag for HR after (working days)"));
    await user.type(within(days).getByLabelText("Flag for HR after (working days)"), "5");
    await user.click(within(days).getByRole("button", { name: "Save" }));
    await screen.findByText(/flagged for HR after 5 working days/);
  });

  // KL-119 (owner decision D-22b (3); IMP-388): how far back a correction may go, 1 to 60 days.
  it("shows and changes how far back a correction may go", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Correction window")).toBeTruthy();
    expect(within(rulesCard).getByText("An employee may ask to correct a day up to 60 days back · never in a month whose payroll is approved")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change correction window" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the correction window" });
    const field = within(dialog).getByLabelText("Corrections go back at most (days)");
    await user.clear(field);
    await user.type(field, "90");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give 1 to 60 days.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "30");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText(/up to 30 days back/);
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings" && (c.body as { correctionDays?: number }).correctionDays !== undefined)?.body).toEqual({
      graceMinutes: 15,
      correctionDays: 30,
    });
  });

  it("shows and changes the monthly flag review reminder (Z-32e)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Flags review reminder")).toBeTruthy();
    expect(within(rulesCard).getByText("Attendance managers are reminded on day 1 of each month to decide last month's flags")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change flags review reminder" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the flags review reminder" });
    const field = within(dialog).getByLabelText("Remind on day of the month (0 turns it off)");
    await user.clear(field);
    await user.type(field, "29");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give a day from 1 to 28, or 0 to turn the reminder off.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "0");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Off · no monthly reminder to decide flags")).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings")?.body).toEqual({ graceMinutes: 15, flagReviewDay: 0 });
  });

  it("shows and changes the weekly overtime limit (Z-32g1)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Overtime")).toBeTruthy();
    expect(within(rulesCard).getByText("Counted beyond each day's state cap or beyond 48 h in a week, whichever is more · paid only when HR marks someone eligible")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change overtime" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the weekly overtime limit" });
    const field = within(dialog).getByLabelText("Overtime after (hours a week)");
    await user.clear(field);
    await user.type(field, "80");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give 10 to 72 hours.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "50");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/beyond 50 h in a week/)).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings")?.body).toEqual({ graceMinutes: 15, overtimeWeeklyMinutes: 3000 });
  });

  it("shows and changes the overtime pay rate (Z-32g3)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(within(rulesCard).getByText("Overtime pay")).toBeTruthy();
    expect(within(rulesCard).getByText("Approved overtime is paid at 200% of the hourly rate: the month's wages ÷ 26 days ÷ 8 h · provisional defaults for the adviser")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change overtime pay" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the overtime pay rate" });
    const rate = within(dialog).getByLabelText("Rate (% of the hourly rate)");
    await user.clear(rate);
    await user.type(rate, "500");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give 100 to 400 percent.")).toBeTruthy();
    await user.clear(rate);
    await user.type(rate, "150");
    const hours = within(dialog).getByLabelText("Normal daily hours");
    await user.clear(hours);
    await user.type(hours, "9");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/paid at 150% of the hourly rate: the month's wages ÷ 26 days ÷ 9 h/)).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings")?.body).toEqual({
      graceMinutes: 15,
      overtimeRatePercent: 150,
      overtimeDayDivisor: 26,
      overtimeDailyMinutes: 540,
    });
  });

  it("turns the Absent? flag off (IMP-157)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<ShiftsAndRules api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Change Absent?" }));
    const dialog = await screen.findByRole("dialog", { name: "Change the Absent? flag" });
    await user.selectOptions(within(dialog).getByLabelText("Absent? flags"), "off");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Off · days without a check-in are not flagged")).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/attendance-settings")?.body).toEqual({ graceMinutes: 15, absentFlagEnabled: false });
  });

  it("shows an org admin's lock and keeps the rules read-only (IMP-152)", async () => {
    const { api } = server({
      onWrite: (c) =>
        c.method === "GET" && c.url === "/policy-settings"
          ? [200, areas({ locked: true })]
          : undefined,
    });
    render(<ShiftsAndRules api={api} canManage />);
    const rulesCard = await screen.findByRole("region", { name: "Attendance rules" });
    expect(await within(rulesCard).findByText(/Locked by Pia Admin: Fixed for the audit/)).toBeTruthy();
    expect(within(rulesCard).queryByRole("button", { name: /Change/ })).toBeNull();
  });
});

const assignments = {
  data: [{ id: "a1", shift: { id: "s1", name: "General", kind: "fixed", startTime: "09:00", endTime: "18:00" }, effectiveFrom: "2026-11-01", effectiveTo: null, createdAt: "2026-11-01T05:00:00Z" }],
  current: { id: "s1", name: "General", kind: "fixed", startTime: "09:00", endTime: "18:00" },
  currentFrom: "assignment",
};

function employeeServer(opts: { onWrite?: (c: Call) => Reply | undefined } = {}) {
  let consent = { inForce: false, history: [] as { id: string; givenOn: string; revokedOn: string | null }[] };
  type Mark = { id: string; eligibleFrom: string; consentOn: string; endedOn: string | null; endReason: string | null };
  let eligibility = { inForce: false, history: [] as Mark[] };
  return routedApi((c) => {
    const special = opts.onWrite?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/employees/e1/shift-assignments") return [200, assignments];
    if (c.method === "GET" && c.url === "/employees/e1/night-consent") return [200, consent];
    if (c.method === "GET" && c.url === "/employees/e1/overtime-eligibility") return [200, eligibility];
    if (c.method === "GET" && c.url === "/employees/e1/rosters") return [200, { data: [] }];
    if (c.method === "POST" && c.url === "/employees/e1/overtime-eligibility") {
      const b = c.body as { action: string; date: string; consentOn?: string; reason?: string };
      eligibility =
        b.action === "mark"
          ? { inForce: true, history: [{ id: "o1", eligibleFrom: b.date, consentOn: b.consentOn ?? "", endedOn: null, endReason: null }] }
          : { inForce: false, history: eligibility.history.map((h) => ({ ...h, endedOn: b.date, endReason: b.reason ?? null })) };
      return [200, eligibility];
    }
    if (c.method === "GET" && c.url === "/shifts") return [200, { data: [general, us], rules }];
    if (c.method === "POST" && c.url === "/employees/e1/night-consent") {
      consent = { inForce: true, history: [{ id: "c1", givenOn: (c.body as { date: string }).date, revokedOn: null }] };
      return [200, consent];
    }
    return [500];
  });
}

describe("EmployeeShift", () => {
  it("shows today's shift, where it comes from, and the history", async () => {
    const { api } = employeeServer();
    const { container } = render(<EmployeeShift api={api} employeeId="e1" today="2026-12-16" canManage={false} />);
    const card = await screen.findByRole("region", { name: "Shift" });
    expect(within(card).getByText(/General · 09:00–18:00/)).toBeTruthy();
    expect(within(card).getByText(/Assigned to this person/)).toBeTruthy();
    expect(within(card).getByRole("row", { name: /General 1 Nov 2026 Open-ended/ })).toBeTruthy();
    expect(within(card).getByText(/Night-work consent: not recorded/)).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Change shift" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("explains the night-work refusal, and records consent", async () => {
    const user = userEvent.setup();
    const { api } = employeeServer({
      onWrite: (c) =>
        c.method === "POST" && c.url === "/employees/e1/shift-assignments"
          ? [409, { type: "/problems/conflict", title: "Night hours", status: 409, code: "night_safeguards_missing" }]
          : undefined,
    });
    render(<EmployeeShift api={api} employeeId="e1" today="2026-12-16" canManage />);
    await user.click(await screen.findByRole("button", { name: "Change shift" }));
    const dialog = await screen.findByRole("dialog", { name: "Change shift" });
    await user.selectOptions(within(dialog).getByLabelText("Shift"), "s2");
    await user.click(within(dialog).getByRole("button", { name: "Change shift" }));
    expect(await within(dialog).findByText(/night hours.*safeguards.*written consent/i)).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Record consent" }));
    const c = await screen.findByRole("dialog", { name: "Record night-work consent" });
    await user.click(within(c).getByRole("button", { name: "Record consent" }));
    expect(await screen.findByText(/Night-work consent: in force since 16 Dec 2026/)).toBeTruthy();
  });
});

describe("EmployeeShift overtime eligibility (Z-32g2)", () => {
  it("marks someone overtime-eligible with their written consent, and ends it", async () => {
    const user = userEvent.setup();
    const { api, calls } = employeeServer();
    render(<EmployeeShift api={api} employeeId="e1" today="2026-12-16" canManage />);
    const card = await screen.findByRole("region", { name: "Shift" });
    expect(await within(card).findByText("Overtime pay: not eligible")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Mark overtime-eligible" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark overtime-eligible" });
    expect(within(dialog).getByText(/Overtime is paid only with the employee's written consent and the manager's approval/)).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Written consent given on"));
    await user.type(within(dialog).getByLabelText("Written consent given on"), "2026-12-14");
    await user.click(within(dialog).getByRole("button", { name: "Mark eligible" }));
    expect(await within(card).findByText("Overtime pay: eligible since 16 Dec 2026, consent given 14 Dec 2026")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST" && c.url === "/employees/e1/overtime-eligibility")?.body).toEqual({
      action: "mark",
      date: "2026-12-16",
      consentOn: "2026-12-14",
    });
    await user.click(within(card).getByRole("button", { name: "End overtime eligibility" }));
    const end = await screen.findByRole("dialog", { name: "End overtime eligibility" });
    await user.type(within(end).getByLabelText("Reason"), "Consent withdrawn");
    await user.click(within(end).getByRole("button", { name: "End eligibility" }));
    expect(await within(card).findByText("Overtime pay: ended on 16 Dec 2026")).toBeTruthy();
  });

  it("shows the eligibility read-only without attendance.manage", async () => {
    const { api } = employeeServer();
    render(<EmployeeShift api={api} employeeId="e1" today="2026-12-16" canManage={false} />);
    const card = await screen.findByRole("region", { name: "Shift" });
    expect(await within(card).findByText("Overtime pay: not eligible")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Mark overtime-eligible" })).toBeNull();
  });
});

describe("EmployeeAttendance with the shift", () => {
  it("shows the shift card above the month, with Change shift for managers", async () => {
    const { api } = employeeServer({
      onWrite: (c) => (c.method === "GET" && c.url === "/employees/e1/attendance/days" ? [200, { data: [], lateDays: 0 }] : undefined),
    });
    render(<EmployeeAttendance api={api} employeeId="e1" today="2026-12-16" timeZone="Asia/Kolkata" canManage />);
    const card = await screen.findByRole("region", { name: "Shift" });
    expect(within(card).getByRole("button", { name: "Change shift" })).toBeTruthy();
  });
});