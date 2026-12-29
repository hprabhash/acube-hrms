// UX-B-040 (Audit.dc.html L1028-1049, L2299-2303): the list's toolbar: a search box ("Search
// people, records, IPs or actions"), the Filter menu (Module and Result) and the category segment
// with Settings; each narrows GET /audit-events and keeps the others.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AuditLog } from "./audit-log";

const page = (data: unknown[]) => ({ data, page: { limit: 50, nextCursor: null } });
const event = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  occurredAt: "2026-12-08T04:42:04Z",
  actor: { type: "user", user: { id: "u1", displayName: "Divya Natarajan" } },
  action: "employee.updated",
  entityType: "employee",
  entityId: "00000000-0000-7000-8000-0000000000a5",
  requestId: "req_7Hk2p9",
  details: {},
  result: "success",
  ip: "203.0.113.10",
  client: null,
  sensitive: null,
  changes: null,
  ...over,
});
const lists = (calls: Call[]) => calls.filter((c) => c.url === "/audit-events").map((c) => new URLSearchParams(c.search));

describe("Audit log toolbar (UX-B-040)", () => {
  it("searches people, records, IPs or actions, and keeps the category", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [404]));
    const user = userEvent.setup();
    const { container } = render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const bar = await screen.findByRole("search", { name: "Audit events" });
    await user.click(within(bar).getByRole("button", { name: "Sign-in and security" }));
    await waitFor(() => expect(lists(calls).at(-1)!.get("actionPrefix")).toBe("auth"));
    await user.type(within(bar).getByRole("searchbox", { name: "Search people, records, IPs or actions" }), "203.0.113{Enter}");
    await waitFor(() => expect([lists(calls).at(-1)!.get("q"), lists(calls).at(-1)!.get("actionPrefix")]).toEqual(["203.0.113", "auth"]));
    expect(await axeViolations(container)).toEqual([]);
    // One letter is too short to search: the list is not asked again, and the box says so.
    const before = lists(calls).length;
    await user.clear(within(bar).getByRole("searchbox"));
    await user.type(within(bar).getByRole("searchbox"), "a{Enter}");
    expect(await within(bar).findByText("Type 2 characters or more.")).toBeTruthy();
    expect(lists(calls)).toHaveLength(before);
    // Emptied, the search is gone.
    await user.clear(within(bar).getByRole("searchbox"));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(lists(calls).at(-1)!.get("q")).toBeNull());
  });

  it("offers Settings as a category: every company settings change", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const bar = await screen.findByRole("search", { name: "Audit events" });
    const segment = within(bar).getByRole("group", { name: "Category" });
    expect(within(segment).getAllByRole("button").map((b) => b.textContent)).toEqual(["All", "Sensitive data", "Approvals", "Settings", "Sign-in and security"]);
    await user.click(within(segment).getByRole("button", { name: "Settings" }));
    await waitFor(() => expect(lists(calls).at(-1)!.get("settings")).toBe("true"));
    expect(lists(calls).at(-1)!.get("actionPrefix")).toBeNull();
    expect(screen.getByText("Changes of the company's settings, in every module.")).toBeTruthy();
  });

  it("filters by module and result from the Filter menu, with Clear", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/audit-events" ? [200, page([event("a1")])] : [404]));
    const user = userEvent.setup();
    render(<AuditLog api={api} timeZone="Asia/Kolkata" />);
    const bar = await screen.findByRole("search", { name: "Audit events" });
    // The menu by keyboard, as the kit's own test: Module's submenu, then Employees and Payroll.
    within(bar).getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Module/ });
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("menuitemcheckbox", { name: "Employees" });
    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    // A module is every prefix its actions use: Payroll is payroll_run and tax_proof as well.
    await waitFor(() => expect(lists(calls).at(-1)!.getAll("modules")).toEqual(expect.arrayContaining(["payroll", "payroll_run", "tax_proof", "employee", "aadhaar"])));
    expect(lists(calls).at(-1)!.getAll("modules")).not.toContain("auth");
    await user.keyboard("{Escape}{Escape}");
    within(bar).getByRole("button", { name: "Filter, 2 applied" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Result/ });
    await user.keyboard("{ArrowDown}{ArrowRight}");
    await screen.findByRole("menuitemcheckbox", { name: "Failed" });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(lists(calls).at(-1)!.get("result")).toBe("failure"));
    // Both results picked is no narrowing.
    await user.keyboard("{ArrowUp}{Enter}");
    await waitFor(() => expect(lists(calls).at(-1)!.get("result")).toBeNull());
    await user.keyboard("{Escape}{Escape}");
    await user.click(within(bar).getByRole("button", { name: "Filter, 4 applied" }));
    await user.click(await screen.findByRole("menuitem", { name: "Clear filters" }));
    await waitFor(() => expect(lists(calls).at(-1)!.getAll("modules")).toEqual([]));
    expect(lists(calls).at(-1)!.get("result")).toBeNull();
  });
});
