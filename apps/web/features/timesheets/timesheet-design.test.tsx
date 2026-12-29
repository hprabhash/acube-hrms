// The timesheet as the owner's design draws it (Timesheet.dc.html, TimesheetMobile.dc.html; audit
// UX-C-001 to UX-C-015): the column table, Copy entry, the lock on a locked week, the Done bar only
// when Done % is on, the mobile day tabs and empty state, the variance tone and the alertdialog.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyTimesheet } from "./my-timesheet";

const TZ = "Asia/Kolkata";
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const pos = { id: "p1", code: "POS", name: "POS Modernisation" };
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
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  weekStart: "2026-11-30",
  status: "draft",
  approvalRequestId: null,
  decisionComment: null,
  submittedAt: null,
  updatedAt: "2026-12-01T08:01:00Z",
  approver: "Karthik Raman",
  dailyLimitHours: 12,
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
  canWithdraw: false,
  queries: [],
  entries: [entry("x1")],
  ...over,
});
const projects = {
  data: [
    { project: pos, client: kaveri, from: "2026-11-30", to: "2026-12-06" },
  ],
};

function api(
  w: Record<string, unknown> = {},
  over: (c: Call) => [number, unknown?] | null = () => null,
) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/timesheets/2026-11-30" && c.method === "GET")
      return [200, week(w)];
    if (c.url === "/me/timesheets/2026-11-30/projects") return [200, projects];
    if (c.url === "/me/timesheets")
      return [200, { data: [], page: { limit: 6, nextCursor: null } }];
    return [500];
  });
}

const setNarrow = (narrow: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({
      matches: narrow,
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }),
  });

