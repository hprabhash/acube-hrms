// Z-44b (KL-109; IMP-358): a ticket's attachments. The requester or a handler uploads a
// ticket_attachment file and attaches it from the ticket's details; both open it through its link.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { TicketDetail } from "./helpdesk-client";
import { TicketSheet } from "./ticket-sheet";
import { detail, IRFAN, TARA, ticket } from "./helpdesk-test-data";

const noop = () => {};
const stored = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
const file = (id: string, name: string, status = "ready") => ({ id, purpose: "ticket_attachment" as const, originalName: name, contentType: "image/png", sizeBytes: 48_213, status: status as "ready", createdAt: "2026-11-28T06:00:00Z" });

describe("ticket attachments (Z-44b)", () => {
  it("uploads a file and attaches it, then lists it to open", async () => {
    const user = userEvent.setup();
    const t = ticket({ id: "t1", status: "in_progress", assignee: IRFAN });
    const before = detail(t, { actions: ["reply", "close", "attach"], attachments: [] });
    const after: TicketDetail = { ...before, attachments: [{ file: file("f9", "vpn-error.png"), addedBy: TARA }] };
    let attached = false;
    const f = routedApi((c) => {
      if (c.url === "/files/uploads") return [201, { file: file("f9", "vpn-error.png", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-11-28T06:15:00Z" } }];
      if (c.url === "/files/f9/complete") return [200, file("f9", "vpn-error.png")];
      if (c.url === "/tickets/t1/attachments") return (attached = true), [200, after];
      if (c.url === "/tickets/t1") return [200, attached ? after : before];
      return [404, {}];
    });
    const { container } = render(<TicketSheet api={f.api} id="t1" timeZone="Asia/Kolkata" position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    const s = await screen.findByRole("dialog", { name: t.subject });
    const section = within(s).getByRole("region", { name: "Attachments" });
    expect(within(section).getByText("No files yet.")).toBeTruthy();
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await user.upload(within(section).getByLabelText("Attach a file"), new File(["png"], "vpn-error.png", { type: "image/png" }));
    await waitFor(() => expect(within(section).getByRole("button", { name: "Open vpn-error.png" })).toBeTruthy());
    expect(f.calls.find((c) => c.url === "/files/uploads")!.body).toMatchObject({ purpose: "ticket_attachment", originalName: "vpn-error.png" });
    expect(f.calls.find((c) => c.url === "/tickets/t1/attachments")!.body).toEqual({ fileId: "f9" });
    expect(within(section).getByText(/Added by Tara T/)).toBeTruthy();
  });

  it("offers no upload once the ticket takes no more, and says the API's refusal", async () => {
    const user = userEvent.setup();
    const t = ticket({ id: "t2", status: "resolved", resolvedAt: "2026-11-29T04:00:00Z", reopenUntil: "2026-12-06T04:00:00Z" });
    const f = routedApi((c) => (c.url === "/tickets/t2" ? [200, detail(t, { actions: ["reopen"], attachments: [{ file: file("f1", "log.pdf"), addedBy: IRFAN }] })] : [404, {}]));
    render(<TicketSheet api={f.api} id="t2" timeZone="Asia/Kolkata" position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    const s = await screen.findByRole("dialog", { name: t.subject });
    const section = within(s).getByRole("region", { name: "Attachments" });
    expect(within(section).queryByLabelText("Attach a file")).toBeNull();
    expect(within(section).getByRole("button", { name: "Open log.pdf" })).toBeTruthy();

    const open = ticket({ id: "t3", status: "open" });
    const g = routedApi((c) => {
      if (c.url === "/files/uploads") return [201, { file: file("f8", "a.png", "pending"), upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-11-28T06:15:00Z" } }];
      if (c.url === "/files/f8/complete") return [200, file("f8", "a.png")];
      if (c.url === "/tickets/t3/attachments") return [409, { type: "about:blank", title: "Conflict", status: 409, code: "attachment_limit" }];
      if (c.url === "/tickets/t3") return [200, detail(open, { actions: ["reply", "close", "attach"], attachments: [] })];
      return [404, {}];
    });
    render(<TicketSheet api={g.api} id="t3" timeZone="Asia/Kolkata" position={{ index: 0, total: 1 }} onMove={noop} onClose={noop} onChanged={noop} putFetch={stored} />);
    const s3 = await screen.findByRole("dialog", { name: open.subject });
    await user.upload(within(s3).getByLabelText("Attach a file"), new File(["png"], "a.png", { type: "image/png" }));
    expect((await within(s3).findByRole("alert")).textContent).toBe("This ticket already has five files.");
  });
});
