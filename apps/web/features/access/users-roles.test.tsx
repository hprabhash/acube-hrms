// Users and roles (04-01 to 04-03; AUTH-013, RBAC-001 to RBAC-006): roles with use and may
// assign kept apart, the people list, a person's access, and every change answered by the
// server: granted (201), pending a second approval (202), or refused with its reason (403).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeoplePanel, RolesPanel } from "./users-roles";

const permissions = [
  { code: "employees.records.view", description: "View employee records", sensitive: true, scopes: ["all", "branch"] },
  { code: "holidays.view", description: "View published holiday calendars", sensitive: false, scopes: ["all"] },
  { code: "projects.master.view", description: "View clients and projects", sensitive: false, scopes: ["all"] },
];
const roles = [
  { id: "r-emp", key: "employee", name: "Employee", description: null, isSystem: true, status: "active", requiresTwoStep: false, twoStepSetting: false, version: 1, holders: 12, mayAssign: [], permissions: [{ code: "holidays.view", scope: "all", branchIds: [] }] },
  {
    id: "r-hr",
    key: "hr",
    name: "HR",
    description: null,
    isSystem: true,
    status: "active",
    requiresTwoStep: true,
    twoStepSetting: true,
    version: 4,
    holders: 1,
    mayAssign: ["holidays.view"],
    permissions: [
      { code: "employees.records.view", scope: "all", branchIds: [] },
      { code: "holidays.view", scope: "all", branchIds: [] },
    ],
  },
  { id: "r-pm", key: "project_manager", name: "Project manager", description: null, isSystem: true, status: "active", requiresTwoStep: false, twoStepSetting: false, version: 2, holders: 0, mayAssign: [], permissions: [{ code: "projects.master.view", scope: "all", branchIds: [] }] },
];
const asha = { id: "u-asha", email: "asha@acube.example", displayName: "Asha A", status: "active", disabledAt: null, twoStepEnabled: true, employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" } };
const chitra = { id: "u-chitra", email: "chitra@acube.example", displayName: "Chitra C", status: "active", disabledAt: null, twoStepEnabled: false, employee: null };
const dev = { id: "u-dev", email: "dev@acube.example", displayName: "Dev D", status: "invited", disabledAt: null, twoStepEnabled: false, employee: null };
const branches = [
  { id: "b1", code: "CHN", name: "Chennai head office", city: null, state: null, status: "active", version: '"1"' },
  { id: "b2", code: "PUN", name: "Pune", city: null, state: null, status: "active", version: '"1"' },
];
const empGrant = { id: "g-emp", role: { id: "r-emp", key: "employee", name: "Employee" }, allBranches: true, branchIds: [] };

/** A small server: users, grants per user, and hooks for answers a test wants. */
function server(opts: { users?: unknown[]; grants?: Record<string, unknown[]>; on?: (c: Call) => Reply | undefined } = {}) {
  const users = opts.users ?? [asha, chitra, dev];
  const grants: Record<string, unknown[]> = opts.grants ?? { "u-chitra": [empGrant] };
  return routedApi((c) => {
    const special = opts.on?.(c);
    if (special) return special;
    if (c.url === "/permissions") return [200, { data: permissions }];
    if (c.url === "/roles") return [200, { data: roles }];
    if (c.url === "/branches") return [200, { data: branches }];
    if (c.method === "GET" && c.url === "/users") return [200, { data: users, page: { limit: 25, nextCursor: null } }];
    const m = c.url.match(/^\/users\/([^/]+)\/roles(?:\/([^/]+))?$/);
    if (m) {
      const id = m[1]!;
      if (c.method === "GET") return [200, { data: grants[id] ?? [] }];
      if (c.method === "POST") {
        const body = c.body as { roleId: string; allBranches: boolean; branchIds?: string[] };
        const role = roles.find((r) => r.id === body.roleId)!;
        const g = { id: `g-${role.key}`, role: { id: role.id, key: role.key, name: role.name }, allBranches: body.allBranches, branchIds: body.branchIds ?? [] };
        grants[id] = [...(grants[id] ?? []), g];
        return [201, g];
      }
      if (c.method === "DELETE") {
        grants[id] = (grants[id] ?? []).filter((g) => (g as { id: string }).id !== m[2]);
        return [204];
      }
    }
    return [500];
  });
}

async function openPerson(name: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: `Open ${name}` }));
  return { user, panel: await screen.findByRole("region", { name: `${name}'s access` }) };
}

