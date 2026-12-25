// D-52 (IMP-393): Settings › Network access. Off by default; saving the ranges, turning the list on
// as a request for a second org admin, the lockout warning before a change that would leave the
// caller's own address outside the list, approving another admin's request, and the read-only view.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { IpAllowlistPanel, rangesOf } from "./ip-allowlist";

const TZ = "Asia/Kolkata";
const base = {
  enabled: false,
  ranges: [] as string[],
  updatedAt: "2026-12-24T05:00:00Z",
  callerAddress: "198.51.100.7",
  callerAllowed: true,
  secondAdminAvailable: true,
  request: null as unknown,
};
const request = (extra: Record<string, unknown> = {}) => ({
  id: "r1",
  status: "open",
  ranges: ["198.51.100.0/24"],
  requestedBy: "Asha A",
  requestedByMe: false,
  requestedAt: "2026-12-24T05:00:00Z",
  expiresAt: "2026-12-27T05:00:00Z",
  ...extra,
});

function server(states: unknown[], on?: (c: Call) => Reply | undefined) {
  let n = 0;
  return routedApi((c) => {
    const special = on?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/organization/ip-allowlist") return [200, states[Math.min(n++, states.length - 1)], { etag: `"${n}"` }];
    if (c.method === "GET" && c.url === "/policy-settings") return [200, { data: [] }];
    return [500];
  });
}

describe("rangesOf", () => {
  it("reads one entry a line or comma, dropping blanks", () => {
    expect(rangesOf(" 198.51.100.0/24\n\n2001:db8::/32 , 203.0.113.7\n")).toEqual(["198.51.100.0/24", "2001:db8::/32", "203.0.113.7"]);
  });
});

describe("IpAllowlistPanel", () => {
  it("is off by default and saves ranges without turning it on", async () => {
    const { api, calls } = server([base, { ...base, ranges: ["198.51.100.0/24"] }], (c) =>
      c.method === "PUT" ? [200, { ...base, ranges: ["198.51.100.0/24"] }, { etag: '"2"' }] : undefined,
    );
    const { container } = render(<IpAllowlistPanel api={api} canManage timeZone={TZ} />);
    expect(await screen.findByText("Off")).toBeTruthy();
    expect(screen.getByText("198.51.100.7")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Allowed addresses and ranges"), "198.51.100.0/24");
    await userEvent.click(screen.getByRole("button", { name: "Save ranges" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toEqual({ enabled: false, ranges: ["198.51.100.0/24"] });
    expect(put.headers.get("If-Match")).toBe('"1"');
    expect((await screen.findByRole("status", { name: "IP allow-list saved" })).textContent).toContain("The list is still off.");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("turns it on as a request, warning first when the caller's address is outside", async () => {
    let puts = 0;
    const { api, calls } = server([{ ...base, ranges: ["10.0.0.0/8"], callerAllowed: false }, { ...base, ranges: ["10.0.0.0/8"], request: request({ requestedByMe: true }) }], (c) => {
      if (c.method !== "PUT") return undefined;
      puts++;
      return puts === 1 ? [409, { code: "would_lock_you_out" }] : [202, { ...base, request: request({ requestedByMe: true }) }, { etag: '"2"' }];
    });
    render(<IpAllowlistPanel api={api} canManage timeZone={TZ} />);
    expect(await screen.findByText("is not in the list")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Turn on…" }));
    const confirm = screen.getByRole("dialog", { name: "Turn on the IP allow-list?" });
    expect(confirm.textContent).toContain("Another org admin must approve this within 72 hours.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Send for approval" }));
    const warn = await screen.findByRole("dialog", { name: "Your address isn't in the list" });
    expect(warn.textContent).toContain("198.51.100.7");
    await userEvent.click(within(warn).getByRole("button", { name: "Save anyway" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT").length).toBe(2));
    expect(calls.filter((c) => c.method === "PUT")[1]!.body).toEqual({ enabled: true, ranges: ["10.0.0.0/8"], acceptSelfLockout: true });
    expect((await screen.findByRole("status", { name: "Request sent" })).textContent).toContain("Another org admin must approve it within 72 hours.");
    expect(await screen.findByText("Waiting for a second org admin")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve and turn on" })).toBeNull();
  });

  it("lets another org admin approve a request", async () => {
    const { api, calls } = server([{ ...base, request: request() }, { ...base, enabled: true, ranges: ["198.51.100.0/24"], request: request({ status: "approved" }) }], (c) =>
      c.method === "POST" && c.url === "/organization/ip-allowlist/requests/r1/approve" ? [200, base, { etag: '"3"' }] : undefined,
    );
    render(<IpAllowlistPanel api={api} canManage timeZone={TZ} />);
    expect(await screen.findByText(/Asha A asked to turn the list on with 1 range/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Approve and turn on" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(await screen.findByText("On")).toBeTruthy();
  });

  it("names the line the server refused", async () => {
    const { api } = server([base], (c) => (c.method === "PUT" ? [422, { errors: [{ pointer: "/ranges/1", code: "invalid", message: "Enter an address or block such as 198.51.100.0/24 or 2001:db8::/32." }] }] : undefined));
    render(<IpAllowlistPanel api={api} canManage timeZone={TZ} />);
    await userEvent.type(await screen.findByLabelText("Allowed addresses and ranges"), "10.0.0.0/8{enter}nonsense");
    await userEvent.click(screen.getByRole("button", { name: "Save ranges" }));
    expect(await screen.findByText(/^Line 2: Enter an address/)).toBeTruthy();
    expect(screen.getByLabelText("Allowed addresses and ranges").getAttribute("aria-invalid")).toBe("true");
  });

  it("explains that turning it on needs a second org admin", async () => {
    const { api } = server([{ ...base, ranges: ["10.0.0.0/8"], secondAdminAvailable: false }]);
    render(<IpAllowlistPanel api={api} canManage timeZone={TZ} />);
    expect(await screen.findByText(/needs a second org admin to approve it/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Turn on…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("link", { name: "Ask for a second administrator" }).getAttribute("href")).toBe("/admin/users?tab=second-admin");
  });

  it("is read-only without the manage permission", async () => {
    const { api } = server([{ ...base, enabled: true, ranges: ["198.51.100.0/24"] }]);
    render(<IpAllowlistPanel api={api} canManage={false} timeZone={TZ} />);
    expect(await screen.findByText("On")).toBeTruthy();
    expect((screen.getByLabelText("Allowed addresses and ranges") as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Save ranges" })).toBeNull();
  });
});
