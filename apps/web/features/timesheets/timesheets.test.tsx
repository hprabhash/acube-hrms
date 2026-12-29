// Timesheets (S12; TIME-001 to TIME-005, TIME-008): the week, entries with dependent client
// and project selects, the daily limit, copy last week, submit, the approvals tab and HR's
// list, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "@/features/leave/approvals";
import { MyTimesheet } from "./my-timesheet";
import { TimesheetWeeks } from "./timesheet-weeks";
import { addDays, hrs, mondayOf, weekLabel } from "./timesheets-client";

const TZ = "Asia/Kolkata";
const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const meridian = { id: "c2", code: "MER", name: "Meridian Health" };
const pos = { id: "p1", code: "POS", name: "POS Modernisation" };
const claims = { id: "p2", code: "CLM", name: "Claims Portal" };

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  workDate: "2026-11-30",
  project: pos,
  client: kaveri,
  jiraRef: "KRT-1042",
  title: "Refactor tender reconciliation",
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
  // IMP-160: the rules the week follows, its late and overdue flags and its last reopening.
  rules: {
    version: 1,
    deadlineAt: "2026-12-07T06:30:00Z",
    noteAboveHours: 9,
    donePercentEnabled: false,
    reopenEnabled: true,
  },
  late: null,
  overdue: false,
  reopened: null,
  canReopen: false,
  // Z-34a (D-23 (1), (3)).
  canWithdraw: false,
  queries: [],
  entries: [
    entry("x1"),
    entry("x2", {
      workDate: "2026-12-01",
      project: claims,
      client: meridian,
      jiraRef: "MHC-311",
      title: "Claims status API",
      estimatedHours: 2.5,
      actualHours: 3.5,
    }),
  ],
  ...over,
});
const projects = {
  data: [
    { project: pos, client: kaveri, from: "2026-11-30", to: "2026-12-06" },
    { project: claims, client: meridian, from: "2026-11-30", to: "2026-12-02" },
  ],
};
const page = (data: unknown[]) => ({
  data,
  page: { limit: 25, nextCursor: null },
});

function timesheetApi(
  over: (c: Call) => [number, unknown?] | null = () => null,
  w: Record<string, unknown> = {},
) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/timesheets/2026-11-30" && c.method === "GET")
      return [200, week(w)];
    if (c.url === "/me/timesheets/2026-11-30/projects") return [200, projects];
    if (c.url === "/me/timesheets")
      return [
        200,
        page([
          {
            id: "w0",
            employee: asha,
            weekStart: "2026-11-23",
            status: "approved",
            actualHours: 41.5,
            estimatedHours: 40,
            entryCount: 9,
            submittedAt: null,
          },
        ]),
      ];
    return [500];
  });
}

describe("formatting", () => {
  it("finds the Monday and writes weeks and hours as people read them", () => {
    expect(mondayOf("2026-12-03")).toBe("2026-11-30");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(addDays("2026-11-30", 6)).toBe("2026-12-06");
    expect(weekLabel("2026-11-30")).toBe("30 Nov – 6 Dec 2026");
    expect(weekLabel("2026-11-02")).toBe("2 – 8 Nov 2026");
    expect(hrs(3.5)).toBe("3.5 h");
    expect(hrs(8)).toBe("8 h");
  });
});

