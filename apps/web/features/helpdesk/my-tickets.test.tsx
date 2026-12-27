// The requester's help desk (HELP-001; IMP-118 points 7 and 9; Tickets.dc.html requester view,
// L1045-1439, L2290-2341): the header with its KPIs, the topic card, "My tickets" with search,
// filters and the status segment, the "Raise a ticket" drawer, and the record sheet with the
// requester's actions. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Ticket } from "./helpdesk-client";
import { detail, KPIS, MINE, PRIYA, ticket } from "./helpdesk-test-data";
import { MyTickets } from "./my-tickets";

const TZ = "Asia/Kolkata";

function fake(over: (c: Call) => Reply | undefined = () => undefined, list: Ticket[] = MINE) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/me/tickets" && c.method === "GET") return [200, { kpis: KPIS, data: list }];
    const one = /^\/tickets\/([^/]+)$/.exec(c.url);
    if (one && c.method === "GET") {
      const t = list.find((x) => x.id === one[1])!;
      return [200, detail(t, { actions: t.status === "resolved" ? ["close", "reopen"] : t.status === "closed" ? [] : ["reply", "close"] })];
    }
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"]) => render(<MyTickets api={api} timeZone={TZ} />);
const table = () => screen.getByRole("table", { name: "My tickets" });
const rowTexts = () => within(table()).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);

