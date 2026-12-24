// KL-116 (IMP-389; design 04-06): a company's only administrator asks the platform team for a
// second one, with the person's email and name, and follows the request: requested, fulfilled
// (the invitation's expiry shown), waiting for them to accept, completed, or ended. Cancelling is
// offered while it is open or fulfilled; when filing is not available the screen says why.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { SecondAdminPanel } from "./second-admin";

const TZ = "Asia/Kolkata";
const request = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "r1",
  status,
  requestedAt: "2026-12-02T04:30:00Z",
  expiresAt: "2026-12-09T04:30:00Z",
  fulfilledAt: null,
  invitationExpiresAt: null,
  closedAt: null,
  recipientName: "Arun Prakash",
  requestedByName: "Divya Natarajan",
  ...extra,
});

function server(states: unknown[], on?: (c: Call) => Reply | undefined) {
  let n = 0;
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/second-admin-request") return [200, states[Math.min(n++, states.length - 1)]];
    return [500];
  });
}

describe("SecondAdminPanel", () => {
  it("files a request with the person's email and name, then shows it as requested", async () => {
    const { api, calls } = server([{ available: true, request: null }], (c) =>
      c.method === "POST" && c.url === "/second-admin-request" ? [201, { available: false, request: request("open") }] : undefined,
    );
    const { container } = render(<SecondAdminPanel api={api} timeZone={TZ} />);
    await screen.findByRole("heading", { name: "Add a second administrator" });
    await userEvent.type(screen.getByLabelText("Email address"), "arun.prakash@ats.example");
    await userEvent.type(screen.getByLabelText("Display name"), "Arun Prakash");
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));
    await screen.findByText("Requested");
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ email: "arun.prakash@ats.example", displayName: "Arun Prakash" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(screen.getByText(/By Divya Natarajan/).textContent).toContain("2 Dec 2026");
    expect(screen.getByRole("button", { name: "Cancel request" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks for an email and a name before sending", async () => {
    const { api, calls } = server([{ available: true, request: null }]);
    render(<SecondAdminPanel api={api} timeZone={TZ} />);
    await userEvent.click(await screen.findByRole("button", { name: "Send request" }));
    expect((await screen.findByText("Give the person's email address.")).textContent).toBeTruthy();
    expect(screen.getByText("Give the person's name.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("shows a fulfilled request waiting for the person, with the invitation's expiry", async () => {
    const { api } = server([
      { available: false, request: request("fulfilled", { fulfilledAt: "2026-12-03T08:30:00Z", invitationExpiresAt: "2026-12-06T08:30:00Z" }) },
    ]);
    const { container } = render(<SecondAdminPanel api={api} timeZone={TZ} />);
    await screen.findByText("Fulfilled by the platform team");
    expect(screen.getByText("Waiting for Arun Prakash to accept")).toBeTruthy();
    expect(screen.getByText(/Invitation expires 6 Dec 2026/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("cancels after confirming, and the form returns", async () => {
    const { api, calls } = server([{ available: false, request: request("open") }, { available: true, request: request("cancelled", { closedAt: "2026-12-02T05:00:00Z" }) }], (c) =>
      c.method === "DELETE" && c.url === "/second-admin-request" ? [204] : undefined,
    );
    render(<SecondAdminPanel api={api} timeZone={TZ} />);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel request" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel the request" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByText(/The request was cancelled/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send request" })).toBeTruthy();
  });

  it.each([
    ["expired", "Request expired"],
    ["invitation_expired", "Invitation expired"],
    ["checks_failed", "Arun Prakash's account is active, but not as administrator yet"],
    ["completed", "Arun Prakash is now an organization administrator"],
  ])("says what happened to a %s request", async (status, words) => {
    const { api } = server([{ available: status !== "completed", request: request(status) }]);
    render(<SecondAdminPanel api={api} timeZone={TZ} />);
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it("explains when a request can't be filed", async () => {
    const { api } = server([{ available: false, request: null }]);
    render(<SecondAdminPanel api={api} timeZone={TZ} />);
    expect(await screen.findByText("Only for a single-administrator company")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
  });

  it("shows the server's refusal when the request is no longer available", async () => {
    const { api } = server([{ available: true, request: null }], (c) =>
      c.method === "POST" ? [409, { type: "/problems/conflict", title: "x", status: 409, code: "second_admin_not_available" }] : undefined,
    );
    render(<SecondAdminPanel api={api} timeZone={TZ} />);
    await userEvent.type(await screen.findByLabelText("Email address"), "a@b.example");
    await userEvent.type(screen.getByLabelText("Display name"), "A B");
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("alert")).textContent).toContain("can't be requested now");
  });
});
