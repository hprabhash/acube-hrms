// The dashboard (01-01; IMP-071): every card reads an existing endpoint, fails on its own and
// links to its module. Against the fake API.
import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Dashboard } from "./dashboard";

const person = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const profile = {
  user: { id: "u1", email: "asha@tenant-a.example", displayName: "Asha A" },
  employee: {
    ...person,
    firstName: "Asha",
    lastName: "A",
    preferredName: null,
    workEmail: "asha@tenant-a.example",
    status: "active",
    position: {
      branch: { id: "b1", name: "Chennai head office" },
      department: { id: "d1", name: "Engineering" },
      designation: { id: "g1", name: "Engineer" },
      reportingManager: null,
    },
  },
};
const balance = (code: string, name: string, available: string | null) => ({
  leaveType: { id: code, code, name, paid: true },
  year: 2026,
  allowance: available == null ? null : "12",
  adjusted: "0",
  taken: "0",
  pending: "0",
  available,
});

const feedPost = (id: string, title: string, pinned: boolean, read: boolean, publishedAt: string) => ({
  id,
  title,
  body: "Details.",
  audience: { kind: "all", id: null, name: null },
  pinned,
  publishedAt,
  read,
  readAt: read ? publishedAt : null,
});
const FEED = [
  feedPost("f1", "2027 holiday calendar is out", true, false, "2026-12-12T04:30:00Z"),
  feedPost("f2", "Updated work-from-home guidelines", true, true, "2026-12-01T04:30:00Z"),
  feedPost("f3", "Coimbatore office: power maintenance", false, false, "2026-12-11T04:30:00Z"),
];

