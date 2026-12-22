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
    expect(within(list).getByText("Festival · tentative")).toBeTruthy();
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
    expect(sent).toEqual({ date: "2027-01-15", name: "Pongal", type: "festival", tentative: true, alsoCalendarIds: ["cb27"] });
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
    expect(within(list).getByText("Festival · tentative")).toBeTruthy();
  });
});
