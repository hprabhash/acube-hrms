// Timesheet deadline and rules (IMP-161; IMP-160 API; owner decision 2026-12-16 item 15,
// BR-TIM-001; TIME-006, TIME-007): the deadline and the late and overdue flags, the daily note,
// Done % shown only when the company turns it on, the approver's reopening with a reason, and
// Timesheets › Settings, against the fake API.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { closedLine } from "@/features/policy-settings/policy-settings-logic";
import { MyTimesheet } from "./my-timesheet";
import { TimesheetWeeks } from "./timesheet-weeks";
import { TimesheetSettingsForm } from "./timesheet-settings";
import { daysNeedingNote, deadlineText, settingsErrors } from "./timesheets-client";

const TZ = "Asia/Kolkata";
const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const pos = { id: "p1", code: "POS", name: "POS Modernisation" };

const rules = (over: Record<string, unknown> = {}) => ({
  version: 1,
  deadlineAt: "2026-12-07T06:30:00Z",
  noteAboveHours: 9,
  donePercentEnabled: false,
  reopenEnabled: true,
  ...over,
});
const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  workDate: "2026-11-30",
  project: pos,
  client: kaveri,
  jiraRef: null,
  title: "Tender reconciliation",
  estimatedHours: 4,
  actualHours: 4.5,
  note: null,
  ...over,
});
const week = (over: Record<string, unknown> = {}) => ({
  id: "w1",
  employee: asha,
  weekStart: "2026-11-30",
  status: "draft",
  approvalRequestId: null,
  decisionComment: null,
  submittedAt: null,
  updatedAt: "2026-12-01T08:01:00Z",
  approver: "Karthik Raman",
  dailyLimitHours: 12,
  rules: rules(),
  late: null,
  overdue: false,
  reopened: null,
  canReopen: false,
  // Z-34a (D-23 (1), (3)): required since the withdraw and query unit.
  canWithdraw: false,
  queries: [],
  entries: [entry("x1")],
  ...over,
});
const page = (data: unknown[]) => ({ data, page: { limit: 25, nextCursor: null } });
const projects = { data: [{ project: pos, client: kaveri, from: "2026-11-30", to: "2026-12-06" }] };

function myApi(w: Record<string, unknown>, over: (c: Call) => [number, unknown?] | null = () => null) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/timesheets/2026-11-30" && c.method === "GET") return [200, week(w)];
    if (c.url === "/me/timesheets/2026-11-30/projects") return [200, projects];
    if (c.url === "/me/timesheets") return [200, page([])];
    return [500];
  });
}

describe("words", () => {
  it("says the deadline in the company's time zone", () => {
    expect(deadlineText("2026-12-07T06:30:00Z", TZ)).toBe("Mon 7 Dec, 12:00");
  });
  it("finds the days over the note threshold with no note on any entry", () => {
    const w = week({
      entries: [
        entry("a", { actualHours: 9.25 }),
        entry("b", { workDate: "2026-12-01", actualHours: 6 }),
        entry("c", { workDate: "2026-12-01", actualHours: 4, note: "Release night" }),
        entry("d", { workDate: "2026-12-02", actualHours: 9 }),
      ],
    });
    expect(daysNeedingNote(w as never)).toEqual(["2026-11-30"]);
    expect(daysNeedingNote({ ...w, rules: rules({ noteAboveHours: 12 }) } as never)).toEqual([]);
  });
  it("checks the settings as the API does", () => {
    const ok = {
      deadlineWeekday: "1",
      deadlineTime: "12:00",
      weekReminderEnabled: true,
      weekReminderWeekday: "5",
      weekReminderTime: "16:00",
      dueReminderEnabled: true,
      dueReminderWeekday: "1",
      dueReminderTime: "10:00",
      noteAboveHours: "9",
      reopenEnabled: true,
      donePercentEnabled: false,
    };
    expect(settingsErrors(ok)).toEqual({});
    expect(settingsErrors({ ...ok, deadlineTime: "12.00", noteAboveHours: "9.1" })).toEqual({
      deadlineTime: "Give a time as HH:MM, from 00:00 to 23:59.",
      noteAboveHours: "Give 1 to 12 hours in quarter hours (12 means never).",
    });
    expect(settingsErrors({ ...ok, dueReminderTime: "12:00" })).toEqual({ dueReminderTime: "Send this reminder before the deadline." });
    expect(settingsErrors({ ...ok, dueReminderEnabled: false, dueReminderTime: "12:00" })).toEqual({});
  });
  it("says a timesheet change applies from the next week", () => {
    expect(closedLine("2026-12-20", "timesheets")).toBe("Weeks up to 20 Dec 2026 have started: changes apply to weeks from 21 Dec 2026.");
  });
});

