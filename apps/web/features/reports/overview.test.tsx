// People overview (03-01; IMP-072): KPIs, attendance today, departments, leave this month,
// the HR inbox and branch statistics from the report endpoints, with a branch filter.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeopleOverview } from "./overview";

const hq = { id: "b1", name: "Chennai head office" };
const cbe = { id: "b2", name: "Coimbatore" };
const eng = { id: "d1", name: "Engineering" };
const qa = { id: "d2", name: "Quality Assurance" };
const branch = (x: { id: string; name: string }, code: string) => ({
  ...x,
  code,
  city: x.name,
  state: "Tamil Nadu",
  status: "active",
  version: "1",
});

type Opts = {
  hold?: Promise<void>;
  more?: boolean;
  attendanceFails?: boolean;
  branchesFail?: boolean;
  /** IMP-428: the viewer may read the reports but not the company structure. */
  branchesForbidden?: boolean;
  /** UX-A-038: the leave list gives each person's branch today; one person has none. */
  leaveBranches?: boolean;
  /** UX-A-034 (D-77): today's counts split into in the office, working from home and on leave. */
  todayParts?: boolean;
};

function api(o: Opts = {}) {
  return routedApi(async (c) => {
    const q = new URLSearchParams(c.search);
    const only = q.get("branchId");
    if (o.hold && only === "b2") await o.hold;
    if (o.attendanceFails && c.url === "/reports/attendance")
      return [500, { status: 500, title: "Server error" }];
    if (c.url === "/change-requests")
      return [200, { data: [{ id: "c1", status: "pending" }, { id: "c2", status: "pending" }, { id: "c3", status: "pending" }] }];
    if (o.branchesForbidden && c.url === "/branches")
      return [403, { status: 403, code: "forbidden" }];
    if (o.branchesFail && c.url === "/branches")
      return [500, { status: 500, title: "Server error" }];
    if (c.url === "/branches")
      return [200, { data: [branch(hq, "HQ"), branch(cbe, "CBE")] }];
    if (c.url === "/reports/headcount") {
      const rows = [
        { branch: hq, department: eng, total: 8 },
        { branch: cbe, department: qa, total: 5 },
      ].filter((r) => !only || r.branch.id === only);
      return [
        200,
        {
          on: "2026-12-12",
          total: rows.reduce((s, r) => s + r.total, 0),
          rows,
        },
      ];
    }
    if (c.url === "/reports/movement") {
      const year = q.get("from") !== "2026-12-01";
      return [
        200,
        {
          from: q.get("from"),
          to: q.get("to"),
          opening: 10,
          closing: 13,
          joiners: year ? 4 : 1,
          leavers: year ? 1 : 0,
          // Z-40a (D-24 (2)): the split and the 12 months to the last day, required in the contract.
          voluntaryLeavers: year ? 1 : 0,
          involuntaryLeavers: 0,
          attritionPercent: year ? "8.70" : "0.00",
          rolling12: { from: "2025-12-13", to: q.get("to"), opening: 10, closing: 13, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: "8.70" },
          months: [],
        },
      ];
    }
    if (o.todayParts && c.url === "/attendance/today")
      return [200, { date: "2026-12-12", checkedIn: 6, late: 2, outsideOffice: 1, inOffice: 5, workFromHome: 2, onLeave: 3, onDuty: 1, earlyDepartures: 2 }];
    if (c.url === "/reports/attendance")
      return [
        200,
        {
          from: "2026-12-12",
          to: "2026-12-12",
          rows: [
            { branch: hq, department: eng, people: 5, daysPresent: 5 },
            { branch: cbe, department: qa, people: 1, daysPresent: 1 },
          ].filter((r) => !only || r.branch.id === only),
        },
      ];
    if (c.url === "/reports/leave")
      return [
        200,
        {
          from: "2026-12-01",
          to: "2026-12-12",
          rows: [
            {
              leaveType: {
                id: "l1",
                code: "CL",
                name: "Casual leave",
                paid: true,
              },
              approvedDays: 10.5,
              approvedRequests: 6,
              pendingRequests: 2,
              people: 5,
            },
            {
              leaveType: {
                id: "l2",
                code: "SL",
                name: "Sick leave",
                paid: true,
              },
              approvedDays: 3,
              approvedRequests: 2,
              pendingRequests: 1,
              people: 2,
            },
          ],
        },
      ];
    if (c.url === "/approvals/inbox")
      return [
        200,
        {
          data: [
            { id: "a1", requestType: "leave.request", decidedAt: null, submittedAt: "2026-12-09T05:00:00Z", overdue: true },
            { id: "a2", requestType: "attendance.correction", decidedAt: null, submittedAt: "2026-12-11T05:00:00Z", overdue: false },
          ],
          page: { nextCursor: o.more ? "next" : null },
        },
      ];
    if (c.url === "/leave/requests") {
      const lr = (
        id: string,
        name: string,
        status: string,
        startDate: string,
        endDate: string,
        emp?: string,
      ) => ({
        id,
        employee: {
          id: `e-${emp ?? id}`,
          employeeCode: `ATS-${id}`,
          displayName: name,
        },
        leaveType: { id: "l1", code: "CL", name: "Casual leave", paid: true },
        startDate,
        endDate,
        startHalf: "full",
        endHalf: "full",
        days: "2",
        reason: null,
        status,
        approvalRequestId: null,
        decisionComment: null,
        createdAt: "2026-12-01T00:00:00Z",
        version: "1",
      });
      const data = [
        lr("1", "Divya Natarajan", "approved", "2026-12-11", "2026-12-12"),
        lr("2", "Ravi Kumar", "pending", "2026-12-12", "2026-12-12"),
        // A second request by the same person today: still one person (CL-OV-2 #1).
        lr(
          "3",
          "Divya Natarajan",
          "approved",
          "2026-12-12",
          "2026-12-12",
          "1",
        ),
      ];
      return [
        200,
        {
          data: o.leaveBranches
            ? [
                // Divya works at the head office and Ravi in Coimbatore; Arun has no position today.
                ...data.map((r) => ({ ...r, branch: r.employee.id === "e-1" ? hq : cbe })),
                lr("4", "Arun Raj", "approved", "2026-12-12", "2026-12-12"),
              ]
            : data,
          page: { limit: 25, nextCursor: null },
        },
      ];
    }
    return [404, { status: 404, title: "Not found" }];
  });
}

