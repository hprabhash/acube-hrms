// UX audit 05, rows UX-E-200 to UX-E-212 (Tickets.dc.html): Sort and Group in the tickets table,
// the footer's page buttons, the chips' field icons, the heading kept for screen readers only, the
// sheet's Previous and Next cards with the neighbouring subjects, and the design's action icons.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import type { Ticket } from "./helpdesk-client";
import { detail, KPIS, MINE, ticket } from "./helpdesk-test-data";
import { MyTickets } from "./my-tickets";

const TZ = "Asia/Kolkata";

function fake(list: Ticket[] = MINE, over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/me/tickets" && c.method === "GET") return [200, { kpis: KPIS, data: list }];
    const one = /^\/tickets\/([^/]+)$/.exec(c.url);
    if (one && c.method === "GET") return [200, detail(list.find((x) => x.id === one[1])!, { actions: ["reply", "close"] })];
    return [404, { status: 404 }];
  });
}
const table = () => screen.getByRole("table", { name: "My tickets" });
const firstCells = () => within(table()).getAllByRole("row").map((r) => within(r).queryAllByRole("cell")[0]?.textContent).filter(Boolean);

describe("Tickets table (UX-E-200, 201, 202, 211)", () => {
  it("keeps the table's heading for screen readers only", async () => {
    render(<MyTickets api={fake().api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    expect(screen.getByRole("heading", { level: 2, name: "My tickets" }).className).toContain("sr-only");
  });

  it("sorts by priority and groups by status", async () => {
    render(<MyTickets api={fake().api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    await userEvent.click(screen.getByRole("radio", { name: /^All/ }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort" }), "priority");
    expect(firstCells()[0]).toContain("Access card not working at gate 2");
    expect(firstCells().at(-1)).toContain("Update permanent address");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Group" }), "status");
    const groups = within(table()).getAllByRole("rowheader").map((h) => h.textContent?.replace(/\s*\d+$/, ""));
    expect(groups).toEqual(["Open", "Waiting on you", "Resolved", "Closed"]);
  });

  it("pages a long list with Previous and Next page buttons", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ticket({ id: `t${i}`, number: `HD-2026-${String(i).padStart(4, "0")}`, subject: `Ticket number ${i}` }));
    render(<MyTickets api={fake(many).api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    expect(screen.getByText("Showing 25 of 30")).toBeTruthy();
    const prev = screen.getByRole("button", { name: "Previous page" });
    expect((prev as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Showing 5 of 30")).toBeTruthy();
    expect(within(table()).getAllByRole("row")).toHaveLength(6);
  });

  it("draws the field's icon in a filter chip", async () => {
    render(<MyTickets api={fake().api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    const filter = screen.getByRole("button", { name: "Filter" });
    filter.focus();
    await userEvent.keyboard("{Enter}");
    // The fields carry their icons in the menu too (L2314).
    expect((await screen.findByRole("menuitem", { name: /Category/ })).querySelector("svg")).toBeTruthy();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: /^HR/ }));
    await userEvent.keyboard("{Escape}{Escape}");
    expect(screen.getByRole("group", { name: "Filter: Category is HR" }).querySelector("svg")).toBeTruthy();
  });
});

describe("Ticket sheet (UX-E-204, 205)", () => {
  it("names the neighbouring tickets in the Previous and Next cards", async () => {
    render(<MyTickets api={fake().api} timeZone={TZ} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0001" }));
    const sheet = await screen.findByRole("dialog", { name: "VPN disconnects every 20 minutes" });
    const next = within(sheet).getByRole("button", { name: /^Next ticket/ });
    expect(next.textContent).toContain("Payslip shows wrong PT for November");
    expect((within(sheet).getByRole("button", { name: /^Previous ticket/ }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(next);
    expect(await screen.findByRole("dialog", { name: "Payslip shows wrong PT for November" })).toBeTruthy();
  });
});