describe("MyTimesheet", () => {
  it("shows the week: status, approver, day totals, entries and the summary, with no access problems", async () => {
    const { api } = timesheetApi();
    const { container } = render(
      <MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />,
    );
    expect(await screen.findByText("Approver: Karthik Raman")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    const strip = screen.getByRole("list", {
      name: "Days of 30 Nov – 6 Dec 2026",
    });
    // UX-C-008: the day tiles are links to each day's band; today is marked.
    expect(
      within(strip)
        .getByRole("link", { name: /4\.5 h on Mon 30 Nov/ })
        .getAttribute("href"),
    ).toBe("#day-2026-11-30");
    expect(
      within(strip)
        .getByRole("link", { name: /Tue 1 Dec/ })
        .getAttribute("aria-current"),
    ).toBe("date");
    expect(
      screen.getByRole("rowgroup", { name: "Entries on Mon 30 Nov" })
        .textContent,
    ).toContain("KRT-1042");
    const summary = screen.getByRole("region", { name: "Week summary" });
    expect(summary.textContent).toContain("8 h");
    expect(summary.textContent).toContain("+1.5 h over estimate");
    expect(
      within(screen.getByRole("list", { name: "Hours by project" })).getByText(
        "Claims Portal",
      ),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "23 – 29 Nov 2026" }),
    ).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds an entry with the client first, then only that client's projects for the day", async () => {
    const { api, calls } = timesheetApi((c) =>
      c.method === "POST" && c.url === "/me/timesheets/2026-11-30/entries"
        ? [
            201,
            entry("x9", { workDate: "2026-12-02", title: "Fix GST rounding" }),
          ]
        : null,
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(
      await screen.findByRole("button", { name: "Add entry for Wed 2 Dec" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Add entry" });
    expect(
      (within(dialog).getByLabelText("Project") as HTMLSelectElement).disabled,
    ).toBe(true);
    await user.selectOptions(
      within(dialog).getByLabelText("Client"),
      "Kaveri Retail",
    );
    const project = within(dialog).getByLabelText(
      "Project",
    ) as HTMLSelectElement;
    expect(Array.from(project.options).map((o) => o.text)).toEqual([
      "Choose a project",
      "POS Modernisation",
    ]);
    await user.selectOptions(project, "POS Modernisation");
    await user.type(
      within(dialog).getByLabelText("Jira ticket reference (optional)"),
      "krt-1051",
    );
    await user.type(within(dialog).getByLabelText("Task description"), "Fix GST rounding");
    await user.type(within(dialog).getByLabelText("Estimated hours"), "3");
    await user.type(within(dialog).getByLabelText("Actual hours"), "3.5");
    await user.click(within(dialog).getByRole("button", { name: "Save entry" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Entry added" })).textContent).toContain(
      "Added “Fix GST rounding” on Wed 2 Dec.",
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      workDate: "2026-12-02",
      projectId: "p1",
      jiraRef: "krt-1051",
      title: "Fix GST rounding",
      estimatedHours: 3,
      actualHours: 3.5,
      // IMP-160: no note written is sent as none.
      note: null,
    });
  });

  it("keeps a day within the daily limit before sending, and places the API's refusal on its field", async () => {
    const { api, calls } = timesheetApi((c) =>
      c.method === "PUT"
        ? [422, { errors: [{ pointer: "/projectId", code: "not_assigned" }] }]
        : null,
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Edit “Refactor tender reconciliation” on Mon 30 Nov",
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit entry" });
    const actual = within(dialog).getByLabelText("Actual hours");
    await user.clear(actual);
    await user.type(actual, "12.25");
    await user.click(within(dialog).getByRole("button", { name: "Save entry" }));
    expect(
      within(dialog).getByText(
        "A day holds at most 12 hours; Mon 30 Nov already has 0 h.",
      ),
    ).toBeTruthy();
    await user.clear(actual);
    await user.type(actual, "6");
    await user.click(within(dialog).getByRole("button", { name: "Save entry" }));
    expect(
      await within(dialog).findByText(
        "You aren't assigned to this project on that day.",
      ),
    ).toBeTruthy();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  });

  it("submits the week after showing each day's total and the days with zero hours", async () => {
    let submitted = false;
    const { api, calls } = timesheetApi((c) => {
      if (c.method === "POST" && c.url === "/me/timesheets/2026-11-30/submit") {
        submitted = true;
        return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      }
      if (submitted && c.url === "/me/timesheets/2026-11-30")
        return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      return null;
    });
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(
      await screen.findByRole("button", { name: "Submit week" }),
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "Submit timesheet for 30 Nov – 6 Dec 2026?",
    });
    expect(
      within(dialog).getByRole("row", { name: "Mon 30 Nov 4.5 h" }),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(
        "Wed 2 Dec, Thu 3 Dec, Fri 4 Dec have zero hours.",
      ),
    ).toBeTruthy();
    await user.click(
      within(dialog).getByRole("button", { name: "Submit for approval" }),
    );
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Timesheet submitted" })).textContent).toContain(
      "Submitted 30 Nov – 6 Dec 2026 for approval to Karthik Raman.",
    );
    expect(calls.some((c) => c.url.endsWith("/submit"))).toBe(true);
    expect(await screen.findByText("Awaiting approval")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add entry/ })).toBeNull();
  });

  it("recalls a just-submitted week from the toast (the design's Recall)", async () => {
    let submitted = false;
    const { api, calls } = timesheetApi((c) => {
      if (c.method === "POST" && c.url === "/me/timesheets/2026-11-30/submit") {
        submitted = true;
        return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      }
      if (c.method === "POST" && c.url === "/me/timesheets/2026-11-30/withdraw") {
        submitted = false;
        return [200, week()];
      }
      if (submitted && c.url === "/me/timesheets/2026-11-30") return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      return null;
    });
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Submit week" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Submit for approval" }));
    const toast = await screen.findByRole("status", { name: "Timesheet submitted" });
    await user.click(within(toast).getByRole("button", { name: "Recall" }));
    expect((await screen.findByRole("status", { name: "Timesheet recalled" })).textContent).toContain("back in draft");
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/withdraw"))).toBe(true);
  });

  it("deletes a draft entry and puts it back with Undo", async () => {
    const { api, calls } = timesheetApi((c) => {
      if (c.method === "DELETE" && c.url === "/me/timesheet-entries/x1") return [204];
      if (c.method === "POST" && c.url === "/me/timesheets/2026-11-30/entries") return [201, entry("x7")];
      return null;
    });
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    const row = await screen.findByRole("button", { name: "Delete “Refactor tender reconciliation” on Mon 30 Nov" });
    await user.click(row);
    const toast = await screen.findByRole("status", { name: "Entry deleted" });
    expect(toast.textContent).toContain("Deleted “Refactor tender reconciliation” from Mon 30 Nov.");
    await user.click(within(toast).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("status", { name: "Entry restored" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST" && c.url === "/me/timesheets/2026-11-30/entries")?.body).toEqual({
      projectId: "p1",
      workDate: "2026-11-30",
      title: "Refactor tender reconciliation",
      jiraRef: "KRT-1042",
      estimatedHours: 4,
      actualHours: 4.5,
    });
  });

  it("shows a returned week's reason, and copies last week into an empty week", async () => {
    const { api } = timesheetApi(
      (c) =>
        c.url.endsWith("/copy-previous")
          ? [409, { code: "nothing_to_copy" }]
          : null,
      {
        status: "rejected",
        decisionComment: "Split Monday by task.",
        entries: [],
      },
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    expect((await screen.findByRole("note")).textContent).toContain(
      "Split Monday by task.",
    );
    expect(
      (screen.getByRole("button", { name: "Submit week" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Copy last week" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Last week has no entries to copy.",
    );
  });

  it("withdraws a submitted week until the approver acts (Z-34a; D-23 (3))", async () => {
    let withdrawn = false;
    const { api, calls } = timesheetApi(
      (c) => {
        if (c.url === "/me/timesheets/2026-11-30/withdraw" && c.method === "POST") {
          withdrawn = true;
          return [200, week()];
        }
        if (c.url === "/me/timesheets/2026-11-30" && c.method === "GET")
          return [200, withdrawn ? week() : week({ status: "submitted", approvalRequestId: "a1", canWithdraw: true })];
        return null;
      },
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Withdraw week" }));
    const dialog = await screen.findByRole("dialog", { name: "Withdraw this week?" });
    await user.click(within(dialog).getByRole("button", { name: "Withdraw" }));
    expect((await screen.findByRole("status")).textContent).toContain("Week withdrawn. It is back in draft.");
    expect(calls.some((c) => c.url.endsWith("/withdraw"))).toBe(true);
    expect(await screen.findByRole("button", { name: "Submit week" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw week" })).toBeNull();
  });

  it("shows project managers' questions on the week (Z-34a; D-23 (1))", async () => {
    const { api } = timesheetApi(() => null, {
      queries: [
        { id: "q1", entryId: "x1", project: pos, note: "Which ticket is Monday?", askedBy: "Pooja Manager", at: "2026-12-02T05:00:00Z", sentBack: false },
        { id: "q2", entryId: "x1", project: pos, note: "Split the review from the fix, please.", askedBy: "Pooja Manager", at: "2026-12-05T05:00:00Z", sentBack: true },
      ],
    });
    const { container } = render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    const list = await screen.findByRole("list", { name: "Questions from project managers" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[1]!.textContent).toContain("Pooja Manager on POS Modernisation (sent the week back)");
    expect(items[1]!.textContent).toContain("Split the review from the fix, please.");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("locks an approved week: no adding, editing or deleting", async () => {
    const { api } = timesheetApi(() => null, {
      status: "approved",
      approvalRequestId: "a1",
    });
    render(<MyTimesheet api={api} today="2026-12-01" timeZone={TZ} />);
    expect((await screen.findAllByText("Approved")).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", {
        name: /Add entry|Edit|Delete|Submit week|Copy last week/,
      }),
    ).toBeNull();
  });
});

describe("Approvals: timesheets", () => {
  it("shows a waiting week under its own tab with its hours by day, and approves it", async () => {
    const approval = {
      id: "a1",
      requestType: "timesheet.week",
      subjectId: "w1",
      status: "pending",
      submittedAt: "2026-12-05T06:00:00Z",
      decidedAt: null,
      requestedBy: { id: "u1", displayName: "Asha A" },
      steps: [
        {
          id: "s1",
          stepNumber: 1,
          status: "pending",
          approver: { id: "u2", displayName: "Karthik Raman" },
          decidedBy: null,
          decidedAt: null,
          comment: null,
        },
      ],
    };
    let decided = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox")
        return [200, page(decided ? [] : [approval])];
      if (c.url === "/timesheets/w1")
        return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      if (
        c.method === "POST" &&
        c.url === "/approvals/requests/a1/steps/s1/decision"
      ) {
        decided = true;
        return [200, { ...approval, status: "approved" }];
      }
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone={TZ} />);
    // Timesheets is the first tab and opens by default when weeks are waiting (UX-C-018).
    const tab = await screen.findByRole("button", { name: /^Timesheets 1/ });
    expect(tab.getAttribute("aria-pressed")).toBe("true");
    const list = screen.getByRole("list", {
      name: "Waiting for your decision",
    });
    expect(within(list).getByRole("button", { name: "Open Asha A 30 Nov – 6 Dec 2026 8 h" }).getAttribute("aria-pressed")).toBe("true");
    // The queue and the selected week's detail (UX-C-019).
    const pane = screen.getByRole("region", { name: "Asha A's timesheet for 30 Nov – 6 Dec 2026" });
    expect(pane.textContent).toContain(
      "Timesheet for 30 Nov – 6 Dec 2026 · 8 h · 2 entries",
    );
    expect(
      within(pane).getByRole("list", {
        name: "Hours by day, 30 Nov – 6 Dec 2026",
      }).textContent,
    ).toContain("Tue 3.5 h");
    expect(within(pane).getByRole("table", { name: "Entries, 30 Nov – 6 Dec 2026" })).toBeTruthy();
    expect(within(pane).getByRole("button", { name: "Return for correction: Asha A's timesheet for 30 Nov – 6 Dec 2026" })).toBeTruthy();
    await user.click(
      within(pane).getByRole("button", {
        name: "Approve Asha A's timesheet for 30 Nov – 6 Dec 2026",
      }),
    );
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toContain(
      "Approved Asha A's timesheet for 30 Nov – 6 Dec 2026.",
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      decision: "approve",
    });
  });
});

// UX-C-019 (D-79; Approvals.dc.html L1026-1041): the last 6 weeks' approved hours and the median
// turnaround beside the four figures, a placeholder of their size while read, and the queue's Filter.
describe("Approvals: the timesheet review's trend and filter", () => {
  const pending = (id: string, subjectId: string, overdue = false) => ({
    id,
    requestType: "timesheet.week",
    subjectId,
    status: "pending",
    submittedAt: "2026-12-05T06:00:00Z",
    decidedAt: null,
    overdue,
    requestedBy: { id: "u1", displayName: "Asha A" },
    steps: [{ id: `s-${id}`, stepNumber: 1, status: "pending", approver: { id: "u2", displayName: "Karthik Raman" }, decidedBy: null, decidedAt: null, comment: null }],
  });
  const summary = {
    weeks: [
      { weekStart: "2026-11-16", approvedHours: 20 },
      { weekStart: "2026-11-23", approvedHours: 0 },
      { weekStart: "2026-11-30", approvedHours: 40 },
      { weekStart: "2026-12-07", approvedHours: 30 },
      { weekStart: "2026-12-14", approvedHours: 10 },
      { weekStart: "2026-12-21", approvedHours: 8 },
    ],
    approvedWeeks: 5,
    medianTurnaroundHours: 29,
  };

  it("draws the approved hours by week and the median turnaround, holding their place while read", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { api, calls } = routedApi(async (c) => {
      if (c.url === "/approvals/inbox") return [200, page([pending("a1", "w1")])];
      if (c.url === "/timesheets/w1") return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      if (c.url === "/timesheets/review-summary") {
        await gate;
        return [200, summary];
      }
      return [500];
    });
    const { container } = render(<ApprovalsInbox api={api} timeZone={TZ} />);
    const metrics = await screen.findByRole("region", { name: "Timesheet metrics" });
    expect(metrics.querySelector(".animate-pulse")).toBeTruthy();
    release();
    const bars = await within(metrics).findByRole("img", { name: "Approved hours per week: 20, 0, 40, 30, 10, 8" });
    expect(metrics.querySelector(".animate-pulse")).toBeNull();
    // Scaled to the busiest week (40 h is 44px), an empty week a 2px line.
    const heights = [...bars.children].map((b) => (b as HTMLElement).style.height);
    expect(heights).toEqual(["22px", "2px", "44px", "33px", "11px", "9px"]);
    expect(metrics.textContent).toContain("16 Nov – 27 Dec · median turnaround 1.2 days");
    expect(new URLSearchParams(calls.find((c) => c.url === "/timesheets/review-summary")!.search).get("team")).toBe("true");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leaves the trend out when it cannot be read, and says when nothing was timed", async () => {
    const failing = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([pending("a1", "w1")])];
      if (c.url === "/timesheets/w1") return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      return [500];
    });
    const first = render(<ApprovalsInbox api={failing.api} timeZone={TZ} />);
    const metrics = await screen.findByRole("region", { name: "Timesheet metrics" });
    await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(within(metrics).queryByText("Approved hours · last 6 weeks")).toBeNull();
    first.unmount();

    const none = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([pending("a1", "w1")])];
      if (c.url === "/timesheets/w1") return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      if (c.url === "/timesheets/review-summary") return [200, { ...summary, approvedWeeks: 0, medianTurnaroundHours: null }];
      return [500];
    });
    render(<ApprovalsInbox api={none.api} timeZone={TZ} />);
    expect(await screen.findByText(/no approvals of yours to time yet/)).toBeTruthy();
  });

  it("filters the queue to the weeks over estimate or overdue", async () => {
    const user = userEvent.setup();
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([pending("a1", "w1"), pending("a2", "w2", true)])];
      // w1 is 8 h actual against 8.5 h estimated; w2 is over (one entry of 3 h against 1 h).
      if (c.url === "/timesheets/w1") return [200, week({ status: "submitted", approvalRequestId: "a1" })];
      if (c.url === "/timesheets/w2")
        return [200, week({ id: "w2", weekStart: "2026-12-07", status: "submitted", approvalRequestId: "a2", entries: [entry("x9", { workDate: "2026-12-07", estimatedHours: 1, actualHours: 3 })] })];
      return [500];
    });
    render(<ApprovalsInbox api={api} timeZone={TZ} />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const filter = screen.getByRole("button", { name: "Filter" });
    filter.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Flags/ });
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Overdue/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(within(screen.getByRole("list", { name: "Waiting for your decision" })).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    // The figures stay those of the whole queue.
    expect(screen.getByRole("region", { name: "Timesheet metrics" }).textContent).toContain("Weeks waiting2");
  });
});

describe("TimesheetWeeks", () => {
  it("lists weeks awaiting approval first, and filters by status", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/timesheets"
        ? [
            200,
            page([
              {
                id: "w1",
                employee: asha,
                weekStart: "2026-11-30",
                status: c.search.includes("approved")
                  ? "approved"
                  : "submitted",
                actualHours: 41.5,
                estimatedHours: 40,
                entryCount: 9,
                submittedAt: null,
              },
            ]),
          ]
        : [500],
    );
    const user = userEvent.setup();
    render(<TimesheetWeeks api={api} />);
    const table = await screen.findByRole("table", { name: "Timesheet weeks" });
    expect(
      within(table).getByRole("row", {
        name: /Asha A.*30 Nov – 6 Dec 2026.*41\.5 h.*9.*Awaiting approval/,
      }),
    ).toBeTruthy();
    expect(calls[0]?.search).toContain("status=submitted");
    await user.click(screen.getByRole("button", { name: "Approved" }));
    expect(await screen.findByRole("row", { name: /Approved/ })).toBeTruthy();
  });
});
