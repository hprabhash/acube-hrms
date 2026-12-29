// Signed in now (04-04; IMP-216, KL-75): the organization's live sessions within the viewer's
// users.view scope, most recently active first. Signing a person out ends every session of theirs
// (DELETE /users/{userId}/sessions); the viewer's own session is marked and offers no sign-out.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LiveSessionsPanel } from "./live-sessions";

const CHITRA = {
  id: "s-chitra",
  user: { userId: "u-chitra", displayName: "Chitra C", email: "chitra@acube.example" },
  createdAt: "2026-12-19T03:10:00Z",
  lastSeenAt: "2026-12-19T04:42:00Z",
  ip: "203.0.113.24",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  current: false,
};
const ME = {
  id: "s-me",
  user: { userId: "u-asha", displayName: "Asha A", email: "asha@acube.example" },
  createdAt: "2026-12-19T02:00:00Z",
  lastSeenAt: "2026-12-19T04:40:00Z",
  ip: null,
  userAgent: null,
  current: true,
};

function server(pages: unknown[][], on?: (c: Call) => Reply | undefined) {
  let n = 0;
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/live-sessions") {
      const data = pages[Math.min(n++, pages.length - 1)]!;
      return [200, { data, total: data.length + 3 }];
    }
    return [500];
  });
}

describe("LiveSessionsPanel", () => {
  it("lists who is signed in: person, address, device, when, and marks this session", async () => {
    const { api } = server([[CHITRA, ME]]);
    const { container } = render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage />);
    const table = await screen.findByRole("table", { name: "Signed in now" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual(["Chitra Cchitra@acube.example", "Asha Aasha@acube.example"]);
    expect(within(rows[0]!).getByText("203.0.113.24")).toBeTruthy();
    expect(within(rows[0]!).getByText("Chrome on Windows")).toBeTruthy();
    expect(within(rows[0]!).getByText("19 Dec 2026, 08:40")).toBeTruthy();
    expect(within(rows[0]!).getByText("19 Dec 2026, 10:12")).toBeTruthy();
    expect(within(rows[1]!).getByText("Not recorded")).toBeTruthy();
    expect(within(rows[1]!).getByText("Unknown browser")).toBeTruthy();
    expect(within(rows[1]!).getByText("This session")).toBeTruthy();
    expect(within(rows[1]!).queryByRole("button")).toBeNull();
    expect(screen.getByText("Showing the 2 most recently active of 5 live sessions. A session ends after its idle time without activity.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("signs a person out of every session after confirming, and reads the list again", async () => {
    const { api, calls } = server([[CHITRA, ME], [ME]], (c) => (c.method === "DELETE" && c.url === "/users/u-chitra/sessions" ? [204] : undefined));
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign out Chitra C everywhere" }));
    const dialog = await screen.findByRole("dialog", { name: "Sign Chitra C out everywhere?" });
    expect(within(dialog).getByText(/Every session of theirs ends now/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out everywhere" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Signed out everywhere" })).textContent).toContain("Chitra C is signed out of every session.");
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["/users/u-chitra/sessions"]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Sign out Chitra C everywhere" })).toBeNull());
    expect(calls.filter((c) => c.url === "/live-sessions").length).toBe(2);
  });

  it("shows the server's refusal and keeps the dialog open", async () => {
    const { api } = server([[CHITRA, ME]], (c) => (c.method === "DELETE" ? [403, { status: 403, code: "not_dominant" }] : undefined));
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign out Chitra C everywhere" }));
    const dialog = await screen.findByRole("dialog", { name: "Sign Chitra C out everywhere?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out everywhere" }));
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Sign Chitra C out everywhere?" })).toBeTruthy();
  });

  it("offers no sign-out without users.manage", async () => {
    const { api } = server([[CHITRA, ME]]);
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage={false} />);
    await screen.findByRole("table", { name: "Signed in now" });
    expect(screen.queryByRole("button", { name: /out everywhere/ })).toBeNull();
  });

  it("says when nobody is signed in, and retries after a failure", async () => {
    let fail = true;
    const { api } = routedApi((c) => {
      if (c.url !== "/live-sessions") return [500];
      if (fail) return [500, { status: 500 }];
      return [200, { data: [], total: 0 }];
    });
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage />);
    const retry = await screen.findByRole("button", { name: /Try again/ });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByText("Nobody in your scope is signed in right now.")).toBeTruthy();
  });

  // IMP-224 (KL-75; design 04-04): "Sign everyone out" for incident response, all-branch only.
  it("signs everyone out after confirming, including the viewer, and reports the counts", async () => {
    const user = userEvent.setup();
    const { api, calls } = server([[CHITRA, ME]], (c) => (c.method === "POST" && c.url === "/live-sessions/sign-out-all" ? [200, { signedOut: 4, skipped: 1 }] : undefined));
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage canSignOutAll />);
    await screen.findByRole("table", { name: "Signed in now" });
    await user.click(screen.getByRole("button", { name: "Sign everyone out" }));
    const dialog = screen.getByRole("dialog", { name: "Sign everyone out?" });
    expect(within(dialog).getByText(/including yours/)).toBeTruthy();
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Sign everyone out" }));
    expect(await screen.findByText("Everyone was signed out, including you: 4 people signed out, 1 skipped because they hold access you may not remove.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")).toBe("/sign-in");
    expect(calls.filter((c) => c.url === "/live-sessions/sign-out-all")).toHaveLength(1);
  });

  it("offers Sign everyone out only with users.manage for all branches", async () => {
    const { api } = server([[CHITRA, ME]]);
    render(<LiveSessionsPanel api={api} timeZone="Asia/Kolkata" canManage />);
    await screen.findByRole("table", { name: "Signed in now" });
    expect(screen.queryByRole("button", { name: "Sign everyone out" })).toBeNull();
  });
});
