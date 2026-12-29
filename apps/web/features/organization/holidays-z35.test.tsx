// Z-35a (owner decision D-25 (1), (3), (4), (5)): holiday types, tentative dates confirmed or
// moved, copying a calendar to the next year and adding a holiday to several branch calendars.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HolidayCalendarEditor, MyHolidays } from "./holidays";

type Hol = { id: string; date: string; name: string; type: "national" | "festival" | "regional" | "company"; tentative: boolean };
type Cal = { id: string; year: number; status: "draft" | "published"; publishedAt: string | null; branch: { id: string; name: string } | null; holidays: Hol[] };

const org27: Cal = {
  id: "c27",
  year: 2027,
  status: "draft",
  publishedAt: null,
  branch: null,
  holidays: [
    { id: "h1", date: "2027-01-26", name: "Republic Day", type: "national", tentative: false },
    { id: "h2", date: "2027-03-10", name: "Idul Fitr", type: "festival", tentative: true },
  ],
};
const chennai27: Cal = { id: "cb27", year: 2027, status: "draft", publishedAt: null, branch: { id: "b1", name: "Chennai" }, holidays: [] };
const published26: Cal = {
  id: "c26",
  year: 2026,
  status: "published",
  publishedAt: "2026-01-02T04:00:00Z",
  branch: null,
  holidays: [
    { id: "h5", date: "2026-11-08", name: "Deepavali", type: "festival", tentative: true },
    { id: "h6", date: "2026-08-15", name: "Independence Day", type: "national", tentative: false },
  ],
};
const branches = [{ id: "b1", code: "CHN", name: "Chennai", city: null, state: "Tamil Nadu", status: "active", version: '"1"' }];

function server(initial: Cal[]) {
  let cals = initial.map((c) => ({ ...c, holidays: c.holidays.map((h) => ({ ...h })) }));
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/branches") return [200, { data: branches }];
    if (c.method === "GET" && c.url === "/holiday-calendars") return [200, { data: cals }];
    const add = c.url.match(/^\/holiday-calendars\/([^/]+)\/holidays$/);
    if (add && c.method === "POST") {
      const b = c.body as Omit<Hol, "id"> & { alsoCalendarIds?: string[] };
      for (const id of [add[1]!, ...(b.alsoCalendarIds ?? [])]) {
        const cal = cals.find((x) => x.id === id)!;
        cal.holidays = [...cal.holidays, { id: `n${id}`, date: b.date, name: b.name, type: b.type ?? "company", tentative: b.tentative ?? false }];
      }
      return [201, cals.find((x) => x.id === add[1])];
    }
    const copy = c.url.match(/^\/holiday-calendars\/([^/]+)\/copy$/);
    if (copy && c.method === "POST") {
      const from = cals.find((x) => x.id === copy[1])!;
      const next: Cal = {
        id: `c${from.year + 1}x`,
        year: from.year + 1,
        status: "draft",
        publishedAt: null,
        branch: from.branch,
        holidays: from.holidays.map((h) => ({ ...h, id: `${h.id}x`, date: `${from.year + 1}${h.date.slice(4)}`, tentative: h.tentative || h.type === "festival" })),
      };
      cals = [...cals, next];
      return [201, { calendar: next, copied: next.holidays.length, skipped: ["Leap Day"] }];
    }
    const settle = c.url.match(/^\/holidays\/([^/]+)\/settle$/);
    if (settle && c.method === "POST") {
      const cal = cals.find((x) => x.holidays.some((h) => h.id === settle[1]))!;
      const to = (c.body as { date?: string | null }).date;
      cal.holidays = cal.holidays.map((h) => (h.id === settle[1] ? { ...h, date: to ?? h.date, tentative: false } : h));
      return [200, cal];
    }
    return [500];
  });
}

const editor = (a: ReturnType<typeof server>, year: number) => render(<HolidayCalendarEditor api={a.api} initialYear={year} timeZone="Asia/Kolkata" />);

