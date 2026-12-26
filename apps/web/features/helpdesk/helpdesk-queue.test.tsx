// A handler's queue (HELP-001; IMP-118 points 8 and 9; Tickets.dc.html agent view, L2294-2330):
// the queue KPIs, "Ticket queue" with the SLA meter, and the record sheet with the handler's
// actions, which follow what the API says the caller may do now. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Ticket } from "./helpdesk-client";
import { HelpdeskQueue } from "./helpdesk-queue";
import { detail, IRFAN, PRIYA, TARA, ticket } from "./helpdesk-test-data";

const TZ = "Asia/Kolkata";

const QUEUE: Ticket[] = [
  ticket({ id: "q1", number: "HD-2026-0010", subject: "New joiner laptop for Rahul Menon", priority: "urgent", sla: { targetHours: 4, dueAt: "2026-11-28T08:00:00Z", percent: 88, state: "due_soon" } }),
  ticket({
    id: "q2",
    number: "HD-2026-0011",
    category: "facilities",
    priority: "normal",
    subject: "Access card not working at gate 2",
    requester: PRIYA,
    branch: null,
    status: "in_progress",
    assignee: IRFAN,
    sla: { targetHours: 24, dueAt: "2026-11-29T04:00:00Z", percent: 55, state: "on_track" },
  }),
  ticket({ id: "q3", number: "HD-2026-0012", subject: "Jira access for the claims portal", status: "waiting", assignee: IRFAN, sla: { targetHours: 8, dueAt: "2026-11-28T12:00:00Z", percent: 130, state: "breached" } }),
  ticket({ id: "q4", number: "HD-2026-0013", subject: "Monitor flickering", priority: "normal", status: "resolved", assignee: IRFAN, resolvedAt: "2026-11-29T04:00:00Z", reopenUntil: "2026-12-06T04:00:00Z", sla: { targetHours: 24, dueAt: "2026-11-29T04:00:00Z", percent: 100, state: "met" } }),
];
const KPIS = { openInQueue: 3, unassigned: 1, closeToSla: 2, resolvedThisWeek: 4, averageFirstReplyMinutes: 72 };
const SETTINGS = { targets: { urgent: 4, high: 8, normal: 24, low: 72 }, reopenDays: 7, dueSoonPercent: 85, isDefault: true, source: "Provisional default (BR-HELP-001, owner directive 2026-12-13)", version: '"0"' };

