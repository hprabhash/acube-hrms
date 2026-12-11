// Clients & projects (12-01 to 12-03; PRJ-001 to PRJ-004, BR-PRJ-001): the projects table and
// its filter, the New project dialog (not billable unless chosen), assignments (billing must
// be chosen), rates only for billing holders, and My projects.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProjects, when } from "./my-projects";
import { ProjectDetail } from "./project-detail";
import { ClientsPanel, ProjectsPanel } from "./projects";

const client = { id: "c1", code: "NORTHWIND", name: "Northwind Retail", status: "active", version: '"1"' };
const project = {
  id: "p1",
  code: "NW-PORTAL",
  name: "Customer portal rebuild",
  description: "Rebuild of the self-service portal.",
  client: { id: "c1", code: "NORTHWIND", name: "Northwind Retail" },
  manager: { id: "e1", employeeCode: "ATS-000101", displayName: "Karthik Raman" },
  billable: true,
  estimatedHours: "2400.00",
  startDate: "2026-04-01",
  endDate: null,
  status: "active",
  version: '"2"',
};
const assignment = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  project: { id: "p1", code: "NW-PORTAL", name: "Customer portal rebuild" },
  employee: { id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
  startDate: "2026-04-01",
  endDate: null,
  allocationPercent: "60.00",
  billable: true,
  roleOnProject: "Tech lead",
  version: '"3"',
  ...over,
});
const page = (data: unknown[]) => ({ data, page: { limit: 50, nextCursor: null } });
const people = page([{ id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" }]);

describe("ProjectsPanel", () => {
  it("lists projects and filters by status", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/projects" ? [200, page(c.search.includes("on_hold") ? [] : [project])] : [500]));
    const { container } = render(<ProjectsPanel api={api} canManage={false} />);
    const table = await screen.findByRole("table", { name: "Projects" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/Customer portal rebuild.*Northwind Retail.*Karthik Raman.*1 Apr 2026 – present.*Billable.*Active/);
    expect(screen.queryByRole("button", { name: "New project" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.setup().click(screen.getByRole("button", { name: "On hold" }));
    expect(await screen.findByText("No projects with this status")).toBeTruthy();
    expect(calls.at(-1)!.search).toMatch(/status=on_hold/);
  });

  it("creates a project, not billable unless chosen", async () => {
    let sent: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.url === "/projects" && c.method === "GET") return [200, page([])];
      if (c.url === "/clients") return [200, page([client])];
      if (c.url === "/employees") return [200, people];
      if (c.url === "/projects" && c.method === "POST") {
        sent = c;
        return [409, { code: "duplicate_code" }];
      }
      return [500];
    });
    const user = userEvent.setup();
    render(<ProjectsPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "New project" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(within(dialog).getByText("Choose a client.")).toBeTruthy();
    await within(dialog).findByRole("option", { name: "Northwind Retail · NORTHWIND" });
    await user.selectOptions(within(dialog).getByLabelText("Client"), "c1");
    await user.type(within(dialog).getByLabelText("Code"), "nw-app");
    await user.type(within(dialog).getByLabelText("Name"), "App");
    await user.type(within(dialog).getByLabelText("Start date"), "2026-05-01");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(await within(dialog).findByText("Another project already uses this code.")).toBeTruthy();
    expect(sent!.body).toEqual({ clientId: "c1", code: "NW-APP", name: "App", startDate: "2026-05-01", billable: false });
  });
});

describe("ClientsPanel", () => {
  it("lists clients and edits one with its version", async () => {
    let patch: Call | undefined;
    const { api } = routedApi((c) => {
      if (c.method === "PATCH") {
        patch = c;
        return [200, { ...client, name: "Northwind" }];
      }
      return [200, page([client])];
    });
    const user = userEvent.setup();
    render(<ClientsPanel api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Clients" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/Northwind Retail.*NORTHWIND.*Active/);
    await user.click(within(table).getByRole("button", { name: /Edit/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText("Code")).toBeNull();
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.type(within(dialog).getByLabelText("Name"), "Northwind");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await screen.findByRole("table", { name: "Clients" });
    expect(patch!.headers.get("if-match")).toBe('"1"');
    expect(patch!.body).toEqual({ name: "Northwind", status: "active" });
  });
});

function detailApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/projects/p1") return [200, project, { etag: '"2"' }];
    if (c.url === "/projects/p1/assignments" && c.method === "GET") return [200, page([assignment("a1")])];
    if (c.url === "/projects/p1/billing/rates") return [200, { onDate: "2026-12-11", data: [{ assignmentId: "a1", employee: assignment("a1").employee, hourlyRate: null }] }];
    if (c.url === "/employees") return [200, people];
    return [500];
  });
}

describe("ProjectDetail", () => {
  it("shows the project and its assignments, and no rates without billing access", async () => {
    const { api, calls } = detailApi();
    const { container } = render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage={false} canAssign={false} canViewRates={false} canSetRates={false} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Customer portal rebuild" })).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Assignments" });
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/Divya Natarajan.*Tech lead.*60%.*1 Apr 2026 – present.*Billable/);
    expect(screen.queryByRole("heading", { name: "Billing rates" })).toBeNull();
    expect(calls.some((c) => c.url.includes("billing"))).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("requires a billing choice when assigning someone", async () => {
    let sent: Call | undefined;
    const { api } = detailApi((c) => {
      if (c.url === "/projects/p1/assignments" && c.method === "POST") {
        sent = c;
        return [201, assignment("a2")];
      }
    });
    const user = userEvent.setup();
    render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage canAssign canViewRates={false} canSetRates={false} />);
    await user.click(await screen.findByRole("button", { name: "Assign someone" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Divya Natarajan · ATS-000102" });
    await user.selectOptions(within(dialog).getByLabelText("Person"), "e2");
    await user.type(within(dialog).getByLabelText("Start date"), "2026-12-01");
    await user.type(within(dialog).getByLabelText("Allocation (%)"), "50");
    await user.click(within(dialog).getByRole("button", { name: "Assign" }));
    expect(within(dialog).getByText("Say whether the work is billable.")).toBeTruthy();
    expect(sent).toBeUndefined();
    await user.selectOptions(within(dialog).getByLabelText("Billing"), "false");
    await user.click(within(dialog).getByRole("button", { name: "Assign" }));
    await screen.findByRole("table", { name: "Assignments" });
    expect(sent!.body).toEqual({ employeeId: "e2", startDate: "2026-12-01", allocationPercent: "50", billable: false });
  });

  it("shows rates to billing holders and flags work without a rate", async () => {
    let sent: Call | undefined;
    const { api } = detailApi((c) => {
      if (c.method === "POST" && c.url.endsWith("/billing/rates")) {
        sent = c;
        return [409, { code: "overlapping_rate" }];
      }
    });
    const user = userEvent.setup();
    render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage canAssign canViewRates canSetRates />);
    const table = await screen.findByRole("table", { name: "Billing rates" });
    expect(within(table).getByText("No rate: earns nothing")).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: /Set rate/ }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Currency") as HTMLInputElement).value).toBe("INR");
    await user.type(within(dialog).getByLabelText("Hourly rate"), "1500");
    await user.click(within(dialog).getByRole("button", { name: "Set rate" }));
    expect(await within(dialog).findByText(/A rate already starts on or after this date/)).toBeTruthy();
    expect(sent!.body).toEqual({ effectiveFrom: "2026-12-11", hourlyRate: { amount: "1500", currency: "INR" } });
  });

  it("reloads the rates after an assignment changes", async () => {
    const { api, calls } = detailApi((c) => {
      if (c.url === "/projects/p1/assignments" && c.method === "POST") return [201, assignment("a2")];
    });
    const user = userEvent.setup();
    render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage canAssign canViewRates canSetRates={false} />);
    await screen.findByRole("table", { name: "Billing rates" });
    await user.click(screen.getByRole("button", { name: "Assign someone" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Divya Natarajan · ATS-000102" });
    await user.selectOptions(within(dialog).getByLabelText("Person"), "e2");
    await user.type(within(dialog).getByLabelText("Start date"), "2026-12-01");
    await user.type(within(dialog).getByLabelText("Allocation (%)"), "50");
    await user.selectOptions(within(dialog).getByLabelText("Billing"), "true");
    await user.click(within(dialog).getByRole("button", { name: "Assign" }));
    await vi.waitFor(() => expect(calls.filter((c) => c.url === "/projects/p1/billing/rates")).toHaveLength(2));
  });

  it("says when the project is out of reach", async () => {
    const { api } = routedApi(() => [404]);
    render(<ProjectDetail api={api} projectId="p9" today="2026-12-11" canManage={false} canAssign={false} canViewRates={false} canSetRates={false} />);
    expect(await screen.findByText("Project not found")).toBeTruthy();
  });
});

describe("MyProjects", () => {
  it("splits current, upcoming and past, and sums today's allocation", async () => {
    const { api } = routedApi(() => [
      200,
      page([
        assignment("a1"),
        assignment("a2", { project: { id: "p2", code: "BP-TRACK", name: "Fleet tracking app" }, allocationPercent: "50.00", roleOnProject: null }),
        assignment("a3", { project: { id: "p3", code: "OLD", name: "Old work" }, startDate: "2025-01-01", endDate: "2025-12-31" }),
      ]),
    ]);
    const { container } = render(<MyProjects api={api} today="2026-12-11" />);
    const summary = await screen.findByRole("list", { name: "Summary" });
    expect(summary.textContent).toMatch(/Working on now2/);
    expect(summary.textContent).toMatch(/Allocated now110%.*More than 100%/);
    expect(summary.textContent).toMatch(/Projects so far3/);
    const all = screen.getByRole("table", { name: "All my projects" });
    expect(within(all).getAllByRole("row")[3]!.textContent).toMatch(/Old work.*1 Jan 2025 – 31 Dec 2025.*Past/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("classifies by date", () => {
    expect(when(assignment("x", { startDate: "2027-01-01" }) as never, "2026-12-11")).toBe("upcoming");
    expect(when(assignment("x", { endDate: "2026-12-11" }) as never, "2026-12-11")).toBe("current");
    expect(when(assignment("x", { endDate: "2026-12-10" }) as never, "2026-12-11")).toBe("past");
  });

  it("shows an empty state", async () => {
    const { api } = routedApi(() => [200, page([])]);
    render(<MyProjects api={api} today="2026-12-11" />);
    expect(await screen.findByText("No projects yet")).toBeTruthy();
  });
});
