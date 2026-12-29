// A project's page and My projects (12-02, 12-03; PRJ-003, PRJ-004, BR-PRJ-001): assignments
// (billing must be chosen), rates only for billing holders, and My projects. The projects and
// clients lists moved to the directory (IMP-134, directory.test.tsx).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProjects, when } from "./my-projects";
import { ProjectDetail } from "./project-detail";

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

function detailApi(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/projects/p1") return [200, project, { etag: '"2"' }];
    if (c.url === "/projects/p1/assignments" && c.method === "GET") return [200, page([assignment("a1")])];
    if (c.url === "/projects/p1/billing/rates") return [200, { onDate: "2026-12-11", data: [{ assignmentId: "a1", employee: assignment("a1").employee, hourlyRate: null }] }];
    // Z-36: billing holders also see the project's income.
    if (c.url === "/projects/p1/billing/income") return [200, { from: "2026-04-01", to: "2027-03-31", rows: [], expenses: [] }];
    if (c.url === "/employees") return [200, people];
    return [500];
  });
}

describe("ProjectDetail", () => {
  it("shows the project and its assignments, and no rates without billing access", async () => {
    const { api, calls } = detailApi();
    const { container } = render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage={false} canAssign={false} canViewRates={false} canSetRates={false} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Customer portal rebuild" })).toBeTruthy();
    // IMP-429: the whole code, once; the tile shows the project's initials, not a cut code.
    expect(screen.queryByText("NW-PO")).toBeNull();
    expect(screen.getByText("NW-PORTAL")).toBeTruthy();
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

  // Z-36 (D-26 (1) to (3)): the API's assignment refusals in words.
  it("says why an assignment is refused", async () => {
    let n = 0;
    const { api } = detailApi((c) => {
      if (c.url === "/projects/p1/assignments" && c.method === "POST")
        return ++n === 1 ? [409, { code: "employee_left" }] : [422, { code: "validation_failed", errors: [{ pointer: "/endDate", code: "after_last_day", message: "x" }] }];
    });
    const user = userEvent.setup();
    render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage canAssign canViewRates={false} canSetRates={false} />);
    await user.click(await screen.findByRole("button", { name: "Assign someone" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Divya Natarajan · ATS-000102" });
    await user.selectOptions(within(dialog).getByLabelText("Person"), "e2");
    await user.type(within(dialog).getByLabelText("Start date"), "2026-12-01");
    await user.type(within(dialog).getByLabelText("Allocation (%)"), "50");
    await user.selectOptions(within(dialog).getByLabelText("Billing"), "false");
    await user.click(within(dialog).getByRole("button", { name: "Assign" }));
    expect(await within(dialog).findByText("This person has left the company.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Assign" }));
    expect(await within(dialog).findByText("Use a date on or before this person's last working day.")).toBeTruthy();
  });

  it("shows the project's income to billing holders", async () => {
    const { api } = detailApi();
    render(<ProjectDetail api={api} projectId="p1" today="2026-12-11" canManage canAssign canViewRates canSetRates={false} />);
    expect(await screen.findByText("No income in 2026–27")).toBeTruthy();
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

const KAVERI = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const ORBIS = { id: "c2", code: "ORB", name: "Orbis Freight" };

describe("MyProjects", () => {
  it("splits current, upcoming and past, and sums today's allocation", async () => {
    // Z-91c: My projects also asks for /me/project-hours (its own test); here only the assignments answer.
    const { api } = routedApi((c) => c.url === "/me/project-hours" ? [404] : [
      200,
      page([
        assignment("a1", { project: { id: "p1", code: "NW-PORTAL", name: "Customer portal rebuild", client: KAVERI } }),
        assignment("a2", { project: { id: "p2", code: "BP-TRACK", name: "Fleet tracking app", client: ORBIS }, allocationPercent: "50.00", roleOnProject: null }),
        assignment("a3", { project: { id: "p3", code: "OLD", name: "Old work", client: KAVERI }, startDate: "2025-01-01", endDate: "2025-12-31" }),
      ]),
    ]);
    const { container } = render(<MyProjects api={api} today="2026-12-11" />);
    const summary = await screen.findByRole("list", { name: "Summary" });
    // The export's figures in the header card (UX-C-039): active projects with today's allocation, and clients served.
    expect(summary.textContent).toMatch(/Active projects2110% allocated: more than 100%/);
    expect(summary.textContent).toMatch(/Clients served2Across 3 projects so far/);
    expect(screen.getByRole("link", { name: "Log time" }).getAttribute("href")).toBe("/timesheets");
    const all = screen.getByRole("table", { name: "All my projects" });
    expect(within(all).getAllByRole("row")[3]!.textContent).toMatch(/Old work.*Kaveri Retail.*1 Jan 2025 – 31 Dec 2025.*Past/);
    // UX-C-042: the All, Current and Past segment and the search.
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Past" }));
    expect(within(screen.getByRole("table", { name: "All my projects" })).getAllByRole("row")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "All" }));
    await user.type(screen.getByRole("searchbox", { name: "Search projects or clients" }), "orbis");
    expect(within(screen.getByRole("table", { name: "All my projects" })).getAllByRole("row")[1]!.textContent).toMatch(/Fleet tracking app/);
    // UX-C-041: the career timeline, newest first.
    expect(within(screen.getByRole("list", { name: "Your projects over time" })).getAllByRole("listitem")[2]!.textContent).toMatch(/Old work/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("classifies by date", () => {
    expect(when(assignment("x", { startDate: "2027-01-01" }) as never, "2026-12-11")).toBe("upcoming");
    expect(when(assignment("x", { endDate: "2026-12-11" }) as never, "2026-12-11")).toBe("current");
    expect(when(assignment("x", { endDate: "2026-12-10" }) as never, "2026-12-11")).toBe("past");
  });

  it("shows an empty state", async () => {
    const { api } = routedApi((c) => (c.url === "/me/project-hours" ? [404] : [200, page([])]));
    render(<MyProjects api={api} today="2026-12-11" />);
    expect(await screen.findByText("No projects yet")).toBeTruthy();
  });
});

// D-75 (UX-C-039): Export history, for holders of projects.own_export only, before Log time.
describe("MyProjects export", () => {
  it("shows Export history only to a holder of the own hours export", async () => {
    const { api } = routedApi((c) => (c.url === "/me/project-hours" ? [404] : [200, page([])]));
    const { unmount } = render(<MyProjects api={api} today="2026-12-11" />);
    await screen.findAllByRole("link", { name: "Log time" });
    expect(screen.queryByRole("button", { name: "Export history" })).toBeNull();
    unmount();
    render(<MyProjects api={api} today="2026-12-11" canExport />);
    const exportButton = await screen.findByRole("button", { name: "Export history" });
    expect(exportButton.compareDocumentPosition(screen.getAllByRole("link", { name: "Log time" })[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