const all = { leave: true, attendance: true, approvals: true };

describe("PeopleOverview", () => {
  it("shows the company's figures from the reports", async () => {
    const { container } = render(
      <PeopleOverview api={api().api} today="2026-12-12" can={all} />,
    );
    const kpis = await screen.findByRole("region", { name: "Key figures" });
    expect(await within(kpis).findByText("13")).toBeTruthy();
    expect(within(kpis).getByText("8.70%")).toBeTruthy();
    const today = screen.getByRole("region", { name: "Attendance today" });
    expect(await within(today).findByText("46%")).toBeTruthy();
    expect(within(today).getByText(/6 of 13 people checked in/)).toBeTruthy();
    const depts = screen.getByRole("region", {
      name: "Department distribution",
    });
    expect(await within(depts).findByText("Engineering")).toBeTruthy();
    const leave = screen.getByRole("region", { name: "Leave overview · December" });
    expect(await within(leave).findByText("13.5")).toBeTruthy();
    expect(within(leave).getByText("3")).toBeTruthy();
    const inbox = screen.getByRole("region", { name: "Waiting for you" });
    expect(
      await within(inbox).findByText("Attendance corrections"),
    ).toBeTruthy();
    const table = screen.getByRole("table", { name: "Branch statistics" });
    expect(await within(table).findByText("Coimbatore")).toBeTruthy();
    expect(within(table).getByText("All branches")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("splits today into the design's parts when the counts serve them (UX-A-034, D-82)", async () => {
    render(<PeopleOverview api={api({ todayParts: true }).api} today="2026-12-12" can={all} />);
    const today = screen.getByRole("region", { name: "Attendance today" });
    const bar = await within(today).findByRole("img", { name: "5 in office, 2 working from home, 1 on duty / travel, 3 on leave, 2 not checked in" });
    expect(bar).toBeTruthy();
    expect(within(today).getByText(/Working from home, on duty and leave are approved requests for today; a half day of leave is not counted/)).toBeTruthy();
    expect(within(today).getByText("Late arrivals")).toBeTruthy();
    // D-82: today's early departures, by the day view's rule.
    expect(within(today).getByText("Early departures").nextElementSibling?.textContent).toBe("2");
  });

  it("narrows every report to one branch", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={all} />);
    // UX-A-032: the branch is a segmented radio group in the header.
    await userEvent.click(await screen.findByRole("radio", { name: "Coimbatore" }));
    const today = screen.getByRole("region", { name: "Attendance today" });
    expect(await within(today).findByText("20%")).toBeTruthy();
    const after = calls.filter(
      (c) => c.url.startsWith("/reports/") && c.search.includes("branchId=b2"),
    );
    expect(new Set(after.map((c) => c.url))).toEqual(
      new Set([
        "/reports/headcount",
        "/reports/movement",
        "/reports/attendance",
        "/reports/leave",
      ]),
    );
  });

  it("leaves out what the viewer may not read, without asking for it", async () => {
    const { api: client, calls } = api();
    render(
      <PeopleOverview
        api={client}
        today="2026-12-12"
        can={{ leave: false, attendance: false, approvals: false }}
      />,
    );
    expect(
      await screen.findByRole("region", { name: "Key figures" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("region", { name: "Attendance today" }),
    ).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Leave overview · December" }),
    ).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Waiting for you" }),
    ).toBeNull();
    expect(
      calls.some(
        (c) =>
          c.url === "/reports/attendance" ||
          c.url === "/reports/leave" ||
          c.url === "/approvals/inbox",
      ),
    ).toBe(false);
  });

  it("does not show one branch's figures under another's name while loading", async () => {
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    render(
      <PeopleOverview api={api({ hold }).api} today="2026-12-12" can={all} />,
    );
    const today = await screen.findByRole("region", {
      name: "Attendance today",
    });
    expect(await within(today).findByText("46%")).toBeTruthy();
    // UX-A-032: the branch is a segmented radio group in the header.
    await userEvent.click(await screen.findByRole("radio", { name: "Coimbatore" }));
    expect(screen.queryByText("46%")).toBeNull();
    expect(screen.queryByText("People employed in Coimbatore")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Key figures" })).queryByText(
        "13",
      ),
    ).toBeNull();
    release();
    const after = screen.getByRole("region", { name: "Attendance today" });
    expect(await within(after).findByText("20%")).toBeTruthy();
  });

  it("says when the inbox holds more than its first page", async () => {
    render(
      <PeopleOverview
        api={api({ more: true }).api}
        today="2026-12-12"
        can={all}
      />,
    );
    const inbox = await screen.findByRole("region", {
      name: "Waiting for you",
    });
    expect(await within(inbox).findByText(/first 50 items/)).toBeTruthy();
  });

  it("marks check-ins unknown when attendance fails, and names each retry", async () => {
    render(
      <PeopleOverview
        api={api({ attendanceFails: true }).api}
        today="2026-12-12"
        can={all}
      />,
    );
    const table = await screen.findByRole("table", {
      name: "Branch statistics",
    });
    await within(table).findByText("Coimbatore");
    await screen.findByText(/attendance could not be loaded/);
    // UX-A-038: the on-leave column holds a dash while today's leave loads; wait for that read,
    // so the one dash left in the row is the check-ins'.
    await screen.findByText("person on leave today");
    const row = within(table).getByRole("row", { name: /Coimbatore/ });
    expect(within(row).getByText("—")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Key figures" })).toBeTruthy();
  });

  it("lists who is on approved leave today, whatever the branch filter", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={all} />);
    // UX-A-035: the on-leave figure and names are in the one leave card, the names in a disclosure.
    const card = await screen.findByRole("region", { name: "Leave overview · December" });
    const away = within(card).getByRole("group", { name: /^Who is on leave today/ });
    await within(away).findAllByText("Divya Natarajan");
    expect(within(away).queryByText("Ravi Kumar")).toBeNull();
    expect((await within(card).findByText("person on leave today")).nextSibling?.textContent).toBe("1");
    expect(
      within(away).getByText(/for all or part of the day/),
    ).toBeTruthy();
    expect(within(away).getAllByText("Divya Natarajan").length).toBe(2);
    expect(
      within(away).getByText(/not narrowed by the branch filter/),
    ).toBeTruthy();
    const q = new URLSearchParams(
      calls.find((c) => c.url === "/leave/requests")!.search,
    );
    expect([
      q.get("status"),
      q.get("from"),
      q.get("to"),
      q.get("team"),
    ]).toEqual(["approved", "2026-12-12", "2026-12-12", null]);
  });

  it("does not ask for today's leave without leave access", async () => {
    const { api: client, calls } = api();
    render(
      <PeopleOverview
        api={client}
        today="2026-12-12"
        can={{ leave: false, attendance: true, approvals: true }}
      />,
    );
    await screen.findByRole("region", { name: "Attendance today" });
    expect(
      screen.queryByRole("region", { name: /^Leave overview/ }),
    ).toBeNull();
    expect(calls.some((c) => c.url === "/leave/requests")).toBe(false);
  });

  it("follows the export's header, KPIs, attendance and leave cards (UX-A-032 to UX-A-035)", async () => {
    const { container } = render(<PeopleOverview api={api().api} today="2026-12-12" can={all} asOf="Saturday, 12 December 2026, 10:30" />);
    expect(screen.getByRole("heading", { level: 1, name: "People overview" })).toBeTruthy();
    // The "as of" line is the header's eyebrow, a line of its own above the title (PageHeader eyebrow).
    const eyebrow = screen.getByText("As of Saturday, 12 December 2026, 10:30");
    expect(eyebrow.nextElementSibling?.tagName).toBe("H1");
    expect(screen.getByText(/^Headcount, attendance and leave across/)).toBeTruthy();
    const group = await screen.findByRole("radiogroup", { name: "Branch" });
    expect(within(group).getByRole("radio", { name: "All branches" }).getAttribute("aria-checked")).toBe("true");
    // UX-A-033: the comparison sits beside the value, in a tone.
    const kpis = screen.getByRole("region", { name: "Key figures" });
    expect(await within(kpis).findByText("13")).toBeTruthy();
    // UX-A-034: the check-in split as an image with its legend tiles, and the daily attendance link.
    const today = screen.getByRole("region", { name: "Attendance today" });
    expect(await within(today).findByRole("img", { name: "6 checked in, 7 not checked in" })).toBeTruthy();
    expect(within(today).getByRole("link", { name: "Daily attendance" }).getAttribute("href")).toBe("/hr/attendance");
    // UX-A-035: three figures and the bar of approved days by type.
    const leave = screen.getByRole("region", { name: "Leave overview · December" });
    expect(await within(leave).findByRole("img", { name: "Approved days by type: Casual leave 78%, Sick leave 22%" })).toBeTruthy();
    expect(within(leave).getByText("Casual leave 78%")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("gives each inbox kind a sub line and a warning pill when something is overdue (UX-A-036)", async () => {
    render(<PeopleOverview api={api().api} today="2026-12-12" can={all} />);
    const inbox = await screen.findByRole("region", { name: "Waiting for you" });
    const leaveRow = (await within(inbox).findByText("Leave requests")).closest("li")!;
    expect(within(leaveRow).getByText("1 overdue · oldest 9 Dec")).toBeTruthy();
    expect(within(leaveRow).getByText("1").className).toContain("text-ac-warning");
    const fixRow = within(inbox).getByText("Attendance corrections").closest("li")!;
    expect(within(fixRow).getByText("Oldest 11 Dec")).toBeTruthy();
    expect(within(fixRow).getByText("1").className).not.toContain("text-ac-warning");
  });

  it("totals the branch table in a shaded footer (UX-A-038)", async () => {
    render(<PeopleOverview api={api().api} today="2026-12-12" can={all} />);
    const table = await screen.findByRole("table", { name: "Branch statistics" });
    await within(table).findByText("Coimbatore");
    const total = within(table).getByRole("row", { name: /All branches/ });
    expect(total.closest("tfoot")).not.toBeNull();
  });

  it("counts the people on approved leave today in each branch, once each (UX-A-038)", async () => {
    render(<PeopleOverview api={api({ leaveBranches: true }).api} today="2026-12-12" can={all} />);
    const table = await screen.findByRole("table", { name: "Branch statistics" });
    await within(table).findByText("Coimbatore");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Branch",
      "People",
      "Checked in today",
      "On leave today",
      "Attrition (12 months)",
    ]);
    const onLeave = (name: RegExp) => within(within(table).getByRole("row", { name })).getAllByRole("cell")[2]!.textContent;
    // Divya's two requests count once at the head office; Ravi's request is pending, so Coimbatore has nobody.
    await waitFor(() => expect(onLeave(/Chennai head office/)).toBe("1"));
    expect(onLeave(/Coimbatore/)).toBe("0");
    // Arun has no branch today: in no branch's figure, and in the company's, as on the leave card.
    expect(onLeave(/All branches/)).toBe("2");
    const card = screen.getByRole("region", { name: "Leave overview · December" });
    expect((await within(card).findByText("people on leave today")).nextSibling?.textContent).toBe("2");
    expect(screen.getByText(/approved leave today within your leave access/)).toBeTruthy();
  });

  it("narrows the on-leave figure to the branch chosen (UX-A-038)", async () => {
    const user = userEvent.setup();
    render(<PeopleOverview api={api({ leaveBranches: true }).api} today="2026-12-12" can={all} />);
    await user.click(await screen.findByRole("radio", { name: "Chennai head office" }));
    const table = await screen.findByRole("table", { name: "Branch statistics" });
    await within(table).findByText("Chennai head office");
    await waitFor(() => expect(within(table).queryByText("Coimbatore")).toBeNull());
    const onLeave = (name: RegExp) => within(within(table).getByRole("row", { name })).getAllByRole("cell")[2]!.textContent;
    expect(onLeave(/Chennai head office/)).toBe("1");
    expect(onLeave(/All branches/)).toBe("1");
  });

  it("has no on-leave column when the leave list gives no branch, or without leave access (UX-A-038)", async () => {
    const { unmount } = render(<PeopleOverview api={api().api} today="2026-12-12" can={all} />);
    const table = await screen.findByRole("table", { name: "Branch statistics" });
    await within(table).findByText("Coimbatore");
    const card = screen.getByRole("region", { name: "Leave overview · December" });
    await within(card).findByText("person on leave today");
    const heads = () => within(screen.getByRole("table", { name: "Branch statistics" })).getAllByRole("columnheader").map((h) => h.textContent);
    await waitFor(() => expect(heads()).toEqual(["Branch", "People", "Checked in today", "Attrition (12 months)"]));
    expect(screen.queryByText(/within your leave access/)).toBeNull();
    unmount();

    render(<PeopleOverview api={api({ leaveBranches: true }).api} today="2026-12-12" can={{ ...all, leave: false }} />);
    await within(await screen.findByRole("table", { name: "Branch statistics" })).findByText("Coimbatore");
    expect(heads()).toEqual(["Branch", "People", "Checked in today", "Attrition (12 months)"]);
  });

  it("counts the bank detail changes waiting in the viewer's branches (IMP-143)", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={{ ...all, bankChanges: true }} />);
    const card = await screen.findByRole("region", { name: "Bank detail changes" });
    expect(await within(card).findByText("3")).toBeTruthy();
    expect(within(card).getByRole("link", { name: /Open approvals/ }).getAttribute("href")).toBe("/approvals");
    expect(calls.find((c) => c.url === "/change-requests")!.search).toBe("?status=pending");
  });

  it("does not ask for bank changes without bank access", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={all} />);
    await screen.findByRole("region", { name: "Attendance today" });
    expect(screen.queryByRole("region", { name: "Bank detail changes" })).toBeNull();
    expect(calls.some((c) => c.url === "/change-requests")).toBe(false);
  });

  it("offers no branch choice, and no advice to reload, to someone who may not see the branches (IMP-428)", async () => {
    render(<PeopleOverview api={api({ branchesForbidden: true }).api} today="2026-12-12" can={all} />);
    const kpis = screen.getByRole("region", { name: "Key figures" });
    expect(await within(kpis).findByText("13")).toBeTruthy();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Branch" })).toBeNull();
    expect(screen.queryByText(/not built yet/)).toBeNull();
  });

  it("says so when the branch list cannot be loaded (CL-OV-1 #6)", async () => {    render(
      <PeopleOverview
        api={api({ branchesFail: true }).api}
        today="2026-12-12"
        can={all}
      />,
    );
    expect(
      await screen.findByText(/branch list could not be loaded/),
    ).toBeTruthy();
    const kpis = screen.getByRole("region", { name: "Key figures" });
    expect(await within(kpis).findByText("13")).toBeTruthy();
  });
});