describe("RolesPanel", () => {
  it("lists the roles and shows a role's codes with use, may assign and sensitivity apart", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container } = render(<RolesPanel api={api} />);
    const list = await screen.findByRole("list", { name: "Roles" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    // KL-78: how many accounts hold each role.
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector("[data-holders]")?.textContent)).toEqual([
      "Version 1 · 12 people",
      "Version 4 · 1 person",
      "Version 2 · nobody yet",
    ]);
    await user.click(within(list).getByRole("button", { name: /HR/ }));
    const table = screen.getByRole("table", { name: "Permissions in the HR role" });
    const row = within(table).getByRole("row", { name: /holidays\.view/ });
    expect(within(row).getByRole("img", { name: "Use: yes" })).toBeTruthy();
    expect(within(row).getByRole("img", { name: "May assign: yes" })).toBeTruthy();
    const records = within(table).getByRole("row", { name: /employees\.records\.view/ });
    expect(within(records).getByText("Sensitive")).toBeTruthy();
    expect(within(records).getByRole("img", { name: "May assign: no" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "HR" }).textContent).toMatch(/Version 4/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("finds a role by name in the role library (UX-B-034)", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<RolesPanel api={api} />);
    const list = await screen.findByRole("list", { name: "Roles" });
    await user.type(screen.getByRole("searchbox", { name: "Search roles" }), "hr");
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector("button")?.textContent)).toEqual([expect.stringContaining("HRVersion 4")]);
    await user.clear(screen.getByRole("searchbox", { name: "Search roles" }));
    await user.type(screen.getByRole("searchbox", { name: "Search roles" }), "zz");
    expect(screen.getByText("No role matches")).toBeTruthy();
  });

  it("offers no editing without access.roles.assign", async () => {
    const { api } = server();
    render(<RolesPanel api={api} />);
    await screen.findByRole("list", { name: "Roles" });
    expect(screen.queryByRole("button", { name: /Edit permissions/ })).toBeNull();
  });

  it("edits a role's permissions: every catalogue code, use and may assign apart, saved against the version (IMP-218)", async () => {
    const user = userEvent.setup();
    const { api, calls } = server({
      on: (c) =>
        c.method === "PUT" && c.url === "/roles/r-pm/permissions"
          ? [200, { ...roles[2], version: 3, permissions: [{ code: "holidays.view", scope: "all", branchIds: [] }, { code: "projects.master.view", scope: "all", branchIds: [] }] }]
          : undefined,
    });
    render(<RolesPanel api={api} canEdit />);
    await user.click(within(await screen.findByRole("list", { name: "Roles" })).getByRole("button", { name: /Project manager/ }));
    await user.click(screen.getByRole("button", { name: "Edit permissions for Project manager" }));
    const table = screen.getByRole("table", { name: "Permissions in the Project manager role" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    await user.click(within(table).getByRole("checkbox", { name: "Use holidays.view" }));
    await user.click(within(table).getByRole("checkbox", { name: "May assign projects.master.view" }));
    expect(screen.getByText("2 permission changes for Project manager. Holders get them at their next request.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit permissions for Project manager" }));
    await user.click(within(screen.getByRole("table", { name: "Permissions in the Project manager role" })).getByRole("checkbox", { name: "Use holidays.view" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("status", { name: "Permissions saved" })).textContent).toContain("Project manager saved. Holders get the new permissions at their next request.");
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({
      version: 2,
      permissions: [
        { code: "holidays.view", kind: "use" },
        { code: "projects.master.view", kind: "use" },
      ],
    });
  });

  it("says when a change waits for a second administrator, and shows refusals and a stale version", async () => {
    const user = userEvent.setup();
    let reply: Reply = [202, { requestId: "q9", status: "pending" }];
    const { api } = server({ on: (c) => (c.method === "PUT" ? reply : undefined) });
    render(<RolesPanel api={api} canEdit />);
    await user.click(within(await screen.findByRole("list", { name: "Roles" })).getByRole("button", { name: /Project manager/ }));
    const edit = async () => {
      await user.click(screen.getByRole("button", { name: "Edit permissions for Project manager" }));
      await user.click(within(screen.getByRole("table", { name: "Permissions in the Project manager role" })).getByRole("checkbox", { name: "Use employees.records.view" }));
      await user.click(screen.getByRole("button", { name: "Save changes" }));
    };
    await edit();
    expect((await screen.findByRole("status", { name: "Sent for approval" })).textContent).toContain(
      "This change needs a second approval. A request was created under Security requests; Project manager stays as it is until it is approved.",
    );
    reply = [403, { status: 403, code: "delegation_self" }];
    await edit();
    expect((await screen.findByRole("alert")).textContent).toBe("You can't change your own access. Ask another administrator.");
    reply = [412, { status: 412 }];
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Project manager changed since you opened it. Discard, then edit again.");
  });

  it("says so when the roles can't be seen", async () => {
    const { api } = server({ on: (c) => (c.url === "/roles" ? [403, { status: 403, code: "forbidden" }] : undefined) });
    render(<RolesPanel api={api} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });

  // Custom roles (D-02b, Z-12; KL-78).
  const custom = {
    id: "r-cus",
    key: "custom_abcdefghabcdefghabcdefghabcdefgh",
    name: "Delivery lead",
    description: "Leads client delivery",
    isSystem: false,
    status: "active",
    requiresTwoStep: true,
    twoStepSetting: true,
    version: 2,
    holders: 0,
    mayAssign: [],
    permissions: [{ code: "projects.master.view", scope: "all", branchIds: [] }],
  };
  const withCustom = (on?: (c: Call) => Reply | undefined) =>
    server({ on: (c) => on?.(c) ?? (c.url === "/roles" && c.method === "GET" ? [200, { data: [...roles, custom] }] : undefined) });

  it("creates a custom role from an existing one (D-02b)", async () => {
    const user = userEvent.setup();
    const { api, calls } = withCustom((c) => (c.method === "POST" && c.url === "/roles" ? [201, { role: custom, pendingRequestId: null }] : undefined));
    render(<RolesPanel api={api} canEdit />);
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const dialog = await screen.findByRole("dialog", { name: "New custom role" });
    await user.type(within(dialog).getByLabelText("Role name"), "Delivery lead");
    await user.selectOptions(within(dialog).getByLabelText("Start from"), "r-pm");
    await user.type(within(dialog).getByLabelText(/What is it for/), "Leads client delivery");
    await user.click(within(dialog).getByLabelText("Require two-step sign-in"));
    await user.click(within(dialog).getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Role created" }).textContent).toContain("Delivery lead created. Based on Project manager. Assign people from the list."));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Delivery lead", description: "Leads client delivery", baseRoleId: "r-pm", requiresTwoStep: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Delivery lead" })).toBeTruthy();
  });

  it("says when a new role's permissions wait for a second administrator", async () => {
    const user = userEvent.setup();
    const empty = { ...custom, name: "Branch HR", permissions: [] };
    const { api } = withCustom((c) => (c.method === "POST" && c.url === "/roles" ? [201, { role: empty, pendingRequestId: "q1" }] : undefined));
    render(<RolesPanel api={api} canEdit />);
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const dialog = await screen.findByRole("dialog", { name: "New custom role" });
    await user.type(within(dialog).getByLabelText("Role name"), "Branch HR");
    await user.selectOptions(within(dialog).getByLabelText("Start from"), "r-hr");
    await user.click(within(dialog).getByRole("button", { name: "Create role" }));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Role created" }).textContent).toContain(
        "Branch HR created. Its permissions from HR include sensitive ones, so they wait for a second administrator under Security requests.",
      ),
    );
  });

  it("checks the name, and shows the server's refusals in the dialog", async () => {
    const user = userEvent.setup();
    let answer: Reply = [409, { type: "/problems/conflict", title: "x", status: 409, code: "name_taken" }];
    const { api, calls } = withCustom((c) => (c.method === "POST" && c.url === "/roles" ? answer : undefined));
    render(<RolesPanel api={api} canEdit />);
    await user.click(await screen.findByRole("button", { name: "New custom role" }));
    const dialog = await screen.findByRole("dialog", { name: "New custom role" });
    await user.click(within(dialog).getByRole("button", { name: "Create role" }));
    expect(within(dialog).getByText("Enter a name for the role.")).toBeTruthy();
    expect(within(dialog).getByText("Choose the role to start from.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await user.type(within(dialog).getByLabelText("Role name"), "Employee");
    await user.selectOptions(within(dialog).getByLabelText("Start from"), "r-emp");
    await user.click(within(dialog).getByRole("button", { name: "Create role" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Another role already has this name.");
    answer = [403, { type: "/problems/forbidden", title: "x", status: 403, code: "forbidden" }];
    await user.click(within(dialog).getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("Only an organization administrator signed in with two-step can create roles."));
  });

  it("changes a custom role's details and retires it when no one holds it", async () => {
    const user = userEvent.setup();
    const { api, calls } = withCustom((c) => {
      if (c.method === "PUT" && c.url === "/roles/r-cus") return [200, { ...custom, name: "Delivery lead, Chennai" }];
      if (c.method === "POST" && c.url === "/roles/r-cus/retire") return [200, { ...custom, status: "retired" }];
      return undefined;
    });
    const { container } = render(<RolesPanel api={api} canEdit />);
    await user.click(await screen.findByRole("button", { name: /Delivery lead/ }));
    const region = screen.getByRole("region", { name: "Delivery lead" });
    expect(within(region).getByText("Custom")).toBeTruthy();
    expect(within(region).getByText("Two-step required")).toBeTruthy();
    expect(within(region).getByText("Leads client delivery")).toBeTruthy();
    await user.click(within(region).getByRole("button", { name: "Edit details for Delivery lead" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Delivery lead" });
    await user.clear(within(dialog).getByLabelText("Role name"));
    await user.type(within(dialog).getByLabelText("Role name"), "Delivery lead, Chennai");
    await user.click(within(dialog).getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(screen.getByRole("status", { name: "Role details saved" }).textContent).toContain("Delivery lead, Chennai saved."));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ name: "Delivery lead, Chennai", description: "Leads client delivery", requiresTwoStep: true });

    await user.click(within(screen.getByRole("region", { name: "Delivery lead" })).getByRole("button", { name: "Retire Delivery lead" }));
    const confirm = await screen.findByRole("dialog", { name: "Retire Delivery lead?" });
    await user.click(within(confirm).getByRole("button", { name: "Retire role" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/roles/r-cus/retire")).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers no retirement for a default role or a held one, and nothing to an onlooker", async () => {
    const user = userEvent.setup();
    const held = { ...custom, holders: 2 };
    const { api } = server({ on: (c) => (c.url === "/roles" ? [200, { data: [...roles, held] }] : undefined) });
    const { unmount } = render(<RolesPanel api={api} canEdit />);
    await user.click(await screen.findByRole("button", { name: /Delivery lead/ }));
    expect(screen.queryByRole("button", { name: "Retire Delivery lead" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Employee/ }));
    expect(screen.queryByRole("button", { name: "Retire Employee" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit details for Employee" })).toBeTruthy();
    unmount();
    render(<RolesPanel api={api} />);
    await screen.findByRole("list", { name: "Roles" });
    expect(screen.queryByRole("button", { name: "New custom role" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit details/ })).toBeNull();
  });

  it("lists retired roles last, marked, with nothing to change", async () => {
    const user = userEvent.setup();
    const retired = { ...custom, status: "retired" };
    const { api } = server({ on: (c) => (c.url === "/roles" ? [200, { data: [retired, ...roles] }] : undefined) });
    render(<RolesPanel api={api} canEdit />);
    const list = await screen.findByRole("list", { name: "Roles" });
    const items = within(list).getAllByRole("listitem");
    expect(items[items.length - 1]!.textContent).toMatch(/Delivery lead.*Retired/);
    await user.click(within(list).getByRole("button", { name: /Delivery lead/ }));
    expect(screen.queryByRole("button", { name: /Edit permissions for Delivery lead/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit details for Delivery lead/ })).toBeNull();
  });

  it("shows the people with the role, their scope, last sign-in, two-step and account, and finds one by name (UX-B-034, D-77)", async () => {
    const user = userEvent.setup();
    const holders = [
      { userRoleId: "g1", user: asha, allBranches: true, branchIds: [], lastSignInAt: "2026-12-20T03:34:00Z" },
      { userRoleId: "g2", user: chitra, allBranches: false, branchIds: ["b2"], lastSignInAt: null },
    ];
    const { api, calls } = server({ on: (c) => (c.url === "/roles/r-emp/holders" ? [200, { data: holders, others: 3 }] : c.url === "/roles/r-hr/holders" ? [200, { data: [], others: 0 }] : undefined) });
    const { container } = render(<RolesPanel api={api} canSeeHolders timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "People with the Employee role" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/Asha A.*ATS-000001.*All branches.*20 Dec 2026, 09:04.*On.*Active/);
    expect(rows[1]!.textContent).toMatch(/Chitra C.*chitra@acube\.example.*1 branch.*Never.*Off.*Active/);
    expect(within(rows[0]!).getByRole("link", { name: "View Asha A" }).getAttribute("href")).toBe("/admin/users?tab=people&user=u-asha");
    // Holders outside the caller's scope are counted, never named.
    expect(screen.getByText("3 more people hold this role outside the branches you can see.")).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search people with the Employee role" }), "chit");
    expect(within(table).getAllByRole("row").slice(1).map((r) => r.querySelector("th")?.textContent)).toEqual([expect.stringMatching(/Chitra C/)]);
    expect(await axeViolations(container)).toEqual([]);
    // Another role loads its own holders.
    await user.click(within(screen.getByRole("list", { name: "Roles" })).getByRole("button", { name: /HR/ }));
    expect(await screen.findByText("Nobody holds this role yet.")).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith("/holders")).map((c) => c.url)).toEqual(["/roles/r-emp/holders", "/roles/r-hr/holders"]);
  });

  it("asks for no holders without users.view, and says so when they can't be loaded", async () => {
    const { api, calls } = server();
    const { unmount } = render(<RolesPanel api={api} />);
    await screen.findByRole("list", { name: "Roles" });
    expect(screen.queryByRole("heading", { name: "People with this role" })).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/holders"))).toBe(false);
    unmount();
    const failing = server({ on: (c) => (c.url.endsWith("/holders") ? [503, { type: "/problems/unavailable", title: "Unavailable", status: 503 }] : undefined) });
    render(<RolesPanel api={failing.api} canSeeHolders timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { name: "People with this role" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
    // The permissions table is still there.
    expect(screen.getByRole("table", { name: "Permissions in the Employee role" })).toBeTruthy();
  });
});

describe("PeoplePanel", () => {
  it("a search that finds nobody says so inside the list (UX-B-049)", async () => {
    const { api } = server({ users: [] });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    expect(await screen.findByText("No one matches")).toBeTruthy();
    // UX-B-049: said where the rows would be, as a status, not as a second card with an icon.
    expect(screen.getByText("No one matches").closest('[role="status"]')).not.toBeNull();
    expect(document.querySelector(".lucide-inbox")).toBeNull();
  });

  it("lists people with status and two-step, and searches and filters through the API", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    const { container } = render(<PeoplePanel api={api} selfId="u-asha" />);
    const table = await screen.findByRole("table", { name: "People list" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getByRole("row", { name: /Asha A/ }).textContent).toMatch(/ATS-000001/);
    expect(within(table).getByRole("row", { name: /Dev D/ }).textContent).toMatch(/Invited/);
    expect(await axeViolations(container)).toEqual([]);

    await user.type(screen.getByLabelText("Search people"), "chi");
    await user.selectOptions(screen.getByLabelText("Status"), "active");
    await user.click(screen.getByRole("button", { name: "Search" }));
    const last = calls.filter((c) => c.url === "/users").at(-1)!;
    expect(new URLSearchParams(last.search).get("q")).toBe("chi");
    expect(new URLSearchParams(last.search).get("status")).toBe("active");
  });

  it("loads the next page from the cursor", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => {
      if (c.url !== "/users") return [500];
      const cursor = new URLSearchParams(c.search).get("cursor");
      return cursor ? [200, { data: [dev], page: { limit: 2, nextCursor: null } }] : [200, { data: [asha, chitra], page: { limit: 2, nextCursor: "next-1" } }];
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("row", { name: /Dev D/ })).toBeTruthy();
    expect(new URLSearchParams(calls.at(-1)!.search).get("cursor")).toBe("next-1");
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("shows a person's grants and what they add up to", async () => {
    const { api } = server({ grants: { "u-chitra": [empGrant, { id: "g-hr", role: { id: "r-hr", key: "hr", name: "HR" }, allBranches: false, branchIds: ["b1"] }] } });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { panel } = await openPerson("Chitra C");
    const effective = await within(panel).findByRole("table", { name: "Effective permissions" });
    const holidays = within(effective).getByRole("row", { name: /holidays\.view/ });
    expect(holidays.textContent).toMatch(/All branches/);
    expect(holidays.textContent).toMatch(/Employee, HR/);
    expect(within(effective).getByRole("row", { name: /employees\.records\.view/ }).textContent).toMatch(/Chennai head office/);
    const grantsTable = within(panel).getByRole("table", { name: "Grants" });
    // Any grant may be revoked; the database decides (no rule keeps the Employee role).
    const emp = within(grantsTable).getByRole("row", { name: /Employee/ });
    expect((within(emp).getByRole("button", { name: /Revoke/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("never offers actions on your own access", async () => {
    const { api } = server({ grants: { "u-asha": [empGrant] } });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { panel } = await openPerson("Asha A");
    expect(await within(panel).findByText("You can't change your own access")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Grant role" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Disable sign-in" })).toBeNull();
  });

  it("opens a linked person's access, even one not on the first page (KL-76)", async () => {
    const lata = { ...chitra, id: "u-lata", email: "lata@tenant-a.example", displayName: "Lata L" };
    const { api } = server({ users: [asha], on: (c) => (c.method === "GET" && c.url === "/users/u-lata" ? [200, lata] : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" initialUserId="u-lata" />);
    expect(await screen.findByRole("region", { name: "Lata L's access" })).toBeTruthy();
  });

  it("keeps the open person in the address, so it can be bookmarked (KL-76)", async () => {
    window.history.replaceState(null, "", "/admin/users?tab=people");
    const { api } = server();
    render(<PeoplePanel api={api} selfId="u-asha" />);
    await openPerson("Chitra C");
    await waitFor(() => expect(window.location.search).toBe("?tab=people&user=u-chitra"));
  });

  it("says when a linked person is out of reach (KL-76)", async () => {
    const { api } = server({ on: (c) => (c.method === "GET" && c.url === "/users/u-gone" ? [404, { status: 404, title: "Not found" }] : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" initialUserId="u-gone" />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/can't open that person/);
    expect(screen.queryByRole("region", { name: /'s access$/ })).toBeNull();
  });

  it("grants a role for all branches at once", async () => {
    const { api, calls } = server();
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    expect(within(dialog).getByText(/Granted immediately/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    expect(await within(within(panel).getByRole("table", { name: "Grants" })).findByRole("row", { name: /Project manager/ })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ roleId: "r-pm", allBranches: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await screen.findByRole("status", { name: "Role granted" })).textContent).toMatch(/Project manager granted/);
  });

  it("offers only the branches in the administrator's own assignment scope (KL-77)", async () => {
    const { api, calls } = server();
    render(<PeoplePanel api={api} selfId="u-asha" assignScope={{ all: false, branchIds: ["b2"] }} />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    const allRadio = within(dialog).getByRole("radio", { name: /All branches/ }) as HTMLInputElement;
    expect(allRadio.disabled).toBe(true);
    expect((within(dialog).getByRole("radio", { name: /Selected branches/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(dialog).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label") ?? c.closest("label")?.textContent)).toEqual(["Pune"]);
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    await user.click(within(dialog).getByRole("checkbox", { name: "Pune" }));
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    await screen.findByRole("status", { name: "Role granted" });
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ roleId: "r-pm", allBranches: false, branchIds: ["b2"] });
  });

  it("grants for chosen branches only, and asks for at least one", async () => {
    const { api, calls } = server();
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    await user.click(within(dialog).getByRole("radio", { name: /Selected branches/ }));
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    expect(within(dialog).getByText("Choose at least one branch.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.click(within(dialog).getByRole("checkbox", { name: "Pune" }));
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    await screen.findByRole("status", { name: "Role granted" });
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ roleId: "r-pm", allBranches: false, branchIds: ["b2"] });
  });

  it("says a branch-limited project permission covers only the projects the person manages (KL-88)", async () => {
    const { api } = server();
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    const hint = "For project permissions, a grant for selected branches covers only the projects Chitra C manages.";
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    expect(within(dialog).queryByText(hint)).toBeNull();
    await user.click(within(dialog).getByRole("radio", { name: /Selected branches/ }));
    expect(within(dialog).getByText(hint)).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-hr");
    expect(within(dialog).queryByText(hint)).toBeNull();
  });

  it("says a sensitive role needs a second approval, and shows the request it became", async () => {
    const { api } = server({ on: (c) => (c.method === "POST" ? [202, { requestId: "req-1", status: "pending" }] : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-hr");
    expect(within(dialog).getByText("Needs a second approval")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Request approval" }));
    expect((await screen.findByRole("status", { name: "Sent for approval" })).textContent).toMatch(/Request sent for approval/);
    expect(within(within(panel).getByRole("table", { name: "Grants" })).queryByRole("row", { name: /HR/ })).toBeNull();
  });

  it("shows a refused grant's reason and saves nothing", async () => {
    const { api } = server({ on: (c) => (c.method === "POST" ? [403, { status: 403, code: "delegation_missing_may_assign" }] : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/never granted in part/);
  });

  it("revokes a grant after confirming", async () => {
    const pm = { id: "g-pm", role: { id: "r-pm", key: "project_manager", name: "Project manager" }, allBranches: true, branchIds: [] };
    const { api, calls } = server({ grants: { "u-chitra": [empGrant, pm] } });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Revoke Project manager" }));
    await user.click(within(screen.getByRole("dialog", { name: "Revoke Project manager?" })).getByRole("button", { name: "Revoke" }));
    expect((await screen.findByRole("status", { name: "Role revoked" })).textContent).toMatch(/Project manager revoked/);
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe("/users/u-chitra/roles/g-pm");
    expect(within(within(panel).getByRole("table", { name: "Grants" })).queryByRole("row", { name: /Project manager/ })).toBeNull();
  });

  it("disables sign-in with a reason from the list and an optional note, and shows a refusal's reason (D-06)", async () => {
    let refuse = true;
    const { api, calls } = server({
      on: (c) =>
        c.url.endsWith("/disable")
          ? refuse
            ? [403, { status: 403, code: "delegation_last_admin" }]
            : [200, { ...chitra, status: "disabled", disabledAt: "2026-12-11T10:00:00Z" }]
          : undefined,
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Disable sign-in" }));
    const dialog = screen.getByRole("dialog", { name: "Disable Chitra C's sign-in?" });
    await user.click(within(dialog).getByRole("button", { name: "Disable sign-in" }));
    expect(within(dialog).getByText("Choose a reason.")).toBeTruthy();
    const reason = within(dialog).getByRole("combobox", { name: "Reason" });
    expect(within(reason).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason",
      "Left the company",
      "Long leave or sabbatical",
      "Suspected compromise",
      "Policy or security breach",
      "Duplicate or wrong account",
      "Other",
    ]);
    await user.selectOptions(reason, "Left the company");
    await user.type(within(dialog).getByLabelText("Note (optional)"), "Moved abroad.");
    expect(within(dialog).getByText("13 / 500")).toBeTruthy();
    expect(within(dialog).getByText(/not in the audit log/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Disable sign-in" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/administrator must remain/);
    refuse = false;
    await user.click(within(dialog).getByRole("button", { name: "Disable sign-in" }));
    expect((await screen.findByRole("status", { name: "Sign-in disabled" })).textContent).toMatch(/sign-in is disabled/);
    expect(within(panel).getByText("Disabled")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Enable sign-in" })).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith("/disable")).at(-1)?.body).toEqual({ reason: "left_company", note: "Moved abroad." });
  });

  it("re-enabling may need a second approval; signing out everywhere is confirmed", async () => {
    const off = { ...chitra, status: "disabled", disabledAt: "2026-12-11T10:00:00Z" };
    const { api, calls } = server({
      users: [asha, off],
      on: (c) => (c.url.endsWith("/enable") ? [202, { requestId: "req-2", status: "pending" }] : c.url.endsWith("/sessions") ? [204] : undefined),
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Enable sign-in" }));
    const dialog = screen.getByRole("dialog", { name: "Enable Chitra C's sign-in?" });
    await user.click(within(dialog).getByRole("button", { name: "Enable sign-in" }));
    expect(within(dialog).getByText("Choose a reason.")).toBeTruthy();
    const reason = within(dialog).getByRole("combobox", { name: "Reason" });
    expect(within(reason).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason",
      "Returned",
      "Issue resolved",
      "Disabled by mistake",
      "Other",
    ]);
    await user.selectOptions(reason, "Returned");
    await user.click(within(dialog).getByRole("button", { name: "Enable sign-in" }));
    expect((await screen.findByRole("status", { name: "Sent for approval" })).textContent).toMatch(/second approval/);
    expect(calls.filter((c) => c.url.endsWith("/enable")).at(-1)?.body).toEqual({ reason: "returned" });
    await user.click(within(panel).getByRole("button", { name: "Sign out everywhere" }));
    await user.click(within(screen.getByRole("dialog", { name: "Sign Chitra C out everywhere?" })).getByRole("button", { name: "Sign out everywhere" }));
    expect((await screen.findByRole("status", { name: "Signed out everywhere" })).textContent).toMatch(/signed out of every session/);
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/users/u-chitra/sessions")).toBe(true);
  });

  // Z-06 (D-06): the sign-in history, with notes, for holders of users.manage only.
  it("shows the sign-in history with reasons and notes to a holder of users.manage", async () => {
    const history = {
      data: [
        { id: "s2", status: "active", reason: "returned", note: null, changedBy: { id: "u-asha", displayName: "Asha A" }, changedAt: "2026-12-12T09:00:00Z", requestId: null },
        { id: "s1", status: "disabled", reason: "long_leave", note: "On sabbatical until March.", changedBy: { id: "u-asha", displayName: "Asha A" }, changedAt: "2026-12-11T10:00:00Z", requestId: null },
      ],
    };
    const { api, calls } = server({ on: (c) => (c.url === "/users/u-chitra/status-changes" ? [200, history] : undefined) });
    const { unmount } = render(<PeoplePanel api={api} selfId="u-asha" />);
    let opened = await openPerson("Chitra C");
    await within(opened.panel).findByRole("button", { name: "Disable sign-in" });
    expect(within(opened.panel).queryByRole("list", { name: "Sign-in history" })).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/status-changes"))).toBe(false);
    unmount();
    render(<PeoplePanel api={api} selfId="u-asha" canManage timeZone="Asia/Kolkata" />);
    opened = await openPerson("Chitra C");
    const list = await within(opened.panel).findByRole("list", { name: "Sign-in history" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/Enabled · Returned/);
    expect(items[0]!.textContent).toMatch(/Asha A/);
    expect(items[1]!.textContent).toMatch(/Disabled · Long leave or sabbatical/);
    expect(items[1]!.textContent).toMatch(/On sabbatical until March\./);
  });

  // Z-05 (D-03, KL-19): forgetting trusted browsers and the three account recoveries.
  it("forgets a person's trusted browsers after confirming, and shows a refusal", async () => {
    let refuse = true;
    const { api, calls } = server({
      on: (c) => (c.url.endsWith("/trusted-devices") ? (refuse ? [403, { status: 403, code: "restricted_actor" }] : [204]) : undefined),
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Forget trusted browsers" }));
    let dialog = screen.getByRole("dialog", { name: "Forget Chitra C's trusted browsers?" });
    await user.click(within(dialog).getByRole("button", { name: "Forget trusted browsers" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/recovery is open/);
    refuse = false;
    await user.click(within(dialog).getByRole("button", { name: "Forget trusted browsers" }));
    expect((await screen.findByRole("status", { name: "Trusted browsers forgotten" })).textContent).toMatch(/two-step verification again/);
    expect(calls.filter((c) => c.method === "DELETE" && c.url === "/users/u-chitra/trusted-devices")).toHaveLength(2);
    dialog = screen.queryByRole("dialog", { name: "Forget Chitra C's trusted browsers?" }) as HTMLElement;
    expect(dialog).toBeNull();
  });

  it("offers account recovery only with Recover user accounts, never on yourself or an invited person", async () => {
    const { api } = server();
    const { unmount } = render(<PeoplePanel api={api} selfId="u-asha" />);
    let opened = await openPerson("Chitra C");
    await within(opened.panel).findByRole("button", { name: "Disable sign-in" });
    expect(within(opened.panel).queryByRole("button", { name: "Recover account" })).toBeNull();
    unmount();
    render(<PeoplePanel api={api} selfId="u-asha" canRecover />);
    opened = await openPerson("Asha A");
    expect(within(opened.panel).queryByRole("button", { name: "Recover account" })).toBeNull();
    await opened.user.click(screen.getByRole("button", { name: "Open Dev D" }));
    const devPanel = await screen.findByRole("region", { name: "Dev D's access" });
    expect(within(devPanel).queryByRole("button", { name: "Recover account" })).toBeNull();
  });

  it("changes a sign-in email: the address is checked, a refusal is shown, and the new address is shown", async () => {
    let answer: Reply = [422, { status: 422, code: "validation_failed", errors: [{ pointer: "/email", code: "invalid" }] }];
    const { api, calls } = server({ on: (c) => (c.url.endsWith("/recovery") ? answer : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" canRecover />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Recover account" }));
    const dialog = screen.getByRole("dialog", { name: "Recover Chitra C's account" });
    expect(within(dialog).getByText(/signed out everywhere/)).toBeTruthy();
    await user.click(within(dialog).getByRole("radio", { name: "Change sign-in email" }));
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect(within(dialog).getByText("Enter the new email address.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("New sign-in email"), "chitra.new@acube.example");
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/can't be used/);
    answer = [200, { ...chitra, email: "chitra.new@acube.example" }];
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect((await screen.findByRole("status", { name: "Account recovered" })).textContent).toMatch(/sign-in email was changed.*old and the new address/);
    expect(within(panel).getByText(/chitra\.new@acube\.example/)).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith("/recovery")).at(-1)?.body).toEqual({ action: "change_email", email: "chitra.new@acube.example" });
  });

  it("resets an authenticator or unlinks Google; a protected person's recovery waits for a second administrator", async () => {
    let answer: Reply = [202, { requestId: "req-9", status: "pending" }];
    const { api, calls } = server({ on: (c) => (c.url.endsWith("/recovery") ? answer : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" canRecover />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Recover account" }));
    let dialog = screen.getByRole("dialog", { name: "Recover Chitra C's account" });
    await user.click(within(dialog).getByRole("radio", { name: "Reset authenticator app" }));
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect((await screen.findByRole("status", { name: "Sent for approval" })).textContent).toMatch(/needs a second approval/);
    answer = [409, { status: 409, code: "no_change" }];
    await user.click(within(panel).getByRole("button", { name: "Recover account" }));
    dialog = screen.getByRole("dialog", { name: "Recover Chitra C's account" });
    await user.click(within(dialog).getByRole("radio", { name: "Unlink Google account" }));
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/nothing to recover/i);
    answer = [200, chitra];
    await user.click(within(dialog).getByRole("button", { name: "Recover account" }));
    expect((await screen.findByRole("status", { name: "Account recovered" })).textContent).toMatch(/Google account was unlinked/);
    expect(calls.filter((c) => c.url.endsWith("/recovery")).map((c) => c.body)).toEqual([
      { action: "reset_authenticator" },
      { action: "unlink_google" },
      { action: "unlink_google" },
    ]);
  });

  it("the recovery dialog has no accessibility violations", async () => {
    const { api } = server();
    render(<PeoplePanel api={api} selfId="u-asha" canRecover />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Recover account" }));
    const dialog = screen.getByRole("dialog", { name: "Recover Chitra C's account" });
    await user.click(within(dialog).getByRole("radio", { name: "Change sign-in email" }));
    expect(await axeViolations(document.body)).toEqual([]);
  });

  // Review CL-S3-1 findings.
  it("tells a stale request apart from a repeat (409 codes)", async () => {
    const { api } = server({ on: (c) => (c.method === "POST" ? [409, { status: 409, code: "invalidated" }] : undefined) });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Grant role" }));
    const dialog = screen.getByRole("dialog", { name: "Grant a role" });
    await user.selectOptions(within(dialog).getByLabelText("Role"), "r-pm");
    await user.click(within(dialog).getByRole("button", { name: "Grant role" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toMatch(/no longer applies/);
    expect(alert.textContent).not.toMatch(/already holds/);
  });

  it("says a disabled person's grants are not in effect", async () => {
    const off = { ...chitra, status: "disabled", disabledAt: "2026-12-11T10:00:00Z" };
    const { api } = server({ users: [asha, off] });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { panel } = await openPerson("Chitra C");
    const grantsTable = await within(panel).findByRole("table", { name: "Grants" });
    expect(within(grantsTable).getByRole("row", { name: /Employee/ }).textContent).toMatch(/Not in effect/);
    expect(within(panel).getByText(/none of these apply/)).toBeTruthy();
  });

  it("a new search shows the server's rows, not a row changed here before", async () => {
    let disabled = false;
    const { api } = server({
      on: (c) => {
        if (c.url.endsWith("/disable")) {
          disabled = true;
          return [200, { ...chitra, status: "disabled", disabledAt: "2026-12-11T10:00:00Z" }];
        }
        // Someone else enabled her again before the next search.
        if (c.method === "GET" && c.url === "/users" && disabled) return [200, { data: [asha, chitra], page: { limit: 25, nextCursor: null } }];
        return undefined;
      },
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    const { user, panel } = await openPerson("Chitra C");
    await user.click(await within(panel).findByRole("button", { name: "Disable sign-in" }));
    const dialog = screen.getByRole("dialog", { name: "Disable Chitra C's sign-in?" });
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Reason" }), "Other");
    await user.click(within(dialog).getByRole("button", { name: "Disable sign-in" }));
    await screen.findByRole("status", { name: "Sign-in disabled" });
    expect(within(screen.getByRole("table", { name: "People list" }).querySelector("tbody")!).getByRole("row", { name: /Chitra C/ }).textContent).toMatch(/Disabled/);
    await user.click(screen.getByRole("button", { name: "Search" }));
    await vi.waitFor(() =>
      expect(within(screen.getByRole("table", { name: "People list" }).querySelector("tbody")!).getByRole("row", { name: /Chitra C/ }).textContent).toMatch(/Active/),
    );
  });

  it("drops a 'show more' answer that arrives after a new search", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    const { api } = routedApi(async (c) => {
      if (c.url !== "/users") return [500];
      const q = new URLSearchParams(c.search);
      if (q.get("cursor")) {
        await new Promise<void>((r) => (release = r));
        return [200, { data: [dev], page: { limit: 2, nextCursor: null } }];
      }
      return q.get("q") ? [200, { data: [chitra], page: { limit: 2, nextCursor: null } }] : [200, { data: [asha, chitra], page: { limit: 2, nextCursor: "next-1" } }];
    });
    render(<PeoplePanel api={api} selfId="u-asha" />);
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    await user.type(screen.getByLabelText("Search people"), "chi");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByRole("button", { name: "Open Chitra C" });
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Open Asha A" })).toBeNull());
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "Open Dev D" })).toBeNull();
  });
});
