// KL-116 (IMP-389; design 02-07): the platform team's open second-administrator requests, with the
// company and the times only, and Fulfil after a confirmation. A refusal is one generic message.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SecondAdminRequestsView, SuspensionRequestsView } from "./platform-requests";

const REQ = { id: "0193a7aa-0000-7000-8000-000000000001", tenantId: "t1", tenantName: "Tamil Bytes", requestedAt: "2026-12-05T04:00:00Z", expiresAt: "2026-12-12T04:00:00Z" };

function server(pages: unknown[][], on?: (c: Call) => Reply | undefined) {
  let n = 0;
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/platform/second-admin-requests") return [200, { data: pages[Math.min(n++, pages.length - 1)], page: { limit: 100, nextCursor: null } }];
    return [500];
  });
}

describe("SecondAdminRequestsView", () => {
  it("lists open requests with the company and times, never a recipient", async () => {
    const { api } = server([[REQ]]);
    const { container } = render(<SecondAdminRequestsView api={api} />);
    const row = (await screen.findByText("Tamil Bytes")).closest("tr")!;
    expect(within(row).getByText(/5 Dec 2026/)).toBeTruthy();
    expect(within(row).getByText(/12 Dec 2026/)).toBeTruthy();
    expect(screen.getByText(/recipients are never shown/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("fulfils after confirming and refreshes the list", async () => {
    const { api, calls } = server([[REQ], []], (c) => (c.method === "POST" ? [204] : undefined));
    render(<SecondAdminRequestsView api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Fulfil the request for Tamil Bytes" }));
    expect(screen.getByRole("heading", { name: "Fulfil the request for Tamil Bytes?" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Fulfil request" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === `/platform/second-admin-requests/${REQ.id}/fulfil`)).toBe(true));
    expect(await screen.findByText("No open requests.")).toBeTruthy();
    expect((await screen.findByRole("status", { name: "Request fulfilled" })).textContent).toContain("The request for Tamil Bytes was fulfilled.");
  });

  it("shows the one generic refusal", async () => {
    const { api } = server([[REQ]], (c) => (c.method === "POST" ? [409, { code: "second_admin_not_fulfillable" }] : undefined));
    render(<SecondAdminRequestsView api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Fulfil the request for Tamil Bytes" }));
    await userEvent.click(screen.getByRole("button", { name: "Fulfil request" }));
    expect((await screen.findByRole("alert")).textContent).toContain("can't be fulfilled");
  });

  it("says when there are none", async () => {
    const { api } = server([[]]);
    render(<SecondAdminRequestsView api={api} />);
    expect(await screen.findByText("No open requests.")).toBeTruthy();
  });
});

// KL-116 part 2 (IMP-391; design 02-07): suspension requests with the company, the reason, the time
// and the status only; Dismiss and Suspend company for an open one, each after a confirmation.
describe("SuspensionRequestsView", () => {
  const OPEN = { id: "s1", tenantId: "t1", tenantName: "Tamil Bytes", reasonCode: "hostile_or_compromised_account", requestedAt: "2026-12-07T12:50:00Z", status: "open" };
  const DONE = { id: "s0", tenantId: "t2", tenantName: "Northstar Labs", reasonCode: "other", requestedAt: "2026-12-01T05:30:00Z", status: "dismissed" };
  function sserver(pages: unknown[][], on?: (c: Call) => Reply | undefined) {
    let n = 0;
    return routedApi((c) => {
      const special = on?.(c);
      if (special) return special;
      if (c.method === "GET" && c.url === "/platform/suspension-requests") return [200, { data: pages[Math.min(n++, pages.length - 1)], page: { limit: 100, nextCursor: null } }];
      return [500];
    });
  }

  it("lists requests with reason and status; actions only for an open one", async () => {
    const { api } = sserver([[DONE, OPEN]]);
    const { container } = render(<SuspensionRequestsView api={api} />);
    const open = (await screen.findByText("Tamil Bytes")).closest("tr")!;
    expect(within(open).getByText("Hostile or compromised account")).toBeTruthy();
    expect(within(open).getByText("Open")).toBeTruthy();
    expect(within(open).getByRole("button", { name: "Suspend company Tamil Bytes" })).toBeTruthy();
    const done = screen.getByText("Northstar Labs").closest("tr")!;
    expect(within(done).getByText("Dismissed")).toBeTruthy();
    expect(within(done).queryByRole("button")).toBeNull();
    expect(screen.getByText(/never sees who filed a request or whom it concerns/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("suspends after confirming", async () => {
    const { api, calls } = sserver([[OPEN], [{ ...OPEN, status: "actioned" }]], (c) => (c.method === "POST" ? [204] : undefined));
    render(<SuspensionRequestsView api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Suspend company Tamil Bytes" }));
    const dialog = screen.getByRole("dialog", { name: "Suspend Tamil Bytes?" });
    expect(dialog.textContent).toContain("Everyone in the company is signed out and can't sign in.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Suspend company" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/platform/suspension-requests/s1/action")).toBe(true));
    expect(await screen.findByText("Suspended")).toBeTruthy();
  });

  it("dismisses after confirming", async () => {
    const { api, calls } = sserver([[OPEN], [{ ...OPEN, status: "dismissed" }]], (c) => (c.method === "POST" ? [204] : undefined));
    render(<SuspensionRequestsView api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Dismiss the request for Tamil Bytes" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/platform/suspension-requests/s1/dismiss")).toBe(true));
    expect(await screen.findByText("Dismissed")).toBeTruthy();
  });

  it("says when the request is no longer eligible", async () => {
    const { api } = sserver([[OPEN], [{ ...OPEN, status: "dismissed" }]], (c) => (c.method === "POST" ? [409, { code: "no_longer_eligible" }] : undefined));
    render(<SuspensionRequestsView api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Suspend company Tamil Bytes" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Suspend company" }));
    expect((await screen.findByRole("status", { name: "Request dismissed" })).textContent).toContain("Request dismissed: no longer eligible");
  });
});
