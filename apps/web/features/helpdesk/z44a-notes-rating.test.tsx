// Z-44a (IMP-357; KL-109): a handler's internal notes, which the requester never sees, and the
// requester's rating of the help once a ticket is resolved or closed. Against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TicketSheet } from "./ticket-sheet";
import { detail, IRFAN, ticket } from "./helpdesk-test-data";

const TZ = "Asia/Kolkata";
const noop = () => {};
const sheet = (api: ReturnType<typeof routedApi>["api"], id: string) =>
  render(<TicketSheet api={api} id={id} timeZone={TZ} position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} />);

describe("internal notes and ratings (Z-44a)", () => {
  it("lets a handler add an internal note, marked as such in the conversation", async () => {
    const t = ticket({ id: "q1", status: "in_progress", assignee: IRFAN });
    const note = { id: "m1", kind: "note" as const, body: "Laptop ordered; arrives Friday.", author: IRFAN, fromRequester: false, createdAt: "2026-11-28T06:00:00Z" };
    const before = detail(t, { viewerRole: "handler", actions: ["ask", "reply", "note", "resolve"] });
    const after = { ...before, messages: [note] };
    let added = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/tickets/q1/notes" && c.method === "POST") return (added = true), [200, after];
      if (c.url === "/tickets/q1") return [200, added ? after : before];
      return [404, { status: 404 }];
    });
    sheet(api, "q1");
    const s = await screen.findByRole("dialog", { name: t.subject });
    const actions = await within(s).findByRole("group", { name: "Actions" });
    expect(within(actions).getAllByRole("button").map((b) => b.textContent)).toEqual(["Ask requester", "Add a reply", "Add internal note", "Resolve"]);
    await userEvent.click(within(actions).getByRole("button", { name: "Add internal note" }));
    const d = screen.getByRole("dialog", { name: "Add an internal note" });
    expect(within(d).getByText(/Only the help desk sees it/)).toBeTruthy();
    await userEvent.click(within(d).getByRole("button", { name: "Add note" }));
    expect(within(d).getByText("Note is required.")).toBeTruthy();
    await userEvent.type(within(d).getByRole("textbox", { name: /^Note/ }), "Laptop ordered; arrives Friday.");
    await userEvent.click(within(d).getByRole("button", { name: "Add note" }));
    const said = await within(s).findByRole("status", { name: "Note added" });
    expect(said.textContent).toContain("The requester doesn't see it.");
    expect(calls.find((c) => c.url === "/tickets/q1/notes")?.body).toEqual({ body: "Laptop ordered; arrives Friday." });
    await userEvent.click(within(s).getByRole("tab", { name: /Conversation/ }));
    expect(within(s).getByRole("article", { name: "Irfan IT · Internal note" })).toBeTruthy();
  });

  it("lets the requester rate a resolved ticket once, from 1 to 5 with a comment", async () => {
    const t = ticket({ id: "t1", status: "resolved", assignee: IRFAN, resolvedAt: "2026-11-29T04:00:00Z", reopenUntil: "2026-12-06T04:00:00Z" });
    const before = detail(t, { actions: ["reopen", "rate"] });
    const after = detail({ ...t, rating: { score: 4, comment: "Quick, thank you.", ratedAt: "2026-11-29T05:00:00Z" } }, { actions: ["reopen"] });
    let rated = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/tickets/t1/rating" && c.method === "POST") return (rated = true), [200, after];
      if (c.url === "/tickets/t1") return [200, rated ? after : before];
      return [404, { status: 404 }];
    });
    const { container } = sheet(api, "t1");
    const s = await screen.findByRole("dialog", { name: t.subject });
    await userEvent.click(await within(s).findByRole("button", { name: "Rate the help" }));
    const d = screen.getByRole("dialog", { name: "How was the help?" });
    await userEvent.click(within(d).getByRole("button", { name: "Send rating" }));
    expect(within(d).getByText("Choose a rating from 1 to 5.")).toBeTruthy();
    await userEvent.click(within(d).getByRole("radio", { name: "4 of 5, good" }));
    await userEvent.type(within(d).getByRole("textbox", { name: /^Comment/ }), "Quick, thank you.");
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await userEvent.click(within(d).getByRole("button", { name: "Send rating" }));
    await within(s).findByRole("status", { name: "Thanks for rating" });
    expect(calls.find((c) => c.url === "/tickets/t1/rating")?.body).toEqual({ score: 4, comment: "Quick, thank you." });
    expect(within(s).queryByRole("button", { name: "Rate the help" })).toBeNull();
    expect(within(s).getByText("4 of 5 · Quick, thank you.")).toBeTruthy();
  });
});