function api(over: { balances?: number; checkedIn?: boolean; feed?: number | typeof FEED; holdMonth?: boolean; holdProfile?: boolean; nextYear?: number } = {}) {
  let checkedIn = over.checkedIn ?? false;
  return routedApi((c) => {
    // Announcements (IMP-116): the pinned card reads the caller's feed.
    if (c.url === "/announcements") {
      if (typeof over.feed === "number") return [over.feed, { status: over.feed, title: "Failed" }];
      const data = over.feed ?? FEED;
      return [200, { unread: data.filter((p) => !p.read).length, data }];
    }
    if (c.url === "/retention-settings")
      return [200, { categories: [{ key: "attendance", kind: "setting", title: "Attendance", covers: "x", countsFrom: "x", legalBasis: "x", source: "x", months: null, recommendedMonths: null, customised: false }] }];
    if (c.url === "/me/profile") return over.holdProfile ? new Promise<never>(() => {}) : [200, profile];
    if (c.url === "/me/leave/balances")
      return over.balances
        ? [over.balances, { status: over.balances, title: "Failed" }]
        : [
            200,
            {
              data: [
                balance("CL", "Casual leave", "7.5"),
                balance("SL", "Sick leave", "6"),
                balance("LOP", "Unpaid leave", null),
              ],
            },
          ];
    if (c.url === "/me/timesheets")
      return [
        200,
        {
          data: [
            {
              id: "w2",
              employee: person,
              weekStart: "2026-12-07",
              status: "draft",
              actualHours: 11.5,
              estimatedHours: 0,
              entryCount: 3,
              submittedAt: null,
            },
            {
              id: "w1",
              employee: person,
              weekStart: "2026-11-30",
              status: "submitted",
              actualHours: 40,
              estimatedHours: 0,
              entryCount: 9,
              submittedAt: "2026-12-05T10:00:00Z",
            },
          ],
          page: { nextCursor: null },
        },
      ];
    if (c.url === "/me/timesheets/2026-12-07" || c.url === "/me/timesheets/2026-11-30") {
      const thisWeek = c.url.endsWith("12-07");
      const entry = (id: string, workDate: string, project: string, client: string, actualHours: number) => ({
        id,
        workDate,
        project: { id: project, name: project },
        client: { id: client, name: client },
        jiraRef: null,
        title: "Work",
        estimatedHours: 0,
        actualHours,
      });
      return [
        200,
        {
          id: thisWeek ? "w2" : "w1",
          employee: person,
          weekStart: thisWeek ? "2026-12-07" : "2026-11-30",
          status: thisWeek ? "draft" : "submitted",
          entries: thisWeek
            ? [entry("e1", "2026-12-07", "POS Modernisation", "Kaveri Retail", 8), entry("e2", "2026-12-08", "Claims Portal", "Meridian Health", 3.5)]
            : [entry("e3", "2026-11-30", "POS Modernisation", "Kaveri Retail", 26), entry("e4", "2026-12-01", "Claims Portal", "Meridian Health", 14)],
        },
      ];
    }
    // The month's days (the day's shift, Z-51c): held unanswered when a test asks.
    if (over.holdMonth && c.url === "/me/attendance/days") return new Promise<never>(() => {});
    if (c.url === "/me/attendance/today")
      return [
        200,
        {
          date: "2026-12-12",
          checkedIn,
          punches: checkedIn
            ? [
                {
                  id: "p1",
                  punchedAt: "2026-12-12T03:40:00Z",
                  direction: "in",
                  source: "web",
                },
              ]
            : [],
        },
      ];
    if (c.url === "/me/attendance/punches" && c.method === "POST") {
      checkedIn = true;
      return [
        201,
        {
          id: "p1",
          punchedAt: "2026-12-12T03:40:00Z",
          direction: "in",
          source: "web",
        },
      ];
    }
    if (c.url === "/me/holidays" && over.nextYear && c.search.includes("2027")) return [over.nextYear, { status: over.nextYear, title: "Failed" }];
    if (c.url === "/me/holidays")
      return [
        200,
        {
          data: c.search.includes("2027")
            ? [{ id: "h3", date: "2027-01-14", name: "Pongal" }]
            : [
                { id: "h1", date: "2026-01-26", name: "Republic Day" },
                { id: "h2", date: "2026-12-25", name: "Christmas" },
              ],
        },
      ];
    if (c.url === "/me/leave/requests")
      return [
        200,
        {
          data: [
            {
              id: "l1",
              employee: person,
              leaveType: {
                id: "SL",
                code: "SL",
                name: "Sick leave",
                paid: true,
              },
              startDate: "2026-12-15",
              endDate: "2026-12-15",
              startHalf: "full",
              endHalf: "full",
              days: "1",
              reason: null,
              status: "pending",
              approvalRequestId: "a1",
              decisionComment: null,
              createdAt: "2026-12-10T05:00:00Z",
              version: "1",
            },
          ],
          page: { nextCursor: null },
        },
      ];
    if (c.url === "/me/assignments")
      return [
        200,
        {
          data: [
            {
              id: "as1",
              project: { id: "p1", code: "POS", name: "POS Modernisation" },
              employee: person,
              startDate: "2026-01-05",
              endDate: null,
              allocationPercent: "100",
              billable: true,
              roleOnProject: "Developer",
              version: "1",
            },
            {
              id: "as2",
              project: { id: "p2", code: "OLD", name: "Old Project" },
              employee: person,
              startDate: "2025-01-05",
              endDate: "2025-12-31",
              allocationPercent: "50",
              billable: false,
              roleOnProject: null,
              version: "1",
            },
          ],
          page: { nextCursor: null },
        },
      ];
    if (c.url === "/me/notifications")
      return [
        200,
        {
          data: [
            {
              id: "n1",
              type: "leave.request.decided",
              title: "Your leave was approved",
              body: null,
              linkPath: "/leave",
              createdAt: "2026-12-11T05:00:00Z",
              readAt: null,
              deliveries: [],
            },
            {
              id: "n2",
              type: "security.notice",
              title: "Sneaky link",
              body: null,
              linkPath: "//evil.example/steal",
              createdAt: "2026-12-11T20:00:00Z",
              readAt: "2026-12-11T21:00:00Z",
              deliveries: [],
            },
            {
              id: "n3",
              type: "holiday_calendar.published",
              title: "Older than a week",
              body: null,
              linkPath: "/holidays",
              createdAt: "2026-11-20T05:00:00Z",
              readAt: null,
              deliveries: [],
            },
          ],
          page: { nextCursor: null },
        },
      ];
    return [404, { status: 404, title: "Not found" }];
  });
}

