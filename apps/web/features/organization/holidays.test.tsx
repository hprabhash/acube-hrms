// Holiday calendar (03-08 HR editor; HR-015) and My holidays (01-06; PORT-003).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";

type Cal = { id: string; year: number; status: "draft" | "published"; publishedAt: string | null; branch: { id: string; name: string } | null; holidays: { id: string; date: string; name: string }[] };

const published: Cal = {
  id: "c26",
  year: 2026,
  status: "published",
  publishedAt: "2026-01-02T04:00:00Z",
  branch: null,
  holidays: [
    { id: "h1", date: "2026-01-26", name: "Republic Day" },
    { id: "h2", date: "2026-08-15", name: "Independence Day" },
  ],
};
const draft: Cal = { id: "c27", year: 2027, status: "draft", publishedAt: null, branch: null, holidays: [{ id: "h3", date: "2027-01-26", name: "Republic Day" }] };

function server(initial: Cal[], branches = [{ id: "b1", code: "CHN", name: "Chennai", city: null, state: "Tamil Nadu", status: "active", version: '"1"' }]) {
  let cals = initial.map((c) => ({ ...c, holidays: [...c.holidays] }));
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/branches") return [200, { data: branches }];
    if (c.method === "GET" && c.url === "/holiday-calendars") return [200, { data: cals }];
    if (c.method === "POST" && c.url === "/holiday-calendars") {
      const b = c.body as { year: number; branchId?: string };
      if (cals.some((x) => x.year === b.year && (x.branch?.id ?? null) === (b.branchId ?? null))) return [409, { status: 409, code: "calendar_exists" }];
      const cal: Cal = { id: `c${cals.length + 100}`, year: b.year, status: "draft", publishedAt: null, branch: b.branchId ? { id: b.branchId, name: "Chennai" } : null, holidays: [] };
      cals = [...cals, cal];
      return [201, cal];
    }
    const one = c.url.match(/^\/holiday-calendars\/([^/]+)\/holidays\/([^/]+)$/);
    if (one) {
      const cal = cals.find((x) => x.id === one[1])!;
      if (cal.status === "published") return [409, { status: 409, code: "calendar_published" }];
      if (!cal.holidays.some((x) => x.id === one[2])) return [404, { status: 404 }];
      if (c.method === "DELETE") {
        cal.holidays = cal.holidays.filter((x) => x.id !== one[2]);
        return [200, cal];
      }
      const h = c.body as { date: string; name: string };
      if (cal.holidays.some((x) => x.date === h.date && x.id !== one[2])) return [409, { status: 409, code: "date_taken" }];
      cal.holidays = cal.holidays.map((x) => (x.id === one[2] ? { id: x.id, ...h } : x)).sort((a, b) => a.date.localeCompare(b.date));
      return [200, cal];
    }
    const m = c.url.match(/^\/holiday-calendars\/([^/]+)\/(holidays|publish)$/);
    if (m && c.method === "POST") {
      const cal = cals.find((x) => x.id === m[1])!;
      if (cal.status === "published") return [409, { status: 409, code: "calendar_published" }];
      if (m[2] === "holidays") {
        const h = c.body as { date: string; name: string };
        if (!h.date.startsWith(String(cal.year))) return [422, { status: 422, errors: [{ pointer: "/date", code: "wrong_year" }] }];
        if (cal.holidays.some((x) => x.date === h.date)) return [409, { status: 409, code: "date_taken" }];
        cal.holidays = [...cal.holidays, { id: `h${Math.random()}`, ...h }].sort((a, b) => a.date.localeCompare(b.date));
        return [201, cal];
      }
      cal.status = "published";
      cal.publishedAt = "2026-12-11T05:00:00Z";
      return [200, cal];
    }
    return [500];
  });
}

const editor = (a: ReturnType<typeof server>, year = 2027) => render(<HolidayCalendarEditor api={a.api} initialYear={year} timeZone="Asia/Kolkata" />);