function fake(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/helpdesk/queue") return [200, { queues: ["it", "facilities"], kpis: KPIS, data: QUEUE }];
    if (c.url === "/helpdesk/settings") return [200, SETTINGS, { etag: '"0"' }];
    const one = /^\/tickets\/([^/]+)$/.exec(c.url);
    if (one && c.method === "GET") {
      const t = QUEUE.find((x) => x.id === one[1])!;
      return [200, detail(t, { viewerRole: "handler", actions: t.status === "resolved" ? ["reopen"] : t.assignee ? ["ask", "reply", "resolve"] : ["assign", "ask", "reply", "resolve"] })];
    }
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"]) => render(<HelpdeskQueue api={api} timeZone={TZ} queues={["it", "facilities"]} />);
const table = () => screen.getByRole("table", { name: "Ticket queue" });

describe("HelpdeskQueue", () => {
  it("draws the queue's KPIs and the table with the SLA meter (L2303, L2310, L2319)", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "IT help desk" })).toBeTruthy();
    expect(screen.getByText("Tickets raised to your team. Pick one up, reply and resolve within the SLA.")).toBeTruthy();
    const kpis = await screen.findByRole("region", { name: "Ticket queue at a glance" });
    const kpiRows: [string, string, string][] = [
      ["Open in queue", "3", "Across IT, Facilities"],
      ["Unassigned", "1", "Pick one up"],
      ["Close to SLA", "2", "Above 85% of the time allowed"],
      ["Resolved this week", "4", "Avg first reply 1h 12m"],
    ];
    for (const [label, value, sub] of kpiRows) {
      const cell = within(kpis).getByText(label).closest("div")!;
      expect(within(cell).getByText(value), label).toBeTruthy();
      expect(await within(cell).findByText(sub), label).toBeTruthy();
    }
    // No topic card for handlers (L1060).
    expect(screen.queryByRole("region", { name: "What do you need help with?" })).toBeNull();
    expect(within(table()).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Ticket", "Requested by", "Priority", "SLA", "Assignee", "Status", "Actions"]);
    const rows = within(table()).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3); // Open by default
    const [urgent, card, waiting] = rows;
    expect(within(urgent!).getByText("Tara T")).toBeTruthy();
    expect(within(urgent!).getByText("Chennai HQ")).toBeTruthy();
    expect(within(urgent!).getByText("Due soon")).toBeTruthy();
    expect(within(urgent!).getByText("Unassigned")).toBeTruthy();
    expect(within(urgent!).getByText("Pick it up")).toBeTruthy();
    expect(within(card!).getByText("No branch")).toBeTruthy();
    expect(within(card!).getByText("45% left")).toBeTruthy();
    expect(within(card!).getByText("Irfan IT")).toBeTruthy();
    expect(within(card!).getByText("Assignee")).toBeTruthy();
    expect(within(waiting!).getByText("Overdue")).toBeTruthy();
    expect(within(waiting!).getByText("Waiting on requester")).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: /^Resolved/ }));
    const met = within(table()).getAllByRole("row")[1]!;
    expect(within(met).getByText("Met")).toBeTruthy();
    expect(within(met).getByText("Within SLA")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("words the SLA threshold without the settings when they cannot be read", async () => {
    show(fake((c) => (c.url === "/helpdesk/settings" ? [500, { status: 500 }] : undefined)).api);
    const kpis = await screen.findByRole("region", { name: "Ticket queue at a glance" });
    expect(await within(kpis).findByText("Due soon or overdue")).toBeTruthy();
  });

  it("assigns an open ticket to the handler (L2325)", async () => {
    const q1 = QUEUE[0]!;
    const taken = detail({ ...q1, status: "in_progress", assignee: IRFAN }, { viewerRole: "handler", actions: ["ask", "reply", "resolve"] });
    let done = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/tickets/q1/assign") return (done = true), [200, taken];
      return done && c.url === "/tickets/q1" ? [200, taken] : undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0010" }));
    const sheet = await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" });
    const actions = await within(sheet).findByRole("group", { name: "Actions" });
    expect(within(actions).getAllByRole("button").map((b) => b.textContent)).toEqual(["Assign to me", "Ask requester", "Add a reply", "Resolve"]);
    await userEvent.click(within(actions).getByRole("button", { name: "Assign to me" }));
    expect(await screen.findByRole("status", { name: "Assigned to you" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/tickets/q1/assign"]);
    expect(within(sheet).getByText("In progress")).toBeTruthy();
    // Focus leaves the removed button for the next action.
    await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Ask requester" })));
  });

  it("asks the requester a question, which is required (L2325)", async () => {
    const q1 = QUEUE[0]!;
    const asked = detail({ ...q1, status: "waiting", assignee: IRFAN }, { viewerRole: "handler", actions: ["reply", "resolve"] });
    let done = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/tickets/q1/ask") return (done = true), [200, asked];
      return done && c.url === "/tickets/q1" ? [200, asked] : undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0010" }));
    const sheet = await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Ask requester" }));
    const ask = screen.getByRole("dialog", { name: "Ask Tara T" });
    await userEvent.click(within(ask).getByRole("button", { name: "Ask" }));
    expect(within(ask).getByText("Question is required.")).toBeTruthy();
    await userEvent.type(within(ask).getByRole("textbox", { name: /^Question/ }), "Which model do they need?");
    await userEvent.click(within(ask).getByRole("button", { name: "Ask" }));
    const said = await screen.findByRole("status", { name: "Asked Tara for details" });
    expect(said.textContent).toContain("Tara gets a notification.");
    expect(calls.find((c) => c.url === "/tickets/q1/ask")?.body).toEqual({ message: "Which model do they need?" });
    expect(within(sheet).getByText("Waiting on requester")).toBeTruthy();
  });

  it("resolves with an optional note and says until when the requester can reopen (L2326)", async () => {
    const q2 = QUEUE[1]!;
    const resolved = { ...q2, status: "resolved" as const, resolvedAt: "2026-12-15T06:00:00Z", reopenUntil: "2026-12-22T06:00:00Z", sla: { ...q2.sla, state: "met" as const } };
    const after = detail(resolved, { viewerRole: "handler", actions: ["reopen"] });
    let done = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/tickets/q2/resolve") return (done = true), [200, after];
      return done && c.url === "/tickets/q2" ? [200, after] : undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0011" }));
    const sheet = await screen.findByRole("dialog", { name: "Access card not working at gate 2" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Resolve" }));
    const form = screen.getByRole("dialog", { name: "Resolve HD-2026-0011" });
    await userEvent.type(within(form).getByRole("textbox", { name: /^Resolution note/ }), "Card re-encoded at reception.");
    await userEvent.click(within(form).getByRole("button", { name: "Resolve ticket" }));
    const said = await screen.findByRole("status", { name: "Resolved" });
    expect(said.textContent).toContain("Priya Venkatesh can reopen it until 22 Dec 2026, 11:30.");
    expect(calls.find((c) => c.url === "/tickets/q2/resolve")?.body).toEqual({ note: "Card re-encoded at reception." });
    await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Reopen" })));
  });

  it("resolves without a note", async () => {
    const q2 = QUEUE[1]!;
    const { api, calls } = fake((c) => (c.url === "/tickets/q2/resolve" ? [200, detail({ ...q2, status: "resolved" }, { viewerRole: "handler", actions: [] })] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0011" }));
    const sheet = await screen.findByRole("dialog", { name: "Access card not working at gate 2" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Resolve" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Resolve HD-2026-0011" })).getByRole("button", { name: "Resolve ticket" }));
    expect(await screen.findByRole("status", { name: "Resolved" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/tickets/q2/resolve")?.body).toEqual({});
  });

  it("shows the activity and the conversation of a ticket (a project addition)", async () => {
    const q3 = QUEUE[2]!;
    const { api } = fake((c) =>
      c.url === "/tickets/q3" && c.method === "GET"
        ? [
            200,
            detail(q3, {
              viewerRole: "handler",
              actions: ["reply", "resolve"],
              messages: [{ id: "m1", kind: "question", body: "Which project key?", author: IRFAN, fromRequester: false, createdAt: "2026-11-28T06:00:00Z" }],
              activity: [
                { kind: "raised", actor: TARA, fromStatus: null, toStatus: "open", assignee: null, at: "2026-11-28T04:00:00Z" },
                { kind: "assigned", actor: IRFAN, fromStatus: null, toStatus: null, assignee: IRFAN, at: "2026-11-28T05:00:00Z" },
                { kind: "status", actor: IRFAN, fromStatus: "in_progress", toStatus: "waiting", assignee: null, at: "2026-11-28T06:00:00Z" },
              ],
            }),
          ]
        : undefined,
    );
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0012" }));
    const sheet = await screen.findByRole("dialog", { name: "Jira access for the claims portal" });
    await userEvent.click(await within(sheet).findByRole("tab", { name: /^Activity/ }));
    const steps = within(sheet).getByRole("list", { name: "Progress" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Ticket raised, doneBy Tara T", "Picked up by Irfan IT, done", "Working on it, in progress"]);
    const history = within(sheet).getByRole("list", { name: "History" });
    expect(within(history).getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent)).toEqual(["Raised by Tara T", "Picked up by Irfan IT", "Irfan IT asked the requester a question"]);
    expect(within(history).getAllByText("28 Nov 2026, 11:30")).toHaveLength(1);
  });

  it("shows no action of the ticket it moved away from while the next one loads", async () => {
    // The sheet stays mounted on Next, and a load keeps its last answer until the new one arrives:
    // the first ticket's subject and "Assign to me" must not stay up in the second ticket's place.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const base = fake();
    const { api, calls } = routedApi(async (c) => {
      if (c.method === "GET" && c.url === "/tickets/q2") await held;
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error] as Reply;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0010" }));
    const sheet = await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" });
    await within(sheet).findByRole("button", { name: "Assign to me" });
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(calls.some((c) => c.url === "/tickets/q2")).toBe(true));
    expect(screen.queryByRole("button", { name: "Assign to me" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "New joiner laptop for Rahul Menon" })).toBeNull();
    expect(screen.getByRole("status", { name: "Loading the ticket" })).toBeTruthy();
    release();
    const next = await screen.findByRole("dialog", { name: "Access card not working at gate 2" });
    expect(within(next).queryByRole("button", { name: "Assign to me" })).toBeNull();
    expect(within(next).getByRole("button", { name: "Resolve" })).toBeTruthy();
  });

  it("keeps the ticket now open when an action on the one just left answers late", async () => {
    // "Assign to me" is still running when Next is pressed. Its answer is said and the list is read
    // again, but the sheet neither reads the first ticket again nor waits on it.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const q1 = QUEUE[0]!;
    const taken = detail({ ...q1, status: "in_progress", assignee: IRFAN }, { viewerRole: "handler", actions: ["ask", "reply", "resolve"] });
    const base = fake();
    const { api, calls } = routedApi(async (c) => {
      if (c.url === "/tickets/q1/assign") {
        await held;
        return [200, taken];
      }
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error] as Reply;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0010" }));
    const sheet = await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Assign to me" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Next Access card not working at gate 2" }));
    const next = await screen.findByRole("dialog", { name: "Access card not working at gate 2" });
    const nextButton = within(next).getByRole("button", { name: "Next Jira access for the claims portal" });
    nextButton.focus();
    const queueReads = () => calls.filter((c) => c.url === "/helpdesk/queue").length;
    const before = queueReads();
    release();
    expect(await screen.findByRole("status", { name: "Assigned to you" })).toBeTruthy();
    await waitFor(() => expect(queueReads()).toBe(before + 1));
    await waitFor(() => expect(within(next).getByRole<HTMLButtonElement>("button", { name: "Resolve" }).disabled).toBe(false));
    expect(screen.getByRole("dialog", { name: "Access card not working at gate 2" })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading the ticket" })).toBeNull();
    expect(calls.filter((c) => c.method === "GET" && c.url === "/tickets/q1")).toHaveLength(1);
    expect(document.activeElement).toBe(nextButton);
  });

  it("names the ticket just left in a toast when an action on it is refused late, with Open back to it (D-74)", async () => {
    // "Assign to me" is refused after Next was pressed: the refusal is about the first ticket, so it
    // is not drawn in the second ticket's pane but said in an error toast that names it.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const base = fake();
    const { api } = routedApi(async (c) => {
      if (c.url === "/tickets/q1/assign") {
        await held;
        return [409, { status: 409, code: "ticket_changed", title: "Conflict" }];
      }
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error] as Reply;
    });
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Open HD-2026-0010" }));
    const sheet = await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Assign to me" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Next Access card not working at gate 2" }));
    const next = await screen.findByRole("dialog", { name: "Access card not working at gate 2" });
    release();
    const toast = await screen.findByRole("alert", { name: "Couldn't assign HD-2026-0010" });
    expect(within(next).queryByRole("alert")).toBeNull();
    await userEvent.click(within(toast).getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("dialog", { name: "New joiner laptop for Rahul Menon" })).toBeTruthy();
  });

  it("fails with a retry", async () => {
    let fail = true;
    const { api } = fake((c) => (fail && c.url === "/helpdesk/queue" ? [500, { status: 500 }] : undefined));
    show(api);
    expect(screen.getByRole("status", { name: "Loading the queue" })).toBeTruthy();
    expect(await screen.findByText(/The queue could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Ticket queue" })).toBeTruthy();
  });

  it("says when the queue is empty", async () => {
    show(fake((c) => (c.url === "/helpdesk/queue" ? [200, { queues: ["hr"], kpis: { ...KPIS, openInQueue: 0, unassigned: 0, closeToSla: 0, resolvedThisWeek: 0, averageFirstReplyMinutes: null }, data: [] }] : undefined)).api);
    expect(await screen.findByText("No tickets in your queue")).toBeTruthy();
    expect(screen.getByText("No first replies this week")).toBeTruthy();
  });
});