describe("MyTickets", () => {
  it("draws the header, the KPIs, the topics and the requester's table (L1047-1073, L2304-2311)", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "Help desk" })).toBeTruthy();
    expect(screen.getByText("Raise a request to IT, HR, payroll or facilities and follow it to the end.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Raise a ticket" })).toBeTruthy();
    const kpis = await screen.findByRole("region", { name: "Help desk at a glance" });
    const kpiRows: [string, string, string][] = [
      ["Open", "2", "Being worked on"],
      ["Waiting on you", "1", "Reply to keep it moving"],
      ["Resolved this year", "9", "Avg 1.6 days"],
      // Over the caller's tickets with a first reply: 2h and 1h.
      ["First reply", "1h 30m", "Average across your tickets"],
    ];
    for (const [label, value, sub] of kpiRows) {
      const cell = within(kpis).getByText(label).closest("div")!;
      expect(within(cell).getByText(value), label).toBeTruthy();
      expect(within(cell).getByText(sub), label).toBeTruthy();
    }
    const topics = screen.getByRole("region", { name: "What do you need help with?" });
    expect(within(topics).getByText("Pick a topic and we'll fill in the form and send it to the right team.")).toBeTruthy();
    // "Something else" first, then the six tiles.
    expect(within(topics).getAllByRole("button").slice(1).map((b) => b.querySelector("b")?.textContent)).toEqual([
      "Password or account",
      "VPN or network",
      "Payslip or tax",
      "Leave or attendance",
      "Personal details",
      "Access card or desk",
    ]);
    expect(within(topics).getByRole("button", { name: "Payslip or tax" }).getAttribute("aria-describedby")).toBeTruthy();
    expect(within(topics).getByRole("button", { name: "Something else" })).toBeTruthy();
    // The requester's columns: no SLA column (L2311).
    expect(within(table()).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Ticket", "Priority", "Assigned to", "Status", "Actions"]);
    // Open by default: the active tickets.
    expect(rowTexts()).toEqual(["VPN disconnects every 20 minutesHD-2026-0001 · IT", "Payslip shows wrong PT for NovemberHD-2026-0002 · Payroll"]);
    const [first, second] = within(table()).getAllByRole("row").slice(1);
    expect(within(first!).getByText("High")).toBeTruthy();
    expect(within(first!).getByText("Unassigned")).toBeTruthy();
    expect(within(first!).getByText("Waiting for the team")).toBeTruthy();
    // The status pill, and the row's "Open" button.
    expect(within(first!).getAllByText("Open")).toHaveLength(2);
    expect(within(first!).getByText("Updated 28 Nov")).toBeTruthy();
    expect(within(second!).getByText("Priya Venkatesh")).toBeTruthy();
    expect(within(second!).getByText("Payroll team")).toBeTruthy();
    expect(within(second!).getByText("Waiting on you")).toBeTruthy();
    expect(screen.getByText("Showing 2 of 4")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("switches the status segment and searches (L1089-1095, L2313)", async () => {
    show(fake().api);
    const seg = await screen.findByRole("radiogroup", { name: "Status" });
    expect(within(seg).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Open2", "Resolved2", "All4"]);
    await userEvent.click(within(seg).getByRole("radio", { name: /^Resolved/ }));
    expect(rowTexts()).toEqual(["Update permanent addressHD-2026-0003 · HR", "Access card not working at gate 2HD-2026-0004 · Facilities"]);
    expect(within(table()).getByText("Resolved")).toBeTruthy();
    expect(within(table()).getByText("Closed")).toBeTruthy();
    await userEvent.click(within(seg).getByRole("radio", { name: /^All/ }));
    expect(rowTexts()).toHaveLength(4);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search tickets" }), "hd-2026-0003");
    expect(rowTexts()).toEqual(["Update permanent addressHD-2026-0003 · HR"]);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search tickets" }), "zzz");
    expect(screen.queryByRole("table", { name: "My tickets" })).toBeNull();
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    expect(screen.getByText("Try a different filter or search.")).toBeTruthy();
  });

  it("filters by category, priority and status, with is and is not chips (L1079-1116, L2314)", async () => {
    show(fake().api);
    await userEvent.click(await screen.findByRole("radio", { name: /^All/ }));
    // UX-E-202: the kit's Filter popover, fields with icons, values with counts, several per field.
    const pick = async (field: RegExp, value: RegExp) => {
      const filter = screen.getByRole("button", { name: /^Filter/ });
      filter.focus();
      await userEvent.keyboard("{Enter}");
      const item = await screen.findByRole("menuitem", { name: field });
      item.focus();
      await userEvent.keyboard("{ArrowRight}");
      await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: value }));
      await userEvent.keyboard("{Escape}{Escape}");
    };
    await pick(/Category/, /^HR/);
    expect(rowTexts()).toEqual(["Update permanent addressHD-2026-0003 · HR"]);
    const chip = screen.getByRole("group", { name: "Filter: Category is HR" });
    await userEvent.click(within(chip).getByRole("button", { name: "Operator is. Switch to is not" }));
    expect(screen.getByRole("group", { name: "Filter: Category is not HR" })).toBeTruthy();
    expect(rowTexts()).toHaveLength(3);
    await pick(/Priority/, /^Urgent/);
    expect(rowTexts()).toEqual(["Access card not working at gate 2HD-2026-0004 · Facilities"]);
    expect(screen.getByRole("button", { name: "Filter, 2 applied" })).toBeTruthy();
    await userEvent.click(within(screen.getByRole("group", { name: "Filter: Priority is Urgent" })).getByRole("button", { name: "Remove Priority filter" }));
    expect(rowTexts()).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(rowTexts()).toHaveLength(4);
    expect(screen.queryByRole("group", { name: /^Filter:/ })).toBeNull();
    // Two values of one field: either matches.
    await pick(/Category/, /^HR/);
    await pick(/Category/, /^Facilities/);
    expect(screen.getByRole("group", { name: "Filter: Category is HR or Facilities" })).toBeTruthy();
    expect(rowTexts()).toHaveLength(2);
  });

  it("opens the form from a topic, preset to its team, Normal and the topic in the subject (L2307)", async () => {
    show(fake().api);
    await userEvent.click(await screen.findByRole("button", { name: "Payslip or tax" }));
    const form = screen.getByRole("dialog", { name: "Raise a ticket" });
    expect(within(form).getByText("We'll route it to the right team")).toBeTruthy();
    expect(within(within(form).getByRole("radiogroup", { name: /^Team/ })).getByRole("radio", { name: "Payroll" }).getAttribute("aria-checked")).toBe("true");
    expect(within(within(form).getByRole("radiogroup", { name: /^Priority/ })).getByRole("radio", { name: "Normal" }).getAttribute("aria-checked")).toBe("true");
    expect((within(form).getByRole("textbox", { name: /^Subject/ }) as HTMLInputElement).value).toBe("Payslip or tax: ");
    // No attachment switch until uploads exist, and no paging note (KL-109).
    expect(within(form).queryByRole("switch")).toBeNull();
    expect(within(form).queryByText(/on-call/)).toBeNull();
  });

  // UX-D-013: My payroll's "Ask payroll" opens the help desk with the form preset to the payroll team.
  it("opens the form preset to a team when the page asks for it", async () => {
    render(<MyTickets api={fake().api} timeZone={TZ} raise="payroll" />);
    const form = await screen.findByRole("dialog", { name: "Raise a ticket" });
    expect(within(within(form).getByRole("radiogroup", { name: /^Team/ })).getByRole("radio", { name: "Payroll" }).getAttribute("aria-checked")).toBe("true");
    expect((within(form).getByRole("textbox", { name: /^Subject/ }) as HTMLInputElement).value).toBe("Payroll: ");
  });

  it("checks the form, focuses the first field in error, then raises the ticket and quotes its target (L2176, L2335)", async () => {
    let list = MINE;
    const raised = ticket({ id: "t5", number: "HD-2026-0005", subject: "Laptop will not charge", priority: "urgent", sla: { targetHours: 4, dueAt: "2026-12-15T08:00:00Z", percent: 0, state: "on_track" } });
    const { api, calls } = fake((c) => {
      if (c.url === "/me/tickets" && c.method === "POST") {
        list = [raised, ...MINE];
        return [201, detail(raised)];
      }
      if (c.url === "/me/tickets") return [200, { kpis: KPIS, data: list }];
      return undefined;
    });
    const { container } = show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Raise a ticket" }));
    const form = screen.getByRole("dialog", { name: "Raise a ticket" });
    // The blank form is preset to IT and Normal (L2305).
    expect(within(form).getByRole("radio", { name: "IT" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(within(form).getByRole("button", { name: "Submit ticket" }));
    expect(within(form).getByText("Subject is required.")).toBeTruthy();
    expect(within(form).getByText("Details is required.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByRole("textbox", { name: /^Subject/ }));
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(within(form).getByRole("textbox", { name: /^Subject/ }), "Laptop will not charge");
    await userEvent.type(within(form).getByRole("textbox", { name: /^Details/ }), "The charger light stays off.");
    await userEvent.click(within(form).getByRole("radio", { name: "Urgent" }));
    await userEvent.click(within(form).getByRole("button", { name: "Submit ticket" }));
    const done = await screen.findByRole("status", { name: "HD-2026-0005 raised" });
    expect(done.textContent).toContain("The IT team's target for an urgent ticket is 4 hours.");
    expect(screen.queryByRole("dialog", { name: "Raise a ticket" })).toBeNull();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ category: "it", priority: "urgent", subject: "Laptop will not charge", details: "The charger light stays off." });
    expect(post.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(rowTexts()[0]).toBe("Laptop will not chargeHD-2026-0005 · IT"));
  });

  it("places the API's refusals on the fields", async () => {
    const { api } = fake((c) => (c.url === "/me/tickets" && c.method === "POST" ? [422, { status: 422, errors: [{ pointer: "/subject", code: "length" }] }] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Something else" }));
    const form = screen.getByRole("dialog", { name: "Raise a ticket" });
    await userEvent.type(within(form).getByRole("textbox", { name: /^Subject/ }), "Abc");
    await userEvent.type(within(form).getByRole("textbox", { name: /^Details/ }), "Details");
    await userEvent.click(within(form).getByRole("button", { name: "Submit ticket" }));
    expect(await within(form).findByText("Enter a subject of 3 to 150 characters.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByRole("textbox", { name: /^Subject/ }));
  });

  it("loads, fails with a retry, and says when there are no tickets yet", async () => {
    let fail = true;
    const { api } = fake((c) => (fail && c.url === "/me/tickets" ? [500, { status: 500 }] : undefined));
    const { unmount } = show(api);
    expect(screen.getByRole("status", { name: "Loading your tickets" })).toBeTruthy();
    expect(await screen.findByText(/Your tickets could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "My tickets" })).toBeTruthy();
    unmount();
    show(fake(undefined, []).api);
    expect(await screen.findByText("No tickets yet")).toBeTruthy();
    expect(screen.getByText("Pick a topic above or raise a ticket; you can follow it here until it is resolved.")).toBeTruthy();
  });

  it("opens a waiting ticket with the question to answer, and replies to it (L2329, L2336)", async () => {
    const question = { id: "m1", kind: "question" as const, body: "Could you share the November payslip PDF?", author: PRIYA, fromRequester: false, createdAt: "2026-11-28T06:00:00Z" };
    const t2 = MINE[1]!;
    let answered = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/tickets/t2" && c.method === "GET")
        return [200, detail(answered ? { ...t2, status: "in_progress" } : t2, { messages: [question], actions: ["reply", "close"] })];
      if (c.url === "/tickets/t2/messages") {
        answered = true;
        return [200, detail({ ...t2, status: "in_progress" }, { messages: [question, { ...question, id: "m2", kind: "reply", body: (c.body as { body: string }).body, author: t2.requester, fromRequester: true }] })];
      }
      return undefined;
    });
    const { container } = show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0002" }));
    const sheet = await screen.findByRole("dialog", { name: "Payslip shows wrong PT for November" });
    expect(await within(sheet).findByText("Waiting for your reply")).toBeTruthy();
    expect(within(sheet).getByText(/Priya asked: “Could you share the November payslip PDF\?”/)).toBeTruthy();
    expect(within(sheet).getByText("HD-2026-0002 · Payroll • Normal priority")).toBeTruthy();
    expect(within(within(sheet).getByRole("tablist", { name: "Ticket" })).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Details", "Conversation1", "Activity1"]);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(within(sheet).getByRole("tab", { name: /^Conversation/ }));
    expect(within(sheet).getByRole("article", { name: /Priya Venkatesh/ }).textContent).toContain("Could you share the November payslip PDF?");
    await userEvent.click(within(sheet).getByRole("button", { name: "Add a reply" }));
    const reply = screen.getByRole("dialog", { name: "Add a reply" });
    await userEvent.click(within(reply).getByRole("button", { name: "Send reply" }));
    expect(within(reply).getByText("Message is required.")).toBeTruthy();
    await userEvent.type(within(reply).getByRole("textbox", { name: /^Message/ }), "Attached to my email.");
    await userEvent.click(within(reply).getByRole("button", { name: "Send reply" }));
    expect((await screen.findByRole("status", { name: "Reply sent" })).textContent).toContain("The help desk gets a notification.");
    expect(screen.queryByRole("dialog", { name: "Add a reply" })).toBeNull();
    expect(calls.find((c) => c.url === "/tickets/t2/messages")?.body).toEqual({ body: "Attached to my email." });
    expect(within(sheet).getByText("In progress")).toBeTruthy();
  });

  it("closes an open ticket, then offers to reopen it and keeps focus there (L2327)", async () => {
    const t1 = MINE[0]!;
    let closed = false;
    const after = { ...t1, status: "closed" as const, closedAt: "2026-12-01T00:00:00Z", reopenUntil: "2026-12-08T00:00:00Z" };
    const { api, calls } = fake((c) => {
      if (c.url === "/tickets/t1" && c.method === "GET") return [200, detail(closed ? after : t1, { actions: closed ? ["reopen"] : ["reply", "close"] })];
      if (c.url === "/tickets/t1/close") {
        closed = true;
        return [200, detail(after, { actions: ["reopen"] })];
      }
      return undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0001" }));
    const sheet = await screen.findByRole("dialog", { name: "VPN disconnects every 20 minutes" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Close ticket" }));
    expect(await screen.findByRole("status", { name: "HD-2026-0001 closed" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/tickets/t1/close"]);
    await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Reopen" })));
  });

  it("says why a change was refused", async () => {
    const { api } = fake((c) => (c.url === "/tickets/t1/close" ? [409, { status: 409, code: "closed" }] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0001" }));
    const sheet = await screen.findByRole("dialog", { name: "VPN disconnects every 20 minutes" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Close ticket" }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe("This ticket is already closed.");
  });
});
