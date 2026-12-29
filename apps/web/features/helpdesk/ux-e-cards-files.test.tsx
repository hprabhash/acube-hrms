// UX audit 05, rows UX-E-200 and UX-E-203 (Tickets.dc.html): the tickets table's Table / Card view
// toggle with the tickets as cards, and files chosen while raising a ticket or replying, queued and
// attached once the ticket exists, each with its own progress and failure.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { TicketDetail } from "./helpdesk-client";
import { detail, IRFAN, KPIS, MINE, TARA, ticket } from "./helpdesk-test-data";
import { MyTickets } from "./my-tickets";
import { RaiseTicketForm } from "./ticket-form";
import { TicketSheet } from "./ticket-sheet";

const TZ = "Asia/Kolkata";
const noop = () => {};
const stored = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
const file = (id: string, name: string, status = "ready") => ({ id, purpose: "ticket_attachment" as const, originalName: name, contentType: "image/png", sizeBytes: 3, status: status as "ready", createdAt: "2026-11-28T06:00:00Z" });
const png = (name: string) => new File(["png"], name, { type: "image/png" });
const upload = (id: string, name: string): Reply => [201, { file: file(id, name, "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-11-28T06:15:00Z" } }];

afterEach(() => window.localStorage.clear());

describe("Tickets card view (UX-E-200)", () => {
  function fake() {
    return routedApi((c) => {
      if (c.url === "/me/tickets" && c.method === "GET") return [200, { kpis: KPIS, data: MINE }];
      const one = /^\/tickets\/([^/]+)$/.exec(c.url);
      if (one && c.method === "GET") return [200, detail(MINE.find((x) => x.id === one[1])!)];
      return [404, { status: 404 }];
    });
  }

  it("switches between the table and the cards, and opens a ticket from its card", async () => {
    const user = userEvent.setup();
    const { container } = render(<MyTickets api={fake().api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    const view = screen.getByRole("group", { name: "View" });
    expect(within(view).getByRole("button", { name: "Table view" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(within(view).getByRole("button", { name: "Card view" }));
    expect(within(view).getByRole("button", { name: "Card view" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("table", { name: "My tickets" })).toBeNull();
    const cards = screen.getByRole("list", { name: "My tickets, cards" });
    expect(within(cards).getAllByRole("article")).toHaveLength(2);
    const card = within(cards).getByRole("article", { name: "HD-2026-0001" });
    expect(card.textContent).toContain("VPN disconnects every 20 minutes");
    expect(card.textContent).toContain("Priority");
    expect(card.textContent).toContain("High");
    expect(card.textContent).toContain("Unassigned");
    expect(card.textContent).toContain("Open");
    expect(screen.getByText("Showing 2 of 4")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(card).getByRole("button", { name: "Open HD-2026-0001" }));
    expect(await screen.findByRole("dialog", { name: "VPN disconnects every 20 minutes" })).toBeTruthy();
  });

  it("keeps the search, the segment and the groups in the card view", async () => {
    const user = userEvent.setup();
    render(<MyTickets api={fake().api} timeZone={TZ} />);
    await screen.findByRole("table", { name: "My tickets" });
    await user.click(within(screen.getByRole("group", { name: "View" })).getByRole("button", { name: "Card view" }));
    await user.click(screen.getByRole("radio", { name: /^All/ }));
    expect(within(screen.getByRole("list", { name: "My tickets, cards" })).getAllByRole("article")).toHaveLength(4);
    await user.selectOptions(screen.getByRole("combobox", { name: "Group" }), "status");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.replace(/\s*\d+$/, ""))).toEqual(["Open", "Waiting on you", "Resolved", "Closed"]);
    await user.type(screen.getByRole("searchbox", { name: "Search tickets" }), "payslip");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await user.click(within(screen.getByRole("group", { name: "View" })).getByRole("button", { name: "Table view" }));
    expect(within(screen.getByRole("table", { name: "My tickets" })).getAllByRole("row").length).toBeGreaterThan(1);
  });
});

describe("Files while raising a ticket (UX-E-203)", () => {
  const t = ticket({ id: "t9", number: "HD-2026-0009", subject: "VPN drops" });
  const raised = detail(t, { actions: ["reply", "close", "attach"], attachments: [] });
  const withFile: TicketDetail = { ...raised, attachments: [{ file: file("f9", "vpn-error.png"), addedBy: TARA }] };

  async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
    await user.type(within(dialog).getByLabelText(/^Subject/), "VPN drops");
    await user.type(within(dialog).getByLabelText(/^Details/), "Every 20 minutes since Monday.");
  }

  it("queues the chosen files and attaches them once the ticket exists", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/me/tickets" && c.method === "POST") return [201, raised];
      if (c.url === "/files/uploads") return upload("f9", "vpn-error.png");
      if (c.url === "/files/f9/complete") return [200, file("f9", "vpn-error.png")];
      if (c.url === "/tickets/t9/attachments") return [200, withFile];
      return [404, {}];
    });
    const onDone = vi.fn();
    const { container } = render(<RaiseTicketForm api={f.api} preset={{ category: "it", subject: "" }} onClose={noop} onDone={onDone} putFetch={stored} />);
    const dialog = await screen.findByRole("dialog", { name: "Raise a ticket" });
    await user.upload(within(dialog).getByLabelText("Attach a screenshot or file"), png("vpn-error.png"));
    const queue = within(dialog).getByRole("list", { name: "Files to attach" });
    expect(queue.textContent).toContain("vpn-error.png");
    expect(queue.textContent).toContain("Waiting");
    // Nothing is uploaded before the ticket exists: the upload API needs the ticket's ID to attach to.
    expect(f.calls.some((c) => c.url === "/files/uploads")).toBe(false);
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await fill(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Submit ticket" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(f.calls.map((c) => c.url)).toEqual(["/me/tickets", "/files/uploads", "/files/f9/complete", "/tickets/t9/attachments"]);
    expect(f.calls.find((c) => c.url === "/files/uploads")!.body).toMatchObject({ purpose: "ticket_attachment", originalName: "vpn-error.png" });
    expect(f.calls.at(-1)!.body).toEqual({ fileId: "f9" });
    expect((onDone.mock.calls[0]![0] as TicketDetail).attachments).toHaveLength(1);
  });

  it("refuses a file of the wrong type at once, and takes a queued file off again", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const f = routedApi(() => [404, {}]);
    render(<RaiseTicketForm api={f.api} preset={{ category: "it", subject: "" }} onClose={noop} onDone={noop} putFetch={stored} />);
    const dialog = await screen.findByRole("dialog", { name: "Raise a ticket" });
    const input = within(dialog).getByLabelText("Attach a screenshot or file");
    await user.upload(input, new File(["x"], "notes.txt", { type: "text/plain" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Upload a PDF, PNG or JPG, up to 10 MB.");
    expect(within(dialog).queryByRole("list", { name: "Files to attach" })).toBeNull();
    await user.upload(input, png("a.png"));
    await user.click(within(dialog).getByRole("button", { name: "Remove a.png" }));
    expect(within(dialog).queryByRole("list", { name: "Files to attach" })).toBeNull();
  });

  it("keeps the drawer open when a file fails after the ticket is raised, and retries only that file", async () => {
    const user = userEvent.setup();
    let completes = 0;
    const f = routedApi((c) => {
      if (c.url === "/me/tickets" && c.method === "POST") return [201, raised];
      if (c.url === "/files/uploads") return upload("f9", "vpn-error.png");
      if (c.url === "/files/f9/complete") return ++completes === 1 ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "scan_pending" }] : [200, file("f9", "vpn-error.png")];
      if (c.url === "/tickets/t9/attachments") return [200, withFile];
      return [404, {}];
    });
    const onDone = vi.fn();
    render(<RaiseTicketForm api={f.api} preset={{ category: "it", subject: "" }} onClose={noop} onDone={onDone} putFetch={stored} />);
    const dialog = await screen.findByRole("dialog", { name: "Raise a ticket" });
    await user.upload(within(dialog).getByLabelText("Attach a screenshot or file"), png("vpn-error.png"));
    await fill(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Submit ticket" }));
    const queue = await within(dialog).findByRole("list", { name: "Files to attach" });
    await waitFor(() => expect(queue.textContent).toContain("The file is still being checked for malware. Try again in a minute."));
    expect(within(dialog).getByText(/HD-2026-0009 is raised/)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    // The ticket exists: its fields are closed, and only the files are tried again.
    expect((within(dialog).getByLabelText(/^Subject/) as HTMLInputElement).disabled).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Attach again" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(f.calls.filter((c) => c.url === "/me/tickets")).toHaveLength(1);
    expect(f.calls.filter((c) => c.url === "/files/uploads")).toHaveLength(1);
    expect(f.calls.filter((c) => c.url === "/files/f9/complete")).toHaveLength(2);
  });

  it("lets the person leave with the ticket raised when a file can't be attached", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/me/tickets" && c.method === "POST") return [201, raised];
      if (c.url === "/files/uploads") return upload("f9", "vpn-error.png");
      if (c.url === "/files/f9/complete") return [200, { ...file("f9", "vpn-error.png", "rejected"), rejectionReason: "infected" }];
      return [404, {}];
    });
    const onDone = vi.fn();
    render(<RaiseTicketForm api={f.api} preset={{ category: "it", subject: "" }} onClose={noop} onDone={onDone} putFetch={stored} />);
    const dialog = await screen.findByRole("dialog", { name: "Raise a ticket" });
    await user.upload(within(dialog).getByLabelText("Attach a screenshot or file"), png("vpn-error.png"));
    await fill(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Submit ticket" }));
    await waitFor(() => expect(within(dialog).getByRole("list", { name: "Files to attach" }).textContent).toContain("The malware check refused this file."));
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledWith(raised);
  });
});

describe("Files with a reply (UX-E-203)", () => {
  const t = ticket({ id: "t1", status: "in_progress", assignee: IRFAN });

  it("attaches the chosen files to the ticket, then sends the reply", async () => {
    const user = userEvent.setup();
    const before = detail(t, { actions: ["reply", "close", "attach"], attachments: [] });
    const after: TicketDetail = { ...before, attachments: [{ file: file("f7", "log.png"), addedBy: TARA }] };
    const f = routedApi((c: Call) => {
      if (c.url === "/files/uploads") return upload("f7", "log.png");
      if (c.url === "/files/f7/complete") return [200, file("f7", "log.png")];
      if (c.url === "/tickets/t1/attachments") return [200, after];
      if (c.url === "/tickets/t1/messages") return [200, after];
      if (c.url === "/tickets/t1") return [200, before];
      return [404, {}];
    });
    render(<TicketSheet api={f.api} id="t1" timeZone={TZ} position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    const sheet = await screen.findByRole("dialog", { name: t.subject });
    await user.click(await within(sheet).findByRole("button", { name: "Add a reply" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a reply" });
    await user.upload(within(dialog).getByLabelText("Attach a file"), png("log.png"));
    expect(within(dialog).getByRole("list", { name: "Files to attach" }).textContent).toContain("log.png");
    await user.type(within(dialog).getByLabelText(/^Message/), "Here is the log.");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    expect(await screen.findByRole("status", { name: "Reply sent" })).toBeTruthy();
    const posts = f.calls.filter((c) => c.method === "POST").map((c) => c.url);
    expect(posts).toEqual(["/files/uploads", "/files/f7/complete", "/tickets/t1/attachments", "/tickets/t1/messages"]);
  });

  it("shows an attached file on the ticket even when the reply is then refused, and does not send it twice", async () => {
    const user = userEvent.setup();
    const before = detail(t, { actions: ["reply", "close", "attach"], attachments: [] });
    const after: TicketDetail = { ...before, attachments: [{ file: file("f7", "log.png"), addedBy: TARA }] };
    let sends = 0;
    const f = routedApi((c: Call) => {
      if (c.url === "/files/uploads") return upload("f7", "log.png");
      if (c.url === "/files/f7/complete") return [200, file("f7", "log.png")];
      if (c.url === "/tickets/t1/attachments") return [200, after];
      if (c.url === "/tickets/t1/messages") return ++sends === 1 ? [500, {}] : [200, after];
      if (c.url === "/tickets/t1") return [200, sends > 0 ? after : before];
      return [404, {}];
    });
    render(<TicketSheet api={f.api} id="t1" timeZone={TZ} position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    const sheet = await screen.findByRole("dialog", { name: t.subject });
    await user.click(await within(sheet).findByRole("button", { name: "Add a reply" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a reply" });
    await user.upload(within(dialog).getByLabelText("Attach a file"), png("log.png"));
    await user.type(within(dialog).getByLabelText(/^Message/), "Here is the log.");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(within(dialog).getByRole("list", { name: "Files to attach" }).textContent).toContain("Attached"));
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    // The file is on the ticket behind the dialog.
    await waitFor(() => expect(within(sheet).getByText("log.png")).toBeTruthy());
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    expect(await screen.findByRole("status", { name: "Reply sent" })).toBeTruthy();
    expect(f.calls.filter((c) => c.url === "/files/uploads")).toHaveLength(1);
    expect(f.calls.filter((c) => c.url === "/tickets/t1/attachments")).toHaveLength(1);
    expect(f.calls.filter((c) => c.url === "/tickets/t1/messages")).toHaveLength(2);
  });

  it("holds the reply back when a file fails, and offers no picker when the ticket takes no files", async () => {
    const user = userEvent.setup();
    const before = detail(t, { actions: ["reply", "close", "attach"], attachments: [] });
    const f = routedApi((c: Call) => {
      if (c.url === "/files/uploads") return upload("f7", "log.png");
      if (c.url === "/files/f7/complete") return [200, file("f7", "log.png")];
      if (c.url === "/tickets/t1/attachments") return [409, { type: "about:blank", title: "Conflict", status: 409, code: "attachment_limit" }];
      if (c.url === "/tickets/t1") return [200, before];
      return [404, {}];
    });
    const first = render(<TicketSheet api={f.api} id="t1" timeZone={TZ} position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    await user.click(await screen.findByRole("button", { name: "Add a reply" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a reply" });
    await user.upload(within(dialog).getByLabelText("Attach a file"), png("log.png"));
    await user.type(within(dialog).getByLabelText(/^Message/), "Here is the log.");
    await user.click(within(dialog).getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(within(dialog).getByRole("list", { name: "Files to attach" }).textContent).toContain("This ticket already has five files."));
    expect(f.calls.some((c) => c.url === "/tickets/t1/messages")).toBe(false);
    first.unmount();

    const g = routedApi((c: Call) => (c.url === "/tickets/t1" ? [200, detail(t, { actions: ["reply", "close"] })] : [404, {}]));
    render(<TicketSheet api={g.api} id="t1" timeZone={TZ} position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    await user.click(await screen.findByRole("button", { name: "Add a reply" }));
    const plain = await screen.findByRole("dialog", { name: "Add a reply" });
    expect(within(plain).queryByLabelText("Attach a file")).toBeNull();
  });
});
