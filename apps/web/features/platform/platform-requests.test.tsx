// KL-116 (IMP-389; design 02-07): the platform team's open second-administrator requests, with the
// company and the times only, and Fulfil after a confirmation. A refusal is one generic message.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SecondAdminRequestsView } from "./platform-requests";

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
    expect(screen.getByRole("status").textContent).toContain("Tamil Bytes");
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