const props = {
  today: "2026-12-12",
  timeZone: "Asia/Kolkata",
  greeting: "Good morning",
  firstName: "Asha",
  fullName: "Asha A",
  organization: "Acubetech",
  hasEmployee: true,
};

describe("Dashboard", () => {
  it("shows each card from its own endpoint, with links to the modules", async () => {
    const { container } = render(<Dashboard api={api().api} {...props} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Good morning, Asha" }),
    ).toBeTruthy();
    expect(
      await screen.findByText("Engineer · Engineering · Chennai head office"),
    ).toBeTruthy();
    const leave = await screen.findByRole("link", {
      name: /Leave balance\s*13\.5 days/,
    });
    expect(leave.getAttribute("href")).toBe("/leave");
    expect(within(leave).getByText("Casual 7.5 · Sick 6")).toBeTruthy();
    const week = await screen.findByRole("link", {
      name: /Timesheet this week\s*11\.5 h/,
    });
    expect(week.getAttribute("href")).toBe("/timesheets");
    // The design's holiday card is one link to Holidays, named in full (Main.dc.html `.dhol`).
    const next = await screen.findByRole("link", { name: /^Next holiday\s*in 13 days\s*Christmas\s*Friday, 25 Dec\s*After that\s*Pongal\s*14 Jan$/ });
    expect(next.getAttribute("href")).toBe("/holidays");
    expect(within(next).getByText("in 13 days")).toBeTruthy();
    // CL-DASH-1 #1: the date itself is in the text, not only in the decorative tile.
    expect(within(next).getByText("Friday, 25 Dec")).toBeTruthy();
    // IMP-419 (owner, 2026-12-29): holidays are shown once, by that link; there is no second list.
    expect(screen.queryByRole("region", { name: "Upcoming holidays" })).toBeNull();
    // UX-A-023: the export's title, subtitle and link (Main.dc.html L1157).
    const requests = screen.getByRole("region", { name: "Timesheets & requests" });
    expect(within(requests).getByText("Your submissions and where they are")).toBeTruthy();
    expect(within(requests).getByRole("link", { name: "Timesheet" }).getAttribute("href")).toBe("/timesheets");
    expect(
      await within(requests).findByText("Sick leave · 15 Dec"),
    ).toBeTruthy();
    expect(
      within(requests).getByText("Timesheet · week of 30 Nov"),
    ).toBeTruthy();
    const projects = screen.getByRole("region", { name: "Assigned projects" });
    expect(await within(projects).findByText("POS Modernisation")).toBeTruthy();
    expect(within(projects).queryByText("Old Project")).toBeNull();
    const notes = screen.getByRole("region", { name: "Recent notifications" });
    expect(
      await within(notes).findByText("Your leave was approved"),
    ).toBeTruthy();
    // CL-DASH-1 #3: a notification's day is the company's day (20:00 UTC on the 11th is the
    // 12th in Kolkata). #4: a path that leaves the site is shown as text, not a link.
    const sneaky = within(notes).getByText("Sneaky link");
    expect(sneaky.closest("a")).toBeNull();
    expect(within(notes).getByText("Today, 01:30")).toBeTruthy();
    // IMP-136: the design's "Last 7 days" and its times (Main.dc.html L1205, L1681-1683).
    expect(within(notes).getByText("Last 7 days")).toBeTruthy();
    expect(within(notes).getByText(/Yesterday/)).toBeTruthy();
    expect(within(notes).queryByText("Older than a week")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("holds each hero tile's place while it loads, so nothing below moves (NFR-04a, CLS)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    // The placeholders take the tile's own box and its three lines, not a shorter bar: on a
    // phone the tiles stack, and a bar 24 px short each moved the whole page (CLS 0.13 to 0.15).
    for (const label of ["Loading leave balance", "Loading timesheet"]) {
      const holder = screen.getByRole("status", { name: label });
      expect(holder.classList.contains("dtile")).toBe(true);
      expect(holder.querySelectorAll("[data-tile-line]")).toHaveLength(3);
    }
    expect(await screen.findByRole("link", { name: /Leave balance\s*13\.5 days/ })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading leave balance" })).toBeNull();
  });

  it("holds the role to two lines on a phone or tablet from the start, while the position loads (NFR-04a, CLS)", async () => {
    // The role starts as the company's name and becomes "designation · department · branch",
    // which wraps to two lines on a phone, and a long one to six; it moved the avatar and every
    // card below it (phone dashboard CLS 0.11, found by the web-vitals check). Two lines are held
    // from the start and the text is cut after the second; the whole role stays in the text.
    const { unmount } = render(<Dashboard api={api().api} {...props} />);
    const role = screen.getByText("Acubetech");
    // A tablet too (below the desktop layout): there the role ran to two or three lines beside the
    // avatar and moved it and every card below (tablet dashboard CLS 0.094, the web-vitals check).
    expect(role.className.split(" ")).toEqual(expect.arrayContaining(["max-lg:min-h-[2lh]", "max-lg:line-clamp-2"]));
    expect(await screen.findByText("Engineer · Engineering · Chennai head office")).toBe(role);
    unmount();
    // Without an employee record the role stays the company's name: nothing to reserve.
    render(<Dashboard api={api().api} {...props} hasEmployee={false} />);
    expect(screen.getByText("Acubetech").className).not.toContain("min-h");
  });

  it("holds the next holiday's place with one line while it loads, the height of what replaces it (NFR-04a, CLS)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    // Two 56 px rows were 100 px taller than the card that replaced them (a holiday or "No more
    // published holidays"), and every row below moved up when the holidays arrived.
    const holder = screen.getByRole("status", { name: "Loading next holiday" });
    expect(holder.querySelectorAll("[data-line]")).toHaveLength(1);
    expect(holder.closest("section")?.textContent).toContain("Next holiday");
    expect(await screen.findByRole("link", { name: /^Next holiday\s*in 13 days/ })).toBeTruthy();
  });

  it("shows the rows below the hero at once, when every load in them has finished (NFR-04a, CLS)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    // Their lists are as long as the data, so no placeholder can match them: each card growing as
    // its load arrived moved the cards below it (desktop dashboard CLS 0.16 to 0.25). They are laid
    // out hidden, under one placeholder, and shown together in their final places.
    const rows = screen.getByTestId("dash-rows");
    expect(rows.getAttribute("aria-busy")).toBe("true");
    expect(rows.className.split(" ")).toContain("invisible");
    expect(screen.getByRole("status", { name: "Loading your dashboard" })).toBeTruthy();
    await waitFor(() => expect(rows.getAttribute("aria-busy")).toBe("false"));
    expect(rows.className.split(" ")).not.toContain("invisible");
    expect(screen.queryByRole("status", { name: "Loading your dashboard" })).toBeNull();
    expect(screen.getByRole("heading", { name: /^This week/ })).toBeTruthy();
  });

  it("keeps the Today card's placeholder until the day's shift is known, so its ring and timeline do not push it taller (NFR-04a, CLS)", async () => {
    // The day's punches came first and the shift's ring and timeline after, which pushed the
    // check-out button and every card below down (dashboard CLS 0.026 to 0.06, the web-vitals check).
    render(<Dashboard api={api({ checkedIn: true, holdMonth: true }).api} {...props} />);
    await new Promise((r) => setTimeout(r, 50));
    const today = screen.getByRole("region", { name: "Today" });
    expect(within(today).getByRole("status", { name: "Loading attendance" })).toBeTruthy();
    expect(within(today).queryByRole("button", { name: "Check out" })).toBeNull();
  });

  it("keeps the Today card's placeholder until the branch is known too, so the Location fact does not push it taller (NFR-04a, CLS)", async () => {
    render(<Dashboard api={api({ checkedIn: true, holdProfile: true }).api} {...props} />);
    await new Promise((r) => setTimeout(r, 50));
    const today = screen.getByRole("region", { name: "Today" });
    expect(within(today).getByRole("status", { name: "Loading attendance" })).toBeTruthy();
  });

  it("keeps even the rows' placeholder out of sight while the Today card loads, as the card grows above it (NFR-04a, CLS)", async () => {
    // On a tablet or a phone the Today card sits above the rows; the rows' shimmer moved down as
    // the card was drawn (tablet dashboard CLS 0.044, the web-vitals check).
    render(<Dashboard api={api({ checkedIn: true, holdMonth: true }).api} {...props} />);
    const holder = screen.getByRole("status", { name: "Loading your dashboard" });
    expect(holder.parentElement?.className.split(" ")).toContain("invisible");
  });

  it("keeps the rows below hidden until the Today card has drawn (NFR-04a, CLS)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<Dashboard api={api({ checkedIn: true, holdMonth: true }).api} {...props} />);
      const rows = screen.getByTestId("dash-rows");
      // Every read of the rows answers; the Today card's shift does not.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.getByRole("heading", { name: /^This week/ })).toBeTruthy();
      expect(rows.getAttribute("aria-busy")).toBe("true");
      // A read that never settles hides them for no more than three seconds.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(rows.getAttribute("aria-busy")).toBe("false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws the design's hero: an avatar beside the greeting", async () => {
    render(<Dashboard api={api().api} {...props} />);
    const hero = screen.getByRole("region", { name: "Good morning, Asha" });
    const avatar = await within(hero).findByText("AA");
    expect(avatar.closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("charts this week's hours by day and last week's by project (Main.dc.html)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    const week = await screen.findByRole("region", { name: "This week · 7 – 13 Dec" });
    expect(await within(week).findByRole("img", { name: "Hours per day: Monday 8, Tuesday 3.5, Wednesday 0, Thursday 0, Friday 0, Saturday 0 so far, Sunday not yet" })).toBeTruthy();
    expect(within(week).getByText("11.5 h")).toBeTruthy();
    expect(within(week).getByText("40.0 h · awaiting approval")).toBeTruthy();
    const projects = within(week).getByRole("list", { name: "Last week by project" });
    expect(within(projects).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Kaveri Retail · POS Modernisation26.0 h",
      "Meridian Health · Claims Portal14.0 h",
    ]);
  });

  it("shows the pinned announcements, each linking to the reader (IMP-116)", async () => {
    const { container } = render(<Dashboard api={api().api} {...props} />);
    const card = await screen.findByRole("region", { name: "Pinned announcements" });
    const first = await within(card).findByRole("link", { name: "2027 holiday calendar is out" });
    expect(first.getAttribute("href")).toBe("/announcements#announcement-f1");
    expect(within(card).getByRole("link", { name: "Updated work-from-home guidelines" })).toBeTruthy();
    // Only pinned posts: the rest are on the reader.
    expect(within(card).queryByText("Coimbatore office: power maintenance")).toBeNull();
    expect(within(card).getByText("12 Dec · Unread")).toBeTruthy();
    expect(within(card).getByText("1 Dec")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "All" }).getAttribute("href")).toBe("/announcements");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when nothing is pinned, and fails on its own (IMP-116)", async () => {
    render(<Dashboard api={api({ feed: FEED.map((p) => ({ ...p, pinned: false })) }).api} {...props} />);
    const card = await screen.findByRole("region", { name: "Pinned announcements" });
    expect(await within(card).findByText("Nothing is pinned right now.")).toBeTruthy();
    render(<Dashboard api={api({ feed: 500 }).api} {...props} />);
    expect(await screen.findByText(/announcements could not be loaded/i)).toBeTruthy();
  });

  it("loads each shared list once (CL-DASH-1 #2)", async () => {
    const { api: client, calls } = api();
    render(<Dashboard api={client} {...props} />);
    await screen.findByText("Sick leave · 15 Dec");
    await screen.findByText("Pongal"); // in the holiday link
    const count = (u: string) => calls.filter((c) => c.url === u).length;
    expect(count("/me/leave/balances")).toBe(1);
    expect(count("/me/timesheets")).toBe(1);
    expect(count("/me/holidays")).toBe(2); // this year and next, once each
  });

  it("says what is known of the day before the first check-in, instead of an empty card (IMP-418)", async () => {
    const { container } = render(<Dashboard api={api().api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    expect((await within(today).findByText("First check-in")).nextSibling?.textContent).toBe("Not yet");
    expect(within(today).getByText("Worked today").nextSibling?.textContent).toBe("0h 0m");
    // Where the person works, not where they are: nothing has been recorded yet.
    expect(within(today).getByText("Office").nextSibling?.textContent).toBe("Chennai head office");
    expect(within(today).queryByText("Location")).toBeNull();
    // On a phone or tablet the card is as tall as its content, so these facts would only push the page down.
    expect(within(today).getByText("First check-in").closest(".datt-row")?.className.split(" ")).toContain("datt-wait");
    expect(readFileSync("features/dashboard/dashboard.css", "utf8")).toMatch(/@media \(max-width: 1023\.98px\) \{ \.ac-dash \.datt-wait \{ display: none; \} \}/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sets the projects and the pinned posts beside the notifications, so no card is stretched mostly empty (IMP-419)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    const projects = screen.getByRole("region", { name: "Assigned projects" });
    const pinned = screen.getByRole("region", { name: "Pinned announcements" });
    const notes = screen.getByRole("region", { name: "Recent notifications" });
    expect(pinned.parentElement).toBe(projects.parentElement);
    expect(notes.parentElement).toBe(projects.parentElement?.parentElement);
  });

  it("says when next year's holidays could not be read, rather than that they are not published (IMP-419)", async () => {
    render(<Dashboard api={api({ nextYear: 500 }).api} {...props} />);
    const next = await screen.findByRole("link", { name: /^Next holiday/ });
    expect(within(next).getByText("2027 list")).toBeTruthy();
    expect(within(next).getByText("Could not be loaded")).toBeTruthy();
    expect(within(next).queryByText("Not published yet")).toBeNull();
  });

  it("puts the retention reminder after every card, never between them (IMP-418; Z-42, D-19)", async () => {
    render(<Dashboard api={api().api} {...props} canManageSettings />);
    const reminder = await screen.findByRole("region", { name: "No data retention period is set" });
    const rows = screen.getByTestId("dash-rows");
    expect(rows.contains(reminder)).toBe(true);
    expect(rows.lastElementChild).toBe(reminder);
  });

  it("sends one check-in for a double click (CL-DASH-1 #5)", async () => {
    const { api: client, calls } = api();
    render(<Dashboard api={client} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    const button = await within(today).findByRole("button", {
      name: "Check in",
    });
    // Two clicks in the same tick, before React can disable the button.
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await within(today).findByText("Checked in at 09:10")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").length).toBe(1);
  });

  it("follows the export's cards (UX-A-018 to UX-A-027)", async () => {
    const { container } = render(<Dashboard api={api().api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    // UX-A-018: the header is "Today" and the status pill; no date note and no module link.
    expect(within(today).queryByText("Saturday, 12 Dec 2026")).toBeNull();
    const check = await within(today).findByRole("button", { name: "Check in" });
    expect(within(today).queryByRole("link", { name: "Attendance" })).toBeNull();
    // UX-A-019: the main action leads with its icon.
    expect(check.querySelector("svg.lucide-log-in")).not.toBeNull();
    // UX-A-020: the history link is the export's clock.
    expect(within(today).getByRole("link", { name: "Attendance history" }).querySelector("svg.lucide-clock")).not.toBeNull();
    // UX-A-021: the leave tile shows a calendar, the timesheet tile a clipboard list.
    const leave = await screen.findByRole("link", { name: /Leave balance\s*13\.5 days/ });
    expect(leave.querySelector("svg.lucide-calendar")).not.toBeNull();
    const sheet = screen.getByRole("link", { name: /Timesheet this week/ });
    expect(sheet.querySelector("svg.lucide-clipboard-list")).not.toBeNull();
    // UX-A-024, changed by the owner on 2026-12-29 (IMP-418): the leave balance is shown once, by the
    // hero's tile; the way to apply for leave is on the requests card.
    expect(screen.queryByRole("region", { name: "Leave balance" })).toBeNull();
    expect(screen.getAllByText("Leave balance")).toHaveLength(1);
    const requests = screen.getByRole("region", { name: "Timesheets & requests" });
    expect(within(requests).getByRole("link", { name: "Apply for leave" }).getAttribute("href")).toBe("/leave?apply=1");
    // UX-A-026: the project's code in the tile, not an icon.
    const projects = screen.getByRole("region", { name: "Assigned projects" });
    const tile = (await within(projects).findByText("POS Modernisation")).closest("li")!.querySelector("[aria-hidden=true]")!;
    expect(tile.textContent).toBe("POS");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the check-out action with its icon once checked in (UX-A-019)", async () => {
    render(<Dashboard api={api().api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    await userEvent.click(await within(today).findByRole("button", { name: "Check in" }));
    const out = await within(today).findByRole("button", { name: "Check out" });
    expect(out.querySelector("svg.lucide-log-out")).not.toBeNull();
  });

  it("shows the leave card's own error when only its load fails (CL-DASH-1 #2)", async () => {
    render(<Dashboard api={api({ balances: 500 }).api} {...props} />);
    const alerts = await screen.findAllByText(
      /leave balance could not be loaded/i,
    );
    expect(alerts.length).toBe(1);
  });

  it("advances the time worked each minute while checked in (CX-DASH-1)", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-12T05:00:00Z"));
    try {
      const { api: client } = api();
      render(<Dashboard api={client} {...props} />);
      const today = screen.getByRole("region", { name: "Today" });
      await userEvent.click(await within(today).findByRole("button", { name: "Check in" }));
      const worked = await within(today).findByText("Worked so far");
      expect(worked.nextSibling?.textContent).toBe("1h 20m");
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(worked.nextSibling?.textContent).toBe("1h 21m");
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks in from the Today card", async () => {
    const { api: client, calls } = api();
    render(<Dashboard api={client} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    expect(await within(today).findByText("Not checked in yet")).toBeTruthy();
    await userEvent.click(
      within(today).getByRole("button", { name: "Check in" }),
    );
    expect(await within(today).findByText("Checked in at 09:10")).toBeTruthy();
    expect(
      within(today).getByRole("button", { name: "Check out" }),
    ).toBeTruthy();
    // The design's facts: first check-in, time worked, last check-out.
    expect(within(today).getByText("First check-in").nextSibling?.textContent).toBe("09:10");
    expect(within(today).getByText("Worked so far")).toBeTruthy();
    expect(within(today).getByText("Last check-out").nextSibling?.textContent).toBe("Not yet");
    expect(within(today).getByRole("link", { name: "Attendance history" }).getAttribute("href")).toBe("/attendance");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      direction: "in",
    });
  });

  it("keeps the other cards when one fails, and offers a retry", async () => {
    render(<Dashboard api={api({ balances: 500 }).api} {...props} />);
    expect(
      await screen.findByText(/leave balance could not be loaded/i),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(
      await screen.findByRole("link", { name: /Timesheet this week/ }),
    ).toBeTruthy();
  });

  it("shows only the account's cards to a user without an employee record", async () => {
    const { api: client, calls } = api();
    render(<Dashboard api={client} {...props} hasEmployee={false} />);
    expect(await screen.findByText("Your leave was approved")).toBeTruthy();
    expect(screen.getByText(/no employee record/i)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Today" })).toBeNull();
    // CL-DASH-1 #6: not even the profile is asked for.
    expect(
      calls.some(
        (c) =>
          c.url.startsWith("/me/leave") ||
          c.url.startsWith("/me/attendance") ||
          c.url === "/me/profile",
      ),
    ).toBe(false);
  });
});