describe("MyTimesheet: deadline, note, Done % and reopening", () => {
  it("shows when the week is due, and marks it overdue", async () => {
    const { api } = myApi({ overdue: true });
    const { container } = render(<MyTimesheet api={api} today="2026-12-08" week="2026-11-30" timeZone={TZ} />);
    expect(await screen.findByText("Due Mon 7 Dec, 12:00")).toBeTruthy();
    expect(screen.getByText("Overdue")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks a week submitted late, and says why a reopened week came back", async () => {
    const { api } = myApi({
      late: true,
      reopened: { at: "2026-12-09T05:00:00Z", by: "Karthik Raman", reason: "Monday belongs to the Claims project" },
    });
    render(<MyTimesheet api={api} today="2026-12-09" week="2026-11-30" timeZone={TZ} />);
    expect(await screen.findByText("Submitted late")).toBeTruthy();
    expect((await screen.findByRole("note")).textContent).toContain("Reopened by Karthik Raman: Monday belongs to the Claims project.");
  });

  it("asks for a note on a day over the threshold before submitting, and sends none until one is added", async () => {
    const { api, calls } = myApi({ entries: [entry("x1", { actualHours: 9.5 })] });
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    expect(await screen.findByText("A day over 9 h needs a note on one of its entries: Mon 30 Nov.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Submit week" }));
    const dialog = screen.getByRole("alertdialog", { name: /Submit timesheet/ });
    await user.click(within(dialog).getByRole("button", { name: "Submit for approval" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("Add a note to an entry on Mon 30 Nov");
    expect(calls.some((c) => c.url.endsWith("/submit"))).toBe(false);
  });

  it("places the API's note refusal at submission", async () => {
    const { api } = myApi({}, (c) => (c.url.endsWith("/submit") ? [422, { errors: [{ pointer: "/entries", code: "note_required" }] }] : null));
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Submit week" }));
    const dialog = screen.getByRole("alertdialog", { name: /Submit timesheet/ });
    await user.click(within(dialog).getByRole("button", { name: "Submit for approval" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("A day over 9 h needs a note");
  });

  it("writes a note on an entry and shows it", async () => {
    const { api, calls } = myApi({ entries: [entry("x1", { note: "Cut-over night" })] }, (c) =>
      c.method === "PUT" ? [200, entry("x1", { note: "Cut-over night, with the vendor" })] : null,
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    expect(await screen.findByText("Cut-over night")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit “Tender reconciliation” on Mon 30 Nov" }));
    const dialog = screen.getByRole("dialog", { name: "Edit entry" });
    expect(within(dialog).queryByRole("radiogroup", { name: "Task completion" })).toBeNull();
    const note = within(dialog).getByLabelText("Note (optional)");
    await user.clear(note);
    await user.type(note, "Cut-over night, with the vendor");
    await user.click(within(dialog).getByRole("button", { name: "Save entry" }));
    await screen.findByRole("status");
    const body = calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>;
    expect(body.note).toBe("Cut-over night, with the vendor");
    expect("donePercent" in body).toBe(false);
  });

  it("shows Done % only when the company turns it on, and sends it", async () => {
    const { api, calls } = myApi({ rules: rules({ donePercentEnabled: true }), entries: [entry("x1", { donePercent: 60 })] }, (c) =>
      c.method === "PUT" ? [200, entry("x1", { donePercent: 75 })] : null,
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    // UX-C-005: the Done column shows the value with its bar.
    expect(await screen.findByRole("cell", { name: "60% complete" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit “Tender reconciliation” on Mon 30 Nov" }));
    const dialog = screen.getByRole("dialog", { name: "Edit entry" });
    // UX-C-013: Task completion is a segmented radio group; a saved value off the steps stays chosen.
    const group = within(dialog).getByRole("radiogroup", { name: "Task completion" });
    expect((within(group).getByRole("radio", { name: "60%" }) as HTMLInputElement).checked).toBe(true);
    await user.click(within(group).getByRole("radio", { name: "75%" }));
    await user.click(within(dialog).getByRole("button", { name: "Save entry" }));
    await screen.findByRole("status");
    expect((calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>).donePercent).toBe(75);
  });
});

describe("TimesheetWeeks: late weeks and reopening", () => {
  const summary = (over: Record<string, unknown> = {}) => ({
    id: "w1",
    employee: asha,
    weekStart: "2026-11-30",
    status: "approved",
    actualHours: 41.5,
    estimatedHours: 40,
    entryCount: 9,
    submittedAt: "2026-12-07T07:00:00Z",
    late: true,
    overdue: false,
    ...over,
  });

  it("lists the team's weeks with their flags, and the approver reopens one with a reason", async () => {
    let reopened = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/timesheets") return [200, page([summary(), summary({ id: "w2", weekStart: "2026-12-07", status: "draft", late: null, overdue: true })])];
      if (c.url === "/timesheets/w1" && c.method === "GET") return [200, week({ status: "approved", approvalRequestId: "a1", late: true, canReopen: !reopened })];
      if (c.url === "/timesheets/weeks/w1/reopen") {
        reopened = true;
        return [200, week({ status: "draft", late: true, reopened: { at: "2026-12-09T05:00:00Z", by: "Karthik Raman", reason: "Split Monday by project" } })];
      }
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<TimesheetWeeks api={api} team />);
    const table = await screen.findByRole("table", { name: "Timesheet weeks" });
    expect(calls[0]?.search).toContain("team=true");
    expect(within(table).getByRole("row", { name: /30 Nov – 6 Dec 2026.*Submitted late.*Approved/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /7 – 13 Dec 2026.*Overdue.*Draft/ })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(table).getByRole("button", { name: "View Asha A's week of 30 Nov – 6 Dec 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Asha A's timesheet, 30 Nov – 6 Dec 2026" });
    expect(await within(dialog).findByText("Tender reconciliation")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Reopen week" }));
    expect(within(dialog).getByText("Give a reason of 3 to 500 characters.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason for reopening"), "Split Monday by project");
    await user.click(within(dialog).getByRole("button", { name: "Reopen week" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Week reopened" })).textContent).toContain("Reopened Asha A's week of 30 Nov – 6 Dec 2026. Asha A can correct it and submit it again.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ reason: "Split Monday by project" });
  });

  it("offers no reopening to someone who is not the week's approver", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/timesheets") return [200, page([summary()])];
      if (c.url === "/timesheets/w1") return [200, week({ status: "approved", approvalRequestId: "a1", canReopen: false })];
      return [500];
    });
    const user = userEvent.setup();
    render(<TimesheetWeeks api={api} />);
    await user.click(await screen.findByRole("button", { name: "View Asha A's week of 30 Nov – 6 Dec 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Asha A's timesheet, 30 Nov – 6 Dec 2026" });
    expect(await within(dialog).findByText("Tender reconciliation")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Reopen week" })).toBeNull();
    expect(within(dialog).getByText("Only the person who approved this week can reopen it.")).toBeTruthy();
  });
});

describe("TimesheetSettingsForm", () => {
  const settings = (over: Record<string, unknown> = {}) => ({
    deadlineWeekday: 1,
    deadlineTime: "12:00",
    weekReminderEnabled: true,
    weekReminderWeekday: 5,
    weekReminderTime: "16:00",
    dueReminderEnabled: true,
    dueReminderWeekday: 1,
    dueReminderTime: "10:00",
    noteAboveHours: 9,
    reopenEnabled: true,
    donePercentEnabled: false,
    source: "Owner decision 2026-12-16 (item 15); provisional default (BR-TIM-001)",
    version: '"1"',
    changesApplyFrom: "2026-12-21",
    ...over,
  });
  const area = (lock: unknown = null) => ({ data: [{ area: "timesheets", label: "Timesheets", lock }] });

  // Z-52b (KL-121): a change dated ahead, as the Effective-From header.
  it("dates a timesheet settings change ahead", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/timesheet-settings" && c.method === "PUT") return [200, settings({ noteAboveHours: 10 })];
      if (c.url === "/timesheet-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, { data: [{ area: "timesheets", label: "Timesheets", lock: null, schedulable: true, closedThrough: null }] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<TimesheetSettingsForm api={api} canManage today="2026-12-23" />);
    const note = await screen.findByLabelText("Ask for a note on a day over (hours)");
    await user.clear(note);
    await user.type(note, "10");
    await user.click(await screen.findByRole("radio", { name: "From a later day" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2027-01-04" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Timesheet settings saved. It applies from 4 Jan 2027");
    expect(calls.find((c) => c.method === "PUT")?.headers.get("Effective-From")).toBe("2027-01-04");
  });

  it("shows the values with their source, and saves a change for the weeks after this one", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/timesheet-settings" && c.method === "GET") return [200, settings(saved ? { noteAboveHours: 10, donePercentEnabled: true, source: "Company setting" } : {})];
      if (c.url === "/timesheet-settings" && c.method === "PUT") {
        saved = true;
        return [200, settings({ noteAboveHours: 10, donePercentEnabled: true, source: "Company setting" })];
      }
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<TimesheetSettingsForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 15\)/)).toBeTruthy();
    expect(screen.getByText("Provisional")).toBeTruthy();
    expect(screen.getByText(/Changes apply to weeks from 21 Dec 2026/)).toBeTruthy();
    expect((screen.getByLabelText("Deadline day") as HTMLSelectElement).value).toBe("1");
    expect(await axeViolations(container)).toEqual([]);
    const note = screen.getByLabelText("Ask for a note on a day over (hours)");
    await user.clear(note);
    await user.type(note, "10");
    await user.click(screen.getByLabelText(/Show Done %/));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Timesheet settings saved");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toEqual({
      deadlineWeekday: 1,
      deadlineTime: "12:00",
      weekReminderEnabled: true,
      weekReminderWeekday: 5,
      weekReminderTime: "16:00",
      dueReminderEnabled: true,
      dueReminderWeekday: 1,
      dueReminderTime: "10:00",
      noteAboveHours: 10,
      reopenEnabled: true,
      donePercentEnabled: true,
    });
  });

  it("refuses a second reminder after the deadline before sending", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/timesheet-settings" ? [200, settings()] : c.url === "/policy-settings" ? [200, area()] : [500],
    );
    const user = userEvent.setup();
    render(<TimesheetSettingsForm api={api} canManage />);
    const t = await screen.findByLabelText("Second reminder time");
    await user.clear(t);
    await user.type(t, "13:00");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Send this reminder before the deadline.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("is read-only while an org admin's lock holds", async () => {
    const { api } = routedApi((c) =>
      c.url === "/timesheet-settings"
        ? [200, settings()]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with the auditors" })]
          : [500],
    );
    render(<TimesheetSettingsForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Agreed with the auditors");
    expect((screen.getByLabelText("Deadline day") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
