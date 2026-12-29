// Half-day and "Absent?" flags for HR (IMP-157; owner decision 2026-12-16 item 3; BR-ATT-001):
// HR's queue with its decisions, and a day's flag in the attendance month. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { AttendanceDay } from "./attendance-client";
import { AttendanceFlags } from "./flags";
import { DayPanel, MonthCalendar } from "./month-view";

const TZ = "Asia/Kolkata";
const flag = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  workDate: "2026-12-09",
  kind: "half_day",
  workedMinutes: 195,
  status: "open",
  decidedBy: null,
  decidedAt: null,
  reason: null,
  frozen: false,
  ...over,
});
const page = (data: unknown[], closedThrough: string | null = "2026-11-30", nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor }, closedThrough });

function server(opts: { onCall?: (c: Call) => Reply | undefined } = {}) {
  let flags = [flag("f1"), flag("f2", { workDate: "2026-12-08", kind: "absent", workedMinutes: 0, employee: { id: "e2", employeeCode: "ATS-000002", displayName: "Ravi R" } })];
  return routedApi((c) => {
    const special = opts.onCall?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/attendance/flags") {
      const status = new URLSearchParams(c.search).get("status");
      return [200, page(flags.filter((f) => !status || f.status === status))];
    }
    const m = c.url.match(/^\/attendance\/flags\/(\w+)\/decision$/);
    if (c.method === "POST" && m) {
      const b = c.body as { decision: string; reason: string };
      flags = flags.map((f) =>
        f.id === m[1] ? { ...f, status: b.decision === "confirm_lop" ? "confirmed_lop" : "dismissed", decidedBy: "Hema HR", decidedAt: "2026-12-10T05:00:00Z", reason: b.reason } : f,
      );
      return [200, flags.find((f) => f.id === m[1])];
    }
    return [500];
  });
}