describe("Holiday types and tentative dates (Z-35a)", () => {
  it("labels each holiday with its type and marks tentative dates", async () => {
    const { container } = editor(server([org27, chennai27]), 2027);
    const list = await screen.findByRole("list", { name: "Holidays in 2027" });
    expect(within(list).getByText("National")).toBeTruthy();
    // UX-B-031: the type and the tentative state are badges, the tentative one dashed.
    const idul = within(within(list).getByText("Idul Fitr").closest("li")!);
    expect(idul.getByText("Festival")).toBeTruthy();
    expect(idul.getByText("Tentative").className).toMatch(/border-dashed/);
    expect(screen.getByText(/1 tentative/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a typed, tentative holiday to this calendar and the branch calendars ticked", async () => {
    const a = server([org27, chennai27]);
    editor(a, 2027);
    await userEvent.click(await screen.findByRole("button", { name: "Add holiday" }));
    const dialog = screen.getByRole("dialog", { name: "Add holiday" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "Pongal");
    await userEvent.type(within(dialog).getByLabelText("Date"), "2027-01-15");
    await userEvent.selectOptions(within(dialog).getByLabelText("Type"), "festival");
    await userEvent.selectOptions(within(dialog).getByLabelText("Date status"), "tentative");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "Chennai" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    await waitFor(() => expect(a.calls.some((x) => x.method === "POST" && x.url === "/holiday-calendars/c27/holidays")).toBe(true));
    const sent = a.calls.find((x) => x.method === "POST" && x.url === "/holiday-calendars/c27/holidays")!.body;
    // Z-35b: a new holiday also says whether it is optional.
    expect(sent).toEqual({ date: "2027-01-15", name: "Pongal", type: "festival", tentative: true, optional: false, alsoCalendarIds: ["cb27"] });
  });

  it("copies a calendar to the next year and says what to check", async () => {
    const a = server([published26]);
    editor(a, 2026);
    await userEvent.click(await screen.findByRole("button", { name: "Copy to 2027" }));
    expect(await screen.findByText(/Copied 2 holidays to a 2027 draft/)).toBeTruthy();
    expect(screen.getByText(/Festival dates are marked tentative/)).toBeTruthy();
    expect(screen.getByText(/Not copied, no such day in 2027: Leap Day/)).toBeTruthy();
    expect(a.calls.some((x) => x.method === "POST" && x.url === "/holiday-calendars/c26/copy")).toBe(true);
  });

  it("confirms a tentative holiday of a published calendar", async () => {
    const a = server([published26]);
    editor(a, 2026);
    await userEvent.click(await screen.findByRole("button", { name: "Confirm Deepavali" }));
    await waitFor(() => expect(a.calls.some((x) => x.method === "POST" && x.url === "/holidays/h5/settle")).toBe(true));
    expect(a.calls.find((x) => x.url === "/holidays/h5/settle")!.body).toEqual({});
    expect(await screen.findByText("Deepavali confirmed on Sunday, 8 November 2026.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm Deepavali" })).toBeNull();
  });

  it("moves a tentative holiday, explaining the recount and the notice", async () => {
    const a = server([published26]);
    editor(a, 2026);
    await userEvent.click(await screen.findByRole("button", { name: "Move Deepavali" }));
    const dialog = screen.getByRole("dialog", { name: "Move Deepavali" });
    expect(within(dialog).getByText(/Leave touching either date is counted again/)).toBeTruthy();
    await userEvent.type(within(dialog).getByLabelText("New date"), "2026-11-09");
    await userEvent.click(within(dialog).getByRole("button", { name: "Move holiday" }));
    await waitFor(() => expect(a.calls.find((x) => x.url === "/holidays/h5/settle")?.body).toEqual({ date: "2026-11-09" }));
    expect(await screen.findByText("Deepavali moved to Monday, 9 November 2026. The people it applies to are told.")).toBeTruthy();
  });

  it("shows employees which holidays are still tentative", async () => {
    const a = routedApi((c) => (c.url === "/me/holidays" ? [200, { data: published26.holidays }] : [500]));
    render(<MyHolidays api={a.api} year={2026} today="2026-06-01" />);
    const list = await screen.findByRole("list", { name: "Holidays in 2026" });
    // UX-B-031: the type and the tentative state are badges, the tentative one dashed.
    const deepavali = within(within(list).getByText("Deepavali").closest("li")!);
    expect(deepavali.getByText("Festival")).toBeTruthy();
    expect(deepavali.getByText("Tentative").className).toMatch(/border-dashed/);
  });
});

// Z-35b (owner decision D-25 (2)): optional holidays, chosen by employees within the yearly limit.
describe("Optional holidays (Z-35b)", () => {
  const optional: Hol & { optional: boolean } = { id: "o1", date: "2027-03-06", name: "Maha Shivaratri", type: "festival", tentative: false, optional: true };
  const withOptional: Cal = { ...org27, holidays: [...org27.holidays.map((h) => ({ ...h, optional: false })), optional] as Hol[] };

  it("marks optional holidays in the calendar and counts them", async () => {
    editor(server([withOptional]), 2027);
    const list = await screen.findByRole("list", { name: "Holidays in 2027" });
    const row = within(within(list).getByText("Maha Shivaratri").closest("li")!);
    expect(row.getByText("Festival")).toBeTruthy();
    expect(row.getByText("Optional")).toBeTruthy();
    // UX-B-030: each branch's card counts optional days too, so the calendar's own count is read in its status card.
    expect(within(screen.getByRole("region", { name: "2027 calendar status" })).getByText(/1 optional/)).toBeTruthy();
  });

  it("adds an optional holiday, which is never tentative", async () => {
    const a = server([org27]);
    editor(a, 2027);
    await userEvent.click(await screen.findByRole("button", { name: "Add holiday" }));
    const dialog = screen.getByRole("dialog", { name: "Add holiday" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "Rath Yatra");
    await userEvent.type(within(dialog).getByLabelText("Date"), "2027-07-05");
    await userEvent.selectOptions(within(dialog).getByLabelText("Kind"), "optional");
    await userEvent.selectOptions(within(dialog).getByLabelText("Date status"), "tentative");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    expect(await within(dialog).findByText("An optional holiday is not tentative.")).toBeTruthy();
    await userEvent.selectOptions(within(dialog).getByLabelText("Date status"), "confirmed");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add holiday" }));
    await waitFor(() => expect(a.calls.some((x) => x.method === "POST" && x.url === "/holiday-calendars/c27/holidays")).toBe(true));
    expect(a.calls.find((x) => x.method === "POST" && x.url === "/holiday-calendars/c27/holidays")!.body).toMatchObject({ optional: true, tentative: false });
  });

  type Mine = { data: (Hol & { optional: boolean; choice?: "pending" | "approved" | null })[]; optionalHolidays: { leaveTypeId: string | null; limit: number; chosen: number } };
  const mine = (over: Partial<Mine["optionalHolidays"]>, choice: "pending" | "approved" | null = null): Mine => ({
    data: [
      { id: "h1", date: "2027-01-26", name: "Republic Day", type: "national", tentative: false, optional: false },
      { id: "o1", date: "2027-03-06", name: "Maha Shivaratri", type: "festival", tentative: false, optional: true, choice },
      { id: "o2", date: "2027-08-17", name: "Raksha Bandhan", type: "festival", tentative: false, optional: true, choice: null },
    ],
    optionalHolidays: { leaveTypeId: "lt-oh", limit: 2, chosen: choice ? 1 : 0, ...over },
  });
  const myServer = (m: Mine) => {
    let state = m;
    return routedApi((c) => {
      if (c.method === "GET" && c.url === "/me/holidays") return [200, state];
      if (c.method === "POST" && c.url === "/me/leave/requests") {
        const b = c.body as { startDate: string };
        state = { ...state, data: state.data.map((h) => (h.date === b.startDate ? { ...h, choice: "pending" } : h)), optionalHolidays: { ...state.optionalHolidays, chosen: state.optionalHolidays.chosen + 1 } };
        return [201, { id: "r1" }];
      }
      return [500];
    });
  };

  it("lets an employee choose an optional holiday as leave, within the limit", async () => {
    const a = myServer(mine({}));
    const { container } = render(<MyHolidays api={a.api} year={2027} today="2027-01-10" />);
    expect(await screen.findByText("You have chosen 0 of 2 optional holidays this year.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose Republic Day" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Choose Maha Shivaratri" }));
    await waitFor(() => expect(a.calls.find((x) => x.method === "POST")?.body).toEqual({ leaveTypeId: "lt-oh", startDate: "2027-03-06", endDate: "2027-03-06" }));
    expect(await screen.findByText(/Maha Shivaratri chosen\. It is a holiday for you once approved\./)).toBeTruthy();
    expect(await screen.findByText("Chosen, waiting for approval")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers no more choices at the limit", async () => {
    render(<MyHolidays api={myServer(mine({ limit: 1 }, "approved")).api} year={2027} today="2027-01-10" />);
    expect(await screen.findByText("You have chosen 1 of 1 optional holidays this year.")).toBeTruthy();
    expect(screen.getByText("Chosen")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Choose / })).toBeNull();
  });

  it("says when choosing is not set up", async () => {
    render(<MyHolidays api={myServer(mine({ leaveTypeId: null })).api} year={2027} today="2027-01-10" />);
    expect(await screen.findByText("Choosing optional holidays is not set up yet. Ask HR.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Choose / })).toBeNull();
  });
});