afterEach(() => {
  // jsdom has no matchMedia of its own; the screen falls back to the wide layout.
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe("MyTimesheet: the design's week table", () => {
  it("draws one table with the column headers, a band per day and the week total (UX-C-004)", async () => {
    const { api: a } = api();
    const { container } = render(
      <MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />,
    );
    const table = await screen.findByRole("table", {
      name: "Entries for 30 Nov – 6 Dec 2026",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual([
      "Client · project",
      "Jira ref",
      "Task description",
      "Est.",
      "Actual",
      "Actions",
    ]);
    expect(within(table).getByRole("rowheader", { name: "Week total" }))
      .toBeTruthy();
    expect(
      within(table).getByRole("button", { name: "Add entry for Sun 6 Dec" }),
    ).toBeTruthy();
    // The status band (UX-C-003) and the 4px status badge.
    expect(screen.getByText("Daily limit 12 h (provisional policy value)"))
      .toBeTruthy();
    expect(screen.getByText("Draft").getAttribute("data-badge")).toBe("draft");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the Done column and its bar only when Done % is on (UX-C-005)", async () => {
    const off = api();
    const { unmount } = render(
      <MyTimesheet api={off.api} today="2026-12-01" timeZone={TZ} />,
    );
    const t1 = await screen.findByRole("table");
    expect(within(t1).queryByRole("columnheader", { name: "Done" })).toBeNull();
    expect(t1.querySelector("[data-done-bar]")).toBeNull();
    unmount();

    const on = api({
      rules: { ...week().rules, donePercentEnabled: true },
      entries: [entry("x1", { donePercent: 100 }), entry("x2", { donePercent: 50 })],
    });
    render(<MyTimesheet api={on.api} today="2026-12-01" timeZone={TZ} />);
    const t2 = await screen.findByRole("table");
    expect(within(t2).getByRole("columnheader", { name: "Done" })).toBeTruthy();
    const bars = t2.querySelectorAll<HTMLElement>("[data-done-bar]");
    expect(bars).toHaveLength(2);
    expect(bars[0]!.className).toContain("bg-ac-success");
    expect(bars[1]!.className).toContain("bg-ac-c2");
    expect(bars[1]!.style.width).toBe("50%");
    expect(within(t2).getByRole("cell", { name: "50% complete" })).toBeTruthy();
  });

  it("copies an entry to a day: the form is prefilled with the actual hours empty, and adds a new entry (UX-C-006)", async () => {
    const { api: a, calls } = api({}, (c) =>
      c.method === "POST" && c.url === "/me/timesheets/2026-11-30/entries"
        ? [201, entry("x9", { workDate: "2026-12-01", actualHours: 2 })]
        : null,
    );
    const user = userEvent.setup();
    render(<MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />);
    await user.click(
      await screen.findByRole("button", {
        name: "Copy “Refactor tender reconciliation” on Mon 30 Nov to a day",
      }),
    );
    const sheet = screen.getByRole("dialog", { name: "Copy entry to a day" });
    expect(
      within(sheet).getByText(
        "Saved to your draft. Nothing is sent until you submit the week.",
      ),
    ).toBeTruthy();
    expect((within(sheet).getByLabelText("Date") as HTMLSelectElement).value).toBe(
      "2026-12-01",
    );
    expect(
      (within(sheet).getByLabelText("Task description") as HTMLTextAreaElement)
        .value,
    ).toBe("Refactor tender reconciliation");
    expect(
      (within(sheet).getByLabelText("Jira ticket reference (optional)") as HTMLInputElement)
        .value,
    ).toBe("KRT-1042");
    expect(
      (within(sheet).getByLabelText("Estimated hours") as HTMLInputElement).value,
    ).toBe("4");
    expect(
      (within(sheet).getByLabelText("Actual hours") as HTMLInputElement).value,
    ).toBe("");
    expect(within(sheet).getByText("Tue 1 Dec already has 0 h logged."))
      .toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Save entry" }));
    expect(
      within(sheet).getByText("Use hours from 0 to 24 in quarter hours (0.25)."),
    ).toBeTruthy();
    await user.type(within(sheet).getByLabelText("Actual hours"), "2");
    await user.click(within(sheet).getByRole("button", { name: "Save entry" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Entry added" })).textContent).toContain(
      "Added “Refactor tender reconciliation” on Tue 1 Dec.",
    );
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      workDate: "2026-12-01",
      projectId: "p1",
      jiraRef: "KRT-1042",
      estimatedHours: 4,
      actualHours: 2,
    });
  });

  it("shows a lock instead of the row actions on a locked week (UX-C-006)", async () => {
    const { api: a } = api({ status: "submitted", approvalRequestId: "a1" });
    render(<MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />);
    const table = await screen.findByRole("table");
    expect(
      within(table).getByRole("img", { name: "Locked while awaiting approval" }),
    ).toBeTruthy();
    expect(within(table).queryByRole("button")).toBeNull();
  });

  it("tones the variance: warning when over the estimate, success otherwise (UX-C-009)", async () => {
    const over = api();
    const { unmount } = render(
      <MyTimesheet api={over.api} today="2026-12-01" timeZone={TZ} />,
    );
    const tag = await screen.findByText("+0.5 h over estimate");
    expect(tag.getAttribute("data-tone")).toBe("warning");
    unmount();
    const under = api({ entries: [entry("x1", { actualHours: 3 })] });
    render(<MyTimesheet api={under.api} today="2026-12-01" timeZone={TZ} />);
    expect(
      (await screen.findByText("1 h under estimate")).getAttribute("data-tone"),
    ).toBe("success");
  });

  it("marks each check before submitting as passed, blocking or a note (UX-C-010)", async () => {
    const { api: a } = api({ entries: [entry("x1", { actualHours: 9.5 })] });
    render(<MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />);
    const before = await screen.findByRole("region", { name: "Before you submit" });
    expect(before.textContent).toContain(
      "Blocking: A day over 9 h needs a note on one of its entries: Mon 30 Nov.",
    );
    expect(before.textContent).toContain(
      "Passed: No day goes over the 12 h daily limit.",
    );
    // IMP-421: days still to come are named apart, not as days without entries.
    expect(before.textContent).toContain(
      "Note: Tue has no entries. That is allowed; add time if you worked. Wed, Thu, Fri are still to come.",
    );
  });

  it("says a past week's empty days, and only what is to come when the week is filled so far (IMP-421)", async () => {
    const { api: a } = api();
    const { unmount } = render(<MyTimesheet api={a} today="2026-12-09" week="2026-11-30" timeZone={TZ} />);
    const past = await screen.findByRole("region", { name: "Before you submit" });
    expect(past.textContent).toContain("Note: Tue, Wed, Thu, Fri have no entries. That is allowed; add time if you worked.");
    expect(past.textContent).not.toContain("to come");
    unmount();
    render(<MyTimesheet api={api().api} today="2026-11-30" timeZone={TZ} />);
    const early = await screen.findByRole("region", { name: "Before you submit" });
    expect(early.textContent).toContain("Note: Tue, Wed, Thu, Fri are still to come.");
    expect(early.textContent).not.toContain("no entries");
  });

  it("gives a day without entries one row, with its words and Add (IMP-421)", async () => {
    render(<MyTimesheet api={api().api} today="2026-12-01" timeZone={TZ} />);
    const table = await screen.findByRole("table");
    const day = (name: string) => within(table).getByRole("rowgroup", { name: `Entries on ${name}` });
    for (const [name, words] of [["Tue 1 Dec", "No entries yet"], ["Wed 2 Dec", "Not logged yet"], ["Sat 5 Dec", "No entries"]] as const) {
      expect(within(day(name)).getAllByRole("row")).toHaveLength(1);
      expect(within(day(name)).getByText(words)).toBeTruthy();
      expect(day(name).textContent).not.toContain("0 h");
      expect(within(day(name)).getByRole("button", { name: `Add entry for ${name}` })).toBeTruthy();
    }
    expect(day("Mon 30 Nov").textContent).toContain("Day total 4.5 h");
  });

  it("writes the week total as its columns are written (IMP-421)", async () => {
    render(<MyTimesheet api={api().api} today="2026-12-01" timeZone={TZ} />);
    const row = (await screen.findByRole("rowheader", { name: "Week total" })).closest('[role="row"]')!;
    expect(within(row as HTMLElement).getAllByRole("cell").map((c) => c.textContent)).toEqual(["", "1 entry", "4.00", "4.50", ""]);
  });

  it("confirms the submission in an alertdialog with Keep editing (UX-C-014)", async () => {
    const { api: a, calls } = api();
    const user = userEvent.setup();
    render(<MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />);
    await user.click(await screen.findByRole("button", { name: "Submit week" }));
    const dialog = screen.getByRole("alertdialog", {
      name: "Submit timesheet for 30 Nov – 6 Dec 2026?",
    });
    expect(within(dialog).getByRole("button", { name: "Submit for approval" }))
      .toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/submit"))).toBe(false);
  });
});

// IMP-422: each project keeps one colour through the week: its dot on the days, in the entries and in
// the summary. The words name the projects too, so colour is never alone.
describe("MyTimesheet: project colours (IMP-422)", () => {
  const claims = { id: "p2", code: "CLM", name: "Claims Portal" };
  const two = [entry("x1"), entry("x2", { project: claims }), entry("x3", { workDate: "2026-12-01", project: claims })];
  const dots = (el: Element) => [...el.querySelectorAll<HTMLElement>("[data-project-dot]")].map((d) => `${d.dataset.projectDot} ${/bg-ac-p\d/.exec(d.className)?.[0]}`);

  it("marks each day of the strip with a dot per project, in the summary's colours, and names them", async () => {
    render(<MyTimesheet api={api({ entries: two }).api} today="2026-12-01" timeZone={TZ} />);
    const mon = await screen.findByRole("link", { name: /9 h on Mon 30 Nov.*POS Modernisation, Claims Portal/ });
    expect(dots(mon)).toEqual(["p1 bg-ac-p1", "p2 bg-ac-p2"]);
    expect(dots(screen.getByRole("link", { name: /Tue 1 Dec.*Claims Portal/ }))).toEqual(["p2 bg-ac-p2"]);
    expect(dots(screen.getByRole("link", { name: /Wed 2 Dec/ }))).toEqual([]);
    expect(dots(screen.getByRole("list", { name: "Hours by project" }))).toEqual(["p1 bg-ac-p1", "p2 bg-ac-p2"]);
    expect(dots(screen.getByRole("rowgroup", { name: "Entries on Mon 30 Nov" }))).toEqual(["p1 bg-ac-p1", "p2 bg-ac-p2"]);
    expect(screen.getByRole("rowheader", { name: "Mon 30 Nov" })).toBeTruthy();
  });

  it("does the same on a phone's day tabs and cards", async () => {
    setNarrow(true);
    const { container } = render(<MyTimesheet api={api({ entries: two }).api} today="2026-11-30" timeZone={TZ} />);
    expect(dots(await screen.findByRole("tab", { name: /^Mon 30 Nov.*POS Modernisation, Claims Portal/ }))).toEqual(["p1 bg-ac-p1", "p2 bg-ac-p2"]);
    expect(dots(screen.getByRole("list", { name: "Entries on Mon 30 Nov" }))).toEqual(["p1 bg-ac-p1", "p2 bg-ac-p2"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows three dots and counts the rest on a phone's narrow tab", async () => {
    setNarrow(true);
    const many = [1, 2, 3, 4, 5].map((i) => entry(`m${i}`, { project: { id: `m${i}`, code: `M${i}`, name: `Project ${i}` } }));
    const { container } = render(<MyTimesheet api={api({ entries: many }).api} today="2026-11-30" timeZone={TZ} />);
    const mon = await screen.findByRole("tab", { name: /^Mon 30 Nov.*Project 1, Project 2, Project 3, Project 4, Project 5/ });
    expect(dots(mon)).toHaveLength(3);
    expect(mon.textContent).toContain("+2");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks weekends and the person's holidays, and does not ask for time on a holiday", async () => {
    const holiday = (date: string, name: string, over = {}) => ({ id: date, date, name, optional: false, ...over });
    const { api: a } = api({}, (c) =>
      c.url === "/me/holidays"
        ? [200, { data: [holiday("2026-12-03", "Founders' Day"), holiday("2026-12-02", "Chosen by nobody", { optional: true, choice: null })] }]
        : null,
    );
    const { container } = render(<MyTimesheet api={a} today="2026-12-04" timeZone={TZ} />);
    expect(await screen.findByRole("link", { name: /Thu 3 Dec, holiday: Founders' Day/ })).toBeTruthy();
    const row = (d: string) => screen.getByRole("rowgroup", { name: `Entries on ${d}` }).firstElementChild!;
    expect(row("Thu 3 Dec").className).toContain("bg-ac-holiday-soft");
    expect(row("Thu 3 Dec").textContent).toContain("Holiday: Founders' Day");
    expect(row("Sat 5 Dec").className).toContain("ac-weekend");
    expect(row("Sat 5 Dec").textContent).toContain("Weekend");
    expect(row("Wed 2 Dec").className).toContain("bg-ac-surface-2");
    expect(screen.queryByText(/Chosen by nobody/)).toBeNull();
    expect(screen.getByRole("region", { name: "Before you submit" }).textContent).toContain("Note: Tue, Wed, Fri have no entries.");
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("MyTimesheet below 900px (UX-C-015)", () => {
  it("shows a day tablist, the selected day's cards, the empty state and the bottom bar", async () => {
    setNarrow(true);
    const { api: a } = api();
    const user = userEvent.setup();
    const { container } = render(
      <MyTimesheet api={a} today="2026-12-01" timeZone={TZ} />,
    );
    const tabs = await screen.findByRole("tablist", { name: "Day" });
    expect(screen.queryByRole("table")).toBeNull();
    const tue = within(tabs).getByRole("tab", { name: /^Tue 1 Dec/ });
    expect(tue.getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("No time logged")).toBeTruthy();
    expect(
      within(panel).getByText("Tap Add entry to log time for this day."),
    ).toBeTruthy();
    expect(screen.getByText("4.5 h · 1 entry")).toBeTruthy();
    // The toolbar's Submit week moves into the bottom bar.
    expect(screen.getAllByRole("button", { name: "Submit week" })).toHaveLength(1);
    await user.click(within(tabs).getByRole("tab", { name: /^Mon 30 Nov/ }));
    expect(
      within(screen.getByRole("list", { name: "Entries on Mon 30 Nov" })).getByText(
        "Refactor tender reconciliation",
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add entry for Mon 30 Nov" }));
    expect(
      (within(screen.getByRole("dialog", { name: "Add entry" })).getByLabelText(
        "Date",
      ) as HTMLSelectElement).value,
    ).toBe("2026-11-30");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await axeViolations(container)).toEqual([]);
  });
});