describe("AttendanceFlags", () => {
  it("lists the open flags and says nothing is deducted until HR confirms", async () => {
    const { api, calls } = server();
    const { container } = render(<AttendanceFlags api={api} />);
    const table = await screen.findByRole("table", { name: "Flags for HR" });
    expect(within(table).getByRole("row", { name: /Asha A.*9 Dec 2026.*Half day · 3 h 15 m worked.*Open/ })).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Ravi R.*8 Dec 2026.*Absent\? · no check-in and no leave/ })).toBeTruthy();
    expect(screen.getByText(/Nothing is deducted until HR confirms a flag as loss of pay/)).toBeTruthy();
    expect(screen.getByText(/Payroll is approved up to 30 Nov 2026/)).toBeTruthy();
    expect(calls[0]?.search).toContain("status=open");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("confirms a flag as loss of pay with a reason", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<AttendanceFlags api={api} />);
    await user.click(await screen.findByRole("button", { name: "Decide on Asha A, 9 Dec 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Decide on the flag" });
    expect(within(dialog).getByText(/Half day · 3 h 15 m worked/)).toBeTruthy();
    await user.click(within(dialog).getByRole("radio", { name: "Confirm as loss of pay" }));
    await user.click(within(dialog).getByRole("button", { name: "Save decision" }));
    expect(await within(dialog).findByText(/Give a reason of 3 to 500 characters/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "Left at lunch without telling anyone");
    await user.click(within(dialog).getByRole("button", { name: "Save decision" }));
    expect((await screen.findByRole("status", { name: "Loss of pay confirmed" })).textContent).toMatch(/Asha A, 9 Dec 2026: confirmed as loss of pay/);
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/attendance/flags/f1/decision");
    expect(post?.body).toEqual({ decision: "confirm_lop", reason: "Left at lunch without telling anyone" });
  });

  it("dismisses a flag, and shows decisions under their filter", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<AttendanceFlags api={api} />);
    await user.click(await screen.findByRole("button", { name: "Decide on Ravi R, 8 Dec 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Decide on the flag" });
    await user.click(within(dialog).getByRole("radio", { name: "Dismiss" }));
    await user.type(within(dialog).getByLabelText("Reason"), "Client visit, agreed");
    await user.click(within(dialog).getByRole("button", { name: "Save decision" }));
    await user.click(await screen.findByRole("button", { name: "Dismissed" }));
    const table = await screen.findByRole("table", { name: "Flags for HR" });
    expect(within(table).getByRole("row", { name: /Ravi R.*Dismissed.*Hema HR/ })).toBeTruthy();
    // A decided flag can be changed while its month is open; the visible words start its name (WCAG 2.5.3).
    expect(within(table).getByRole("button", { name: "Change decision on Ravi R, 8 Dec 2026" }).textContent).toBe("Change decision");
  });

  // Z-32f (D-22b (4)) changed this rule: only a decided flag in an approved payroll month is final; an
  // open one there can still be decided (next test), so this frozen flag is a decided one.
  it("explains a refusal, and shows a frozen flag without a decision", async () => {
    const user = userEvent.setup();
    const { api } = server({
      onCall: (c) => {
        if (c.method === "GET" && c.url === "/attendance/flags")
          return [
            200,
            page([
              flag("f1"),
              flag("f3", { workDate: "2026-11-27", frozen: true, status: "dismissed", decidedBy: "Hema HR", reason: "Agreed", employee: { id: "e3", employeeCode: "ATS-000003", displayName: "Meena M" } }),
            ]),
          ];
        if (c.method === "POST") return [409, { code: "period_closed", title: "Closed", status: 409 }];
        return undefined;
      },
    });
    render(<AttendanceFlags api={api} />);
    const table = await screen.findByRole("table", { name: "Flags for HR" });
    expect(within(table).getByRole("row", { name: /Meena M.*Payroll approved/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change decision on Meena M, 27 Nov 2026" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Decide on Asha A, 9 Dec 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Decide on the flag" });
    await user.click(within(dialog).getByRole("radio", { name: "Dismiss" }));
    await user.type(within(dialog).getByLabelText("Reason"), "Agreed with the manager");
    await user.click(within(dialog).getByRole("button", { name: "Save decision" }));
    expect(await within(dialog).findByText(/payroll for this month is approved/i)).toBeTruthy();
  });

  it("decides a flag left open when the month's payroll was approved, charged in the next monthly run (Z-32f)", async () => {
    const user = userEvent.setup();
    const late = flag("f4", { workDate: "2026-11-27", kind: "absent", workedMinutes: 0, frozen: true, employee: { id: "e3", employeeCode: "ATS-000003", displayName: "Meena M" } });
    const { api, calls } = server({
      onCall: (c) => {
        if (c.method === "GET" && c.url === "/attendance/flags") return [200, page([late])];
        if (c.method === "POST") return [200, { ...late, status: "confirmed_lop", decidedBy: "Hema HR", decidedAt: "2026-12-10T05:00:00Z", reason: "No word from her" }];
        return undefined;
      },
    });
    render(<AttendanceFlags api={api} />);
    const table = await screen.findByRole("table", { name: "Flags for HR" });
    expect(within(table).getByRole("row", { name: /Meena M.*Payroll approved · the next monthly run charges it/ })).toBeTruthy();
    expect(screen.getByText(/flags left open can still be decided/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Decide on Meena M, 27 Nov 2026" }));
    const dialog = await screen.findByRole("dialog", { name: "Decide on the flag" });
    expect(within(dialog).getByText("This month's payroll is approved: a confirmed day is charged in the next monthly run, and the decision is final.")).toBeTruthy();
    expect(within(dialog).getByText("A full day of loss of pay, charged in the next monthly run")).toBeTruthy();
    await user.click(within(dialog).getByRole("radio", { name: "Confirm as loss of pay" }));
    await user.type(within(dialog).getByLabelText("Reason"), "No word from her");
    await user.click(within(dialog).getByRole("button", { name: "Save decision" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.find((c) => c.method === "POST" && c.url === "/attendance/flags/f4/decision")?.body).toEqual({ decision: "confirm_lop", reason: "No word from her" });
  });

  it("shows an empty queue and a failed load", async () => {
    const empty = server({ onCall: (c) => (c.method === "GET" ? [200, page([], null)] : undefined) });
    const { unmount } = render(<AttendanceFlags api={empty.api} />);
    expect(await screen.findByText("No flags")).toBeTruthy();
    unmount();
    const failing = server({ onCall: (c) => (c.method === "GET" ? [500] : undefined) });
    render(<AttendanceFlags api={failing.api} />);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
  });
});

const day = (date: string, over: Record<string, unknown> = {}) =>
  ({
    date,
    kind: "worked",
    punches: [],
    firstIn: null,
    lastOut: null,
    workedMinutes: 195,
    leave: null,
    holiday: null,
    correction: null,
    shift: null,
    marks: [],
    workFromHome: false,
    flag: null,
    ...over,
  }) as AttendanceDay;

describe("a day's flag", () => {
  it("is named on the day and in the calendar", () => {
    const half = day("2026-12-01", { flag: { id: null, kind: "half_day", status: "open" } });
    const absent = day("2026-12-02", { kind: "no_record", workedMinutes: 0, flag: { id: "f2", kind: "absent", status: "confirmed_lop" } });
    const dismissed = day("2026-12-03", { flag: { id: "f3", kind: "half_day", status: "dismissed" } });
    render(<MonthCalendar month="2026-12" days={[half, absent, dismissed]} selected={null} today="2026-12-10" timeZone={TZ} onSelect={() => {}} onMonth={() => {}} />);
    const days = screen.getByRole("list", { name: "Days of December 2026" });
    expect(within(days).getByRole("button", { name: /Tuesday, 1 December.*Half day\?/ })).toBeTruthy();
    expect(within(days).getByRole("button", { name: /Wednesday, 2 December.*Loss of pay/ })).toBeTruthy();
    expect(within(days).getByRole("button", { name: /Thursday, 3 December/ }).textContent).not.toMatch(/Half day\?|Loss of pay/);
  });

  it("is explained in the day's detail", () => {
    render(<DayPanel day={day("2026-12-01", { flag: { id: null, kind: "half_day", status: "open" } })} today="2026-12-10" timeZone={TZ} />);
    expect(screen.getByText("Half day? Flagged for HR to review")).toBeTruthy();
  });
});