describe("HolidayCalendarEditor", () => {
  it("shows a draft calendar grouped by month, with weekday tiles", async () => {
    const { container } = editor(server([published, draft]));
    expect((await screen.findByText(/Draft/)).textContent).toBeTruthy();
    expect(screen.getByText(/not yet visible to employees/)).toBeTruthy();
    const list = screen.getByRole("list", { name: "Holidays in 2027" });
    expect(within(list).getByText("Republic Day")).toBeTruthy();
    expect(within(list).getByText("Tuesday, 26 January 2027")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /January 2027/ })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks a holiday that falls on a weekend", async () => {
    editor(server([published]), 2026);
    // 15 August 2026 is a Saturday.
    expect(await screen.findByText(/falls on a weekend/)).toBeTruthy();
  });

  it("switches year and shows a published calendar read-only", async () => {
    const user = userEvent.setup();
    editor(server([published, draft]));
    await screen.findByRole("list", { name: "Holidays in 2027" });
    await user.selectOptions(screen.getByLabelText("Year"), "2026");
    expect(await screen.findByText(/Published/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add holiday" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Publish/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete / })).toBeNull();
  });

  // IMP-223 (KL-71): a draft's holiday can be corrected or removed.
  it("corrects a draft holiday's name and date", async () => {
    const user = userEvent.setup();
    const a = server([{ ...draft, holidays: [...draft.holidays, { id: "h4", date: "2027-08-14", name: "Independance Day" }] }]);
    editor(a);
    await user.click(await screen.findByRole("button", { name: "Edit Independance Day" }));
    const dialog = screen.getByRole("dialog", { name: "Edit holiday" });
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("Independance Day");
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.type(within(dialog).getByLabelText("Name"), "Independence Day");
    await user.clear(within(dialog).getByLabelText("Date"));
    await user.type(within(dialog).getByLabelText("Date"), "2027-01-26");
    await user.click(within(dialog).getByRole("button", { name: "Save holiday" }));
    expect(await within(dialog).findByText("This date already has a holiday.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Date"));
    await user.type(within(dialog).getByLabelText("Date"), "2027-08-15");
    await user.click(within(dialog).getByRole("button", { name: "Save holiday" }));
    expect(await screen.findByText("Sunday, 15 August 2027")).toBeTruthy();
    expect(screen.getByText("Independence Day")).toBeTruthy();
    const put = a.calls.filter((c) => c.method === "PUT").at(-1)!;
    expect(put.url).toBe("/holiday-calendars/c27/holidays/h4");
    // Z-35a (D-25 (1), (3)): a correction also sends the type and the tentative mark, as they were.
    expect(put.body).toEqual({ date: "2027-08-15", name: "Independence Day", type: "company", tentative: false });
  });

  it("deletes a draft holiday after confirming", async () => {
    const user = userEvent.setup();
    const a = server([draft]);
    editor(a);
    await user.click(await screen.findByRole("button", { name: "Delete Republic Day" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Republic Day?" });
    expect(within(dialog).getByText(/Tuesday, 26 January 2027/)).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No holidays yet")).toBeTruthy();
    expect(a.calls.some((c) => c.method === "DELETE" && c.url === "/holiday-calendars/c27/holidays/h3")).toBe(true);
  });

  it("adds a holiday to the draft and refuses a date outside the year", async () => {
    const user = userEvent.setup();
    const a = server([draft]);
    editor(a);
    await user.click(await screen.findByRole("button", { name: "Add holiday" }));
    const dialog = screen.getByRole("dialog", { name: "Add holiday" });
    await user.type(within(dialog).getByLabelText("Name"), "Pongal");
    await user.type(within(dialog).getByLabelText("Date"), "2026-01-15");
    await user.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    expect(await within(dialog).findByText("The date must fall in the calendar's year.")).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Date"));
    await user.type(within(dialog).getByLabelText("Date"), "2027-01-15");
    await user.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    expect(await screen.findByText("Friday, 15 January 2027")).toBeTruthy();
    // Z-35a, Z-35b (D-25 (1) to (3)): a new holiday also carries its type, tentative mark and optional
    // mark (company, confirmed and for everyone unless chosen).
    expect(a.calls.filter((c) => c.method === "POST" && c.url.endsWith("/holidays")).at(-1)?.body).toEqual({
      date: "2027-01-15",
      name: "Pongal",
      type: "company",
      tentative: false,
      optional: false,
    });
  });

  it("says when a date already has a holiday", async () => {
    const user = userEvent.setup();
    editor(server([draft]));
    await user.click(await screen.findByRole("button", { name: "Add holiday" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Again");
    await user.type(within(dialog).getByLabelText("Date"), "2027-01-26");
    await user.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    expect(await within(dialog).findByText("This date already has a holiday.")).toBeTruthy();
  });

  it("publishes after confirming", async () => {
    const user = userEvent.setup();
    const a = server([draft]);
    editor(a);
    await user.click(await screen.findByRole("button", { name: "Publish 2027" }));
    const dialog = screen.getByRole("dialog", { name: "Publish the 2027 calendar?" });
    // Z-30c (D-20 (4)): publishing recounts the year's pending and not-yet-started approved leave.
    expect(within(dialog).getByText(/Pending leave and approved leave not yet started in 2027 are counted again, and the people affected are told\./)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/Published/)).toBeTruthy();
    expect(a.calls.some((c) => c.url === "/holiday-calendars/c27/publish")).toBe(true);
  });

  it("starts a calendar for a year that has none, for the whole organisation or a branch", async () => {
    const user = userEvent.setup();
    const a = server([published]);
    editor(a, 2028);
    expect(await screen.findByText("No 2028 calendar yet")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Start 2028 calendar" }));
    expect(await screen.findByText("No holidays yet")).toBeTruthy();
    expect(a.calls.find((c) => c.method === "POST")?.body).toEqual({ year: 2028 });

    // UX-B-030: the calendar is chosen with the branch tabs.
    await user.click(screen.getByRole("tab", { name: /Chennai/ }));
    await user.click(await screen.findByRole("button", { name: "Start 2028 calendar" }));
    expect(a.calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ year: 2028, branchId: "b1" });
  });
});

describe("HolidayCalendarEditor without branch access", () => {
  it("says branch calendars need access to branches", async () => {
    const a = server([draft]);
    const { api } = routedApi((c) => (c.url === "/branches" ? [403, { status: 403 }] : [200, { data: [draft] }]));
    void a;
    render(<HolidayCalendarEditor api={api} initialYear={2027} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText(/Branch calendars need access to branches/)).toBeTruthy();
  });
});

describe("MyHolidays", () => {
  it("lists the year's holidays, with upcoming ones marked", async () => {
    const { api, calls } = routedApi(() => [200, { data: published.holidays }]);
    const { container } = render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
    const list = await screen.findByRole("list", { name: "Holidays in 2026" });
    // UX-B-032: grouped by month, so each month is a list item holding its holidays' list.
    expect(within(list).getAllByRole("heading", { level: 3 }).length).toBeGreaterThan(0);
    expect(within(list).getAllByRole("listitem").filter((li) => !li.querySelector("h3"))).toHaveLength(2);
    expect(container.textContent).toMatch("Next: Independence Day on Saturday, 15 August 2026");
    expect(calls[0]).toMatchObject({ url: "/me/holidays", search: "?year=2026" });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("downloads the year's holidays as a calendar file (PORT-003)", async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      blobs.push(b as Blob);
      return "blob:holidays";
    });
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      const { api } = routedApi(() => [200, { data: published.holidays }]);
      render(<MyHolidays api={api} year={2026} today="2026-03-01" />);
      await user.click(await screen.findByRole("button", { name: "Add to my calendar" }));
      expect((await screen.findByRole("status", { name: "Calendar file downloaded" })).textContent).toContain("Holidays_2026.ics downloaded. Open it to add every holiday to Outlook or Google Calendar.");
      expect(blobs[0]!.type).toBe("text/calendar;charset=utf-8");
      const text = await blobs[0]!.text();
      expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
      expect(click).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:holidays"), { timeout: 3000 });
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    }
  });

  it("explains an empty year", async () => {
    const { api } = routedApi(() => [200, { data: [] }]);
    render(<MyHolidays api={api} year={2027} today="2026-12-11" />);
    expect(await screen.findByText("No holidays published for 2027")).toBeTruthy();
  });
});
