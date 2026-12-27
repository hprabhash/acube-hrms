// UX-B-028, UX-B-029, UX-B-030, UX-B-032 (Holidays.dc.html L1062-1215): the editor's header card
// holds the year and the actions, the status card's note links to the tentative dates, the
// calendars the page reads give the per-branch cards, the branch tabs and the matrix, and the
// viewer gets the status card and the year at a glance.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";

type Hol = { id: string; date: string; name: string; type: "national" | "festival" | "regional" | "company"; tentative: boolean; optional: boolean };
type Cal = { id: string; year: number; status: "draft" | "published"; publishedAt: string | null; branch: { id: string; name: string } | null; holidays: Hol[] };

const hol = (id: string, date: string, name: string, over: Partial<Hol> = {}): Hol => ({ id, date, name, type: "national", tentative: false, optional: false, ...over });

const org27: Cal = {
  id: "c27",
  year: 2027,
  status: "draft",
  publishedAt: null,
  branch: null,
  holidays: [
    hol("h1", "2027-01-26", "Republic Day"),
    hol("h2", "2027-03-10", "Idul Fitr", { type: "festival", tentative: true }),
    // 15 August 2027 is a Sunday.
    hol("h3", "2027-08-15", "Independence Day"),
    hol("h4", "2027-09-04", "Vinayaka Chaturthi", { type: "festival", optional: true }),
  ],
};
const chennai27: Cal = {
  id: "cb27",
  year: 2027,
  status: "draft",
  publishedAt: null,
  branch: { id: "b1", name: "Chennai" },
  holidays: [hol("h5", "2027-01-15", "Pongal", { type: "regional" }), hol("h6", "2027-04-14", "Tamil New Year", { type: "regional" })],
};
const bengaluru27: Cal = {
  id: "cc27",
  year: 2027,
  status: "published",
  publishedAt: "2026-12-12T04:00:00Z",
  branch: { id: "b2", name: "Bengaluru" },
  holidays: [hol("h7", "2027-11-01", "Kannada Rajyotsava", { type: "regional" }), hol("h8", "2027-04-14", "Tamil New Year", { type: "regional" })],
};
const branches = [
  { id: "b1", code: "CHN", name: "Chennai", city: null, state: "Tamil Nadu", status: "active", version: '"1"' },
  { id: "b2", code: "BLR", name: "Bengaluru", city: null, state: "Karnataka", status: "active", version: '"1"' },
  { id: "b3", code: "OLD", name: "Closed office", city: null, state: null, status: "inactive", version: '"1"' },
];

function server(cals: Cal[], branchList: unknown = branches) {
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/branches") return branchList === null ? [403, { status: 403 }] : [200, { data: branchList }];
    if (c.method === "GET" && c.url === "/holiday-calendars") return [200, { data: cals }];
    return [500];
  });
}
const editor = (cals: Cal[], year = 2027, branchList?: unknown) => render(<HolidayCalendarEditor api={server(cals, branchList).api} initialYear={year} timeZone="Asia/Kolkata" />);
/** The page header card: the card that holds the page's h1. */
const headerCard = () => screen.getByRole("heading", { level: 1, name: "Holiday calendar" }).closest<HTMLElement>('[class~="rounded-[14px]"]')!;

describe("Holiday calendar editor: the header card (UX-B-028)", () => {
  it("draws the page header with the year and the calendar's actions in it", async () => {
    const { container } = editor([org27, chennai27, bengaluru27]);
    await screen.findByRole("list", { name: "Holidays in 2027" });
    const head = within(headerCard());
    const year = head.getByLabelText("Year") as HTMLSelectElement;
    expect(year.value).toBe("2027");
    // The design's compact 32px select, its label for screen readers only.
    expect(year.className).toMatch(/\bh-8\b/);
    expect(head.getByText("Year").className).toMatch(/sr-only/);
    expect(head.getByRole("button", { name: "Copy to 2028" })).toBeTruthy();
    expect(head.getByRole("button", { name: "Add holiday" })).toBeTruthy();
    expect(head.getByRole("button", { name: "Publish 2027" })).toBeTruthy();
    // Nowhere else on the page.
    expect(screen.getAllByRole("button", { name: "Add holiday" })).toHaveLength(1);
    expect(screen.queryByLabelText("Calendar")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps the header while the calendars load and when they fail", async () => {
    const { api } = routedApi(() => [500]);
    render(<HolidayCalendarEditor api={api} initialYear={2027} timeZone="Asia/Kolkata" />);
    expect(screen.getByRole("heading", { level: 1, name: "Holiday calendar" })).toBeTruthy();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Holiday calendar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add holiday" })).toBeNull();
  });

  it("offers no calendar action a published calendar does not take", async () => {
    editor([{ ...org27, status: "published", publishedAt: "2026-12-12T04:00:00Z" }, { ...org27, id: "c28", year: 2028, holidays: [] }]);
    await screen.findByRole("list", { name: "Holidays in 2027" });
    const head = within(headerCard());
    expect(head.queryByRole("button", { name: "Add holiday" })).toBeNull();
    expect(head.queryByRole("button", { name: /^Publish/ })).toBeNull();
    // 2028 is already started.
    expect(head.queryByRole("button", { name: /^Copy to/ })).toBeNull();
  });
});

describe("Holiday calendar editor: the note's review link (UX-B-029)", () => {
  it("takes the reader to the first tentative holiday", async () => {
    const user = userEvent.setup();
    editor([org27]);
    const status = await screen.findByRole("region", { name: "2027 calendar status" });
    await user.click(within(status).getByRole("button", { name: "Review 1 tentative" }));
    const row = screen.getByText("Idul Fitr").closest("li")!;
    expect(document.activeElement).toBe(row);
  });

  it("goes back to the list from the matrix first", async () => {
    const user = userEvent.setup();
    editor([org27]);
    await user.click(await screen.findByRole("radio", { name: "Branch matrix" }));
    expect(screen.queryByRole("list", { name: "Holidays in 2027" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Review 1 tentative" }));
    expect(document.activeElement).toBe(within(screen.getByRole("list", { name: "Holidays in 2027" })).getByText("Idul Fitr").closest("li"));
  });

  it("shows no link when no date is tentative", async () => {
    editor([{ ...org27, holidays: [org27.holidays[0]!] }]);
    await screen.findByRole("region", { name: "2027 calendar status" });
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
  });
});

describe("Holiday calendar editor: holidays per branch and the branch tabs (UX-B-030)", () => {
  it("counts each branch's holidays from the calendars already read", async () => {
    const a = server([org27, chennai27, bengaluru27]);
    render(<HolidayCalendarEditor api={a.api} initialYear={2027} timeZone="Asia/Kolkata" />);
    const cards = await screen.findByRole("region", { name: "Holidays per branch" });
    // Active branches only.
    expect(within(cards).getAllByRole("button")).toHaveLength(2);
    const chennai = within(cards).getByRole("button", { name: /Chennai/ });
    // Three for everyone that are not optional, and two of Chennai's own.
    expect(within(chennai).getByText("5")).toBeTruthy();
    expect(chennai.textContent).toContain("CHN");
    expect(chennai.textContent).toContain("Tamil Nadu");
    expect(chennai.textContent).toContain("3 common · 2 branch-specific · 1 optional · 1 on weekends");
    expect(chennai.getAttribute("aria-pressed")).toBe("false");
    // One read of the calendars and one of the branches, none per branch (and the leave policy
    // once, for the Holiday policy panel's limit, UX-B-032).
    expect(a.calls.filter((c) => c.method === "GET").map((c) => c.url).sort()).toEqual(["/branches", "/holiday-calendars", "/leave/policy"]);
  });

  it("has a tab for every calendar of the year, with counts, and one panel", async () => {
    const user = userEvent.setup();
    const { container } = editor([org27, chennai27, bengaluru27]);
    const tabs = await screen.findByRole("tablist", { name: "Filter by branch" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All7", "Common4", "Chennai2", "Bengaluru2", "Optional1"]);
    const common = within(tabs).getByRole("tab", { name: /Common/ });
    expect(common.getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    for (const t of within(tabs).getAllByRole("tab")) expect(t.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(common.id);

    // A branch tab is that branch's calendar: its holidays, and the actions act on it.
    await user.click(within(tabs).getByRole("tab", { name: /Chennai/ }));
    const list = screen.getByRole("list", { name: "Holidays in 2027" });
    expect(within(list).getByText("Pongal")).toBeTruthy();
    expect(within(list).queryByText("Republic Day")).toBeNull();
    expect(screen.getByRole("region", { name: "2027 calendar status" }).textContent).toContain("2027 calendar · Chennai");
    expect(within(screen.getByRole("region", { name: "Holidays per branch" })).getByRole("button", { name: /Chennai/ }).getAttribute("aria-pressed")).toBe("true");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("moves between the tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    editor([org27, chennai27, bengaluru27]);
    const tabs = await screen.findByRole("tablist", { name: "Filter by branch" });
    within(tabs).getByRole("tab", { name: /Common/ }).focus();
    await user.keyboard("{ArrowRight}");
    const chennai = within(tabs).getByRole("tab", { name: /Chennai/ });
    expect(chennai.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(chennai);
    await user.keyboard("{Home}");
    expect(within(tabs).getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("a branch card opens that branch's tab, and closes it again", async () => {
    const user = userEvent.setup();
    editor([org27, chennai27, bengaluru27]);
    const cards = await screen.findByRole("region", { name: "Holidays per branch" });
    await user.click(within(cards).getByRole("button", { name: /Bengaluru/ }));
    expect(screen.getByRole("tab", { name: /Bengaluru/ }).getAttribute("aria-selected")).toBe("true");
    expect(within(screen.getByRole("list", { name: "Holidays in 2027" })).getByText("Kannada Rajyotsava")).toBeTruthy();
    await user.click(within(cards).getByRole("button", { name: /Bengaluru/ }));
    expect(screen.getByRole("tab", { name: /Common/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("All shows the year across the calendars, read only, saying where each holiday applies", async () => {
    const user = userEvent.setup();
    editor([org27, chennai27, bengaluru27]);
    await user.click(await screen.findByRole("tab", { name: /All/ }));
    const list = screen.getByRole("list", { name: "Holidays in 2027" });
    expect(within(within(list).getByText("Republic Day").closest("li")!).getByText("All branches")).toBeTruthy();
    // The same day in two branch calendars is one holiday with both branches.
    expect(within(list).getAllByText("Tamil New Year")).toHaveLength(1);
    const tny = within(within(list).getByText("Tamil New Year").closest("li")!);
    expect(tny.getByText("Chennai")).toBeTruthy();
    expect(tny.getByText("Bengaluru")).toBeTruthy();
    // No calendar is chosen, so nothing here changes one.
    expect(screen.queryByRole("button", { name: "Add holiday" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole("region", { name: "2027 calendar status" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: /Optional/ }));
    const optional = screen.getByRole("list", { name: "Holidays in 2027" });
    expect(within(optional).getByText("Vinayaka Chaturthi")).toBeTruthy();
    expect(within(optional).queryByText("Republic Day")).toBeNull();
  });

  it("draws the branch matrix from the same calendars", async () => {
    const user = userEvent.setup();
    const a = server([org27, chennai27, bengaluru27]);
    const { container } = render(<HolidayCalendarEditor api={a.api} initialYear={2027} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("tab", { name: /All/ }));
    const view = screen.getByRole("radiogroup", { name: "View" });
    expect((within(view).getByRole("radio", { name: "List" }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
    await user.click(within(view).getByRole("radio", { name: "Branch matrix" }));
    const table = screen.getByRole("table", { name: "Which branches observe each holiday" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Holiday", "Chennai", "Bengaluru", "Coverage"]);
    const row = (name: string) => within(within(table).getByRole("rowheader", { name: new RegExp(name) }).closest("tr")!);
    expect(row("Republic Day").getAllByRole("cell").map((c) => c.textContent)).toEqual(["Observed", "Observed", "Common"]);
    expect(row("Pongal").getAllByRole("cell").map((c) => c.textContent)).toEqual(["Observed", "Not observed", "1 branch"]);
    expect(row("Tamil New Year").getAllByRole("cell").map((c) => c.textContent)).toEqual(["Observed", "Observed", "2 branches"]);
    // Read only: the API has no operation that moves a holiday between calendars.
    expect(within(table).queryByRole("checkbox")).toBeNull();
    // The matrix reads nothing more: the calendars, the branches and the policy panel's limit.
    expect(a.calls.filter((c) => c.method === "GET").map((c) => c.url).sort()).toEqual(["/branches", "/holiday-calendars", "/leave/policy"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("without access to branches, shows the organisation's calendar alone", async () => {
    editor([org27], 2027, null);
    const tabs = await screen.findByRole("tablist", { name: "Filter by branch" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["All4", "Common4", "Optional1"]);
    expect(screen.queryByRole("region", { name: "Holidays per branch" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Branch matrix" })).toBeNull();
  });
});

describe("My holidays: the status card and the year at a glance (UX-B-032)", () => {
  const mine = [
    hol("h1", "2026-01-26", "Republic Day"),
    hol("h2", "2026-03-20", "Idul Fitr", { type: "festival", tentative: true }),
    hol("h3", "2026-08-15", "Independence Day"),
    hol("h4", "2026-09-14", "Vinayaka Chaturthi", { type: "festival", optional: true }),
  ];

  it("shows the published calendar's status with its counts", async () => {
    const { api } = routedApi(() => [200, { data: mine }]);
    const { container } = render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
    const status = await screen.findByRole("region", { name: "2026 calendar status" });
    expect(within(status).getByRole("heading", { level: 2, name: "2026 holiday calendar" })).toBeTruthy();
    expect(within(status).getByText("Published")).toBeTruthy();
    const stat = (k: string) => within(status).getByText(k).closest("div")!.textContent;
    expect(stat("Holidays")).toBe("Holidays3");
    expect(stat("Tentative")).toBe("Tentative1");
    expect(stat("Optional")).toBe("Optional1");
    expect(await axeViolations(container)).toEqual([]);
  });

  // Holidays.dc.html L1083-1085: the viewer's primary action sits in the header card.
  it("puts Add to my calendar in the header card, beside the year links", async () => {
    const { api } = routedApi(() => [200, { data: mine }]);
    const { container } = render(
      <MyHolidays api={api} year={2026} today="2026-03-01" header={{ title: "Holidays 2026", description: "Holidays for your branch and the whole organisation.", actions: <a href="/holidays?year=2027">2027</a> }} />,
    );
    const card = screen.getByRole("heading", { level: 1, name: "Holidays 2026" }).closest('[class~="rounded-[14px]"]') as HTMLElement;
    // While the list loads: the header and the year link, no calendar file yet.
    expect(within(card).getByRole("link", { name: "2027" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Add to my calendar" })).toBeNull();
    await screen.findByRole("region", { name: "2026 calendar status" });
    expect(within(card).getByRole("button", { name: "Add to my calendar" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add to my calendar" })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps the header when no calendar is published or the list cannot be read", async () => {
    const empty = render(<MyHolidays api={routedApi(() => [200, { data: [] }]).api} year={2026} today="2026-03-01" header={{ title: "Holidays 2026", description: "Yours." }} />);
    expect(await screen.findByText("No holidays published for 2026")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Holidays 2026" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to my calendar" })).toBeNull();
    empty.unmount();
    render(<MyHolidays api={routedApi(() => [500, { status: 500 }]).api} year={2026} today="2026-03-01" header={{ title: "Holidays 2026", description: "Yours." }} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Holidays 2026" })).toBeTruthy();
  });

  it("draws the year at a glance from the holidays already loaded", async () => {
    const { api, calls } = routedApi(() => [200, { data: mine }]);
    render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
    const glance = await screen.findByRole("region", { name: "Year at a glance" });
    const months = within(glance).getAllByRole("listitem");
    expect(months).toHaveLength(12);
    expect(months[0]!.textContent).toBe("Jan26");
    expect(months[1]!.textContent).toBe("Feb");
    expect(months[7]!.textContent).toBe("Aug15");
    // Each day carries its holiday's name, and an optional day is drawn apart.
    expect(within(months[0]!).getByText("26").getAttribute("title")).toBe("Republic Day");
    expect(within(months[8]!).getByText("14").className).toMatch(/border-dashed/);
    expect(glance.textContent).toContain("Holiday");
    expect(glance.textContent).toContain("Optional");
    expect(calls).toHaveLength(1);
  });

  // Holidays.dc.html L1216-1240: the rules the product enforces, the viewer's own optional count.
  it("shows the holiday policy, with the viewer's optional holidays chosen of the limit", async () => {
    const { api } = routedApi(() => [200, { data: mine, optionalHolidays: { limit: 2, chosen: 1, leaveTypeId: "t-opt" } }]);
    const { container } = render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
    const policy = await screen.findByRole("region", { name: "Holiday policy" });
    expect(within(policy).getByText("Optional holidays").parentElement!.textContent).toBe("Optional holidays1 / 2 chosen");
    expect(policy.textContent).toContain("Each employee can choose 2 optional holidays a year, by a request approved like leave.");
    expect(within(policy).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Company-wide holidaysObserved by every branch, new ones too",
      "Leave and payNot counted as leave or loss of pay",
      "Tentative datesHR confirms or moves them; leave is counted again",
    ]);
    // No invented rule: the design's weekend line is not drawn, and a viewer cannot edit.
    expect(policy.textContent).not.toMatch(/weekend/i);
    expect(within(policy).queryByRole("link")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leaves the optional part out when choosing optional holidays is not set up", async () => {
    const { api } = routedApi(() => [200, { data: mine, optionalHolidays: { limit: 2, chosen: 0, leaveTypeId: null } }]);
    render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
    const policy = await screen.findByRole("region", { name: "Holiday policy" });
    expect(within(policy).queryByText("Optional holidays")).toBeNull();
    expect(within(policy).getAllByRole("listitem")).toHaveLength(3);
  });
});

describe("Holiday calendar editor: the holiday policy (UX-B-032)", () => {
  function withPolicy(policy: [number, unknown?]) {
    return routedApi((c) => {
      if (c.method === "GET" && c.url === "/branches") return [200, { data: branches }];
      if (c.method === "GET" && c.url === "/holiday-calendars") return [200, { data: [org27, chennai27] }];
      if (c.method === "GET" && c.url === "/leave/policy") return policy;
      return [500];
    });
  }

  it("shows the optional-holiday limit from the leave policy, with a link to edit it there", async () => {
    render(<HolidayCalendarEditor api={withPolicy([200, { optionalHolidayLimit: 2 }]).api} initialYear={2027} timeZone="Asia/Kolkata" />);
    const policy = await screen.findByRole("region", { name: "Holiday policy" });
    expect(within(policy).getByText("Optional holidays").parentElement!.textContent).toBe("Optional holidays2 / 1");
    expect(within(policy).getByRole("link", { name: "Edit the optional-holiday limit in the leave policy" }).getAttribute("href")).toBe("/hr/leave?tab=policy");
  });

  it("without the leave policy, draws the rules alone", async () => {
    render(<HolidayCalendarEditor api={withPolicy([403, { status: 403 }]).api} initialYear={2027} timeZone="Asia/Kolkata" />);
    const policy = await screen.findByRole("region", { name: "Holiday policy" });
    expect(within(policy).queryByText("Optional holidays")).toBeNull();
    expect(within(policy).queryByRole("link")).toBeNull();
    expect(within(policy).getAllByRole("listitem")).toHaveLength(3);
  });
});
