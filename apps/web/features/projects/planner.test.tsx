// The resource planner (IMP-141; Resources.dc.html; PRJ-006): a month of allocation from GET
// /resource-planner, edited through the assignment API, against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ResourcePlanner } from "./planner";

const TODAY = "2026-12-16";
const SETTINGS = {
  targetPercent: 85,
  overAllocatedAbovePercent: 100,
  benchBelowPercent: 50,
  isDefault: true,
  source: "Provisional default (design Resources.dc.html, illustrative)",
  version: '"0"',
};
const named = (id: string, name: string, percent: number) => ({ projectId: id, projectCode: id.toUpperCase(), projectName: name, clientName: "Kaveri Retail", billable: true, percent });
const other = (percent: number) => ({ projectId: null, projectCode: null, projectName: null, clientName: null, billable: null, percent });
const person = (id: string, code: string, displayName: string) => ({ id, employeeCode: code, displayName });

export const PLANNER = {
  month: { month: "2026-12", start: "2026-12-01", end: "2026-12-31", workingDays: 23 },
  scope: "project",
  settings: SETTINGS,
  kpis: { plannedUtilisationPercent: 58, overAllocatedCount: 1, benchCount: 2, people: 3 },
  // Z-92e (D-47, 2026-12-23): each row now carries the person's working days.
  rows: [
    { employee: person("e1", "ATS-000101", "Arjun Mehta"), designation: "Software Engineer", joiningDate: "2024-01-01", exitDate: null, workingDays: 23, segments: [named("p1", "POS Modernisation", 80), other(40)], totalPercent: 120, overAllocated: true, bench: false },
    { employee: person("e2", "ATS-000102", "Kavya Iyer"), designation: "Software Engineer", joiningDate: "2024-01-01", exitDate: null, workingDays: 23, segments: [named("p1", "POS Modernisation", 30)], totalPercent: 30, overAllocated: false, bench: true },
    { employee: person("e3", "ATS-000103", "Rahul Menon"), designation: "Associate Engineer", joiningDate: "2026-12-07", exitDate: null, workingDays: 23, segments: [named("p1", "POS Modernisation", 24.4)], totalPercent: 24, overAllocated: false, bench: true },
  ],
};
const ASSIGNMENT = {
  id: "a1",
  project: { id: "p1", code: "P1", name: "POS Modernisation", client: { id: "c1", code: "KAVERI", name: "Kaveri Retail" } },
  employee: person("e1", "ATS-000101", "Arjun Mehta"),
  startDate: "2026-01-05",
  endDate: null,
  allocationPercent: "80.00",
  billable: true,
  roleOnProject: null,
  version: '"v1"',
};
const PROJECT = {
  id: "p1",
  code: "P1",
  name: "POS Modernisation",
  description: null,
  client: { id: "c1", code: "KAVERI", name: "Kaveri Retail" },
  manager: person("m1", "ATS-000133", "Karthik Raman"),
  billable: true,
  estimatedHours: null,
  startDate: "2026-01-01",
  endDate: null,
  status: "active",
  warnAtPercent: 80,
  externalKey: null,
  approvedHours: "0.00",
  version: '"p1"',
};
// A direct report's assignment on another manager's project: GET /assignments may return it
// (team scope), but the planner never offers to change it.
const ELSEWHERE = { ...ASSIGNMENT, id: "a9", project: { ...ASSIGNMENT.project, id: "p9", name: "Claims Portal" }, allocationPercent: "40.00" };
// A colleague's assignment on the same project: only the person's own are listed.
const COLLEAGUE = { ...ASSIGNMENT, id: "a8", employee: person("e2", "ATS-000102", "Kavya Iyer"), allocationPercent: "30.00" };

function fake(body: unknown = PLANNER, over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi(
    (c) =>
      over(c) ??
      (c.url === "/resource-planner" && c.method === "GET"
        ? [200, body]
        : c.url === "/assignments" && c.method === "GET"
          ? [200, { data: [ASSIGNMENT, ELSEWHERE, COLLEAGUE], page: { limit: 100, nextCursor: null } }]
          : c.url === "/projects" && c.method === "GET"
            ? [200, { data: [PROJECT], page: { limit: 100, nextCursor: null } }]
            : [404, { status: 404 }]),
  );
}

describe("ResourcePlanner", () => {
  it("shows the month: header, KPIs, legend and a row per person with text totals", async () => {
    const { api, calls } = fake();
    const { container } = render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    expect(screen.getByRole("status", { name: "Loading the resource planner" })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 1, name: "Resource planner" })).toBeTruthy();
    expect(screen.getByText("Who is on which project, at what allocation, for the month. Spot over-allocation and the bench early.")).toBeTruthy();
    const kpis = screen.getByRole("region", { name: "Figures for December 2026" });
    expect(within(kpis).getByText("Planned utilisation")).toBeTruthy();
    expect(within(kpis).getByText("58%")).toBeTruthy();
    expect(within(kpis).getByText("Target 85%")).toBeTruthy();
    expect(within(kpis).getByText("Over-allocated")).toBeTruthy();
    expect(within(kpis).getByText("Above 100%")).toBeTruthy();
    expect(within(kpis).getByText("On the bench")).toBeTruthy();
    expect(within(kpis).getByText("Below 50% allocated")).toBeTruthy();
    expect(within(kpis).getByText("People")).toBeTruthy();

    const card = screen.getByRole("region", { name: "Allocation · December 2026" });
    expect(within(card).getByRole("list", { name: "Legend" }).textContent).toBe("POS ModernisationOther projectsUnallocated");
    const table = within(card).getByRole("table", { name: "Allocation by person" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Person", "Allocation", "Total", "Action"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText("Arjun Mehta")).toBeTruthy();
    expect(within(rows[0]!).getByRole("img").getAttribute("aria-label")).toBe("POS Modernisation 80%, Other projects 40%. Total 120%, over-allocated");
    expect(within(rows[0]!).getByText("120% · Over-allocated")).toBeTruthy();
    expect(within(rows[1]!).getByText("30% · Bench")).toBeTruthy();
    expect(within(rows[2]!).getByText("Associate Engineer · Joins 7 Dec")).toBeTruthy();
    expect(within(rows[0]!).getByRole("button", { name: "Adjust Arjun Mehta" })).toBeTruthy();
    expect(screen.getByText(/The target and limits are provisional until your company sets them/)).toBeTruthy();
    expect(calls[0]!.search).toBe("");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers Request a person for managed projects and shows the open demand (UX-C-043, UX-C-044)", async () => {
    const { api } = fake(PLANNER, (c) =>
      c.url === "/pm/dashboard"
        ? [200, { projects: [{ id: "p1", code: "POS", name: "POS Modernisation", managedByMe: true }, { id: "p2", code: "X", name: "Other", managedByMe: false }] }]
        : c.url === "/staffing-requests"
          ? [200, { data: [{ id: "s1", status: "open" }, { id: "s2", status: "fulfilled" }, { id: "s3", status: "open" }] }]
          : undefined,
    );
    render(<ResourcePlanner api={api} today={TODAY} canEdit canRequest />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    expect(await screen.findByRole("button", { name: "Request a person" })).toBeTruthy();
    const kpis = screen.getByRole("region", { name: "Figures for December 2026" });
    expect((await within(kpis).findByText("Open demand")).nextSibling?.textContent).toBe("2");
  });

  it("offers no Request a person without managed projects", async () => {
    const { api } = fake(PLANNER, (c) => (c.url === "/pm/dashboard" ? [403, { status: 403 }] : undefined));
    render(<ResourcePlanner api={api} today={TODAY} canEdit={false} canRequest />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    expect(screen.queryByRole("button", { name: "Request a person" })).toBeNull();
    expect(screen.getByText("People")).toBeTruthy();
  });

  it("moves between months within twelve either way", async () => {
    const { api, calls } = fake();
    render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(calls.at(-1)!.search).toBe("?month=2027-01");
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(calls.at(-1)!.search).toBe("?month=2026-11");
  });

  it("disables the month buttons at the edges", async () => {
    const { api } = fake();
    render(<ResourcePlanner api={api} today={TODAY} canEdit initialMonth="2027-12" />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows an empty month and a failure with Try again", async () => {
    const empty = { ...PLANNER, rows: [], kpis: { plannedUtilisationPercent: null, overAllocatedCount: 0, benchCount: 0, people: 0 } };
    const { api } = fake(empty);
    const { unmount } = render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    expect(await screen.findByText("No one is on your projects in December 2026.")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    unmount();
    let fail = true;
    const { api: broken } = fake(PLANNER, (c) => (c.url === "/resource-planner" && fail ? ((fail = false), [500, { status: 500 }]) : undefined));
    render(<ResourcePlanner api={broken} today={TODAY} canEdit />);
    expect(await screen.findByText("The resource planner could not be loaded. Try again in a moment.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Resource planner" })).toBeTruthy();
  });

  it("tells a team-only holder the planner is not for them (403)", async () => {
    const { api } = fake(PLANNER, (c) => (c.url === "/resource-planner" ? [403, { status: 403, code: "forbidden" }] : undefined));
    render(<ResourcePlanner api={api} today={TODAY} canEdit={false} />);
    expect(await screen.findByText(/You don't have access to the resource planner/)).toBeTruthy();
  });

  it("HR reads every employee and gets a read-only View", async () => {
    const { api } = fake({ ...PLANNER, scope: "all" });
    render(<ResourcePlanner api={api} today={TODAY} canEdit={false} />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    expect(screen.queryByRole("button", { name: /^Adjust/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "View Arjun Mehta" }));
    const sheet = await screen.findByRole("dialog", { name: "Arjun Mehta" });
    expect(await within(sheet).findByText("POS Modernisation")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /Change allocation|End assignment|Add to project/ })).toBeNull();
  });

  it("changes an allocation with If-Match and reloads the month", async () => {
    const { api, calls } = fake(PLANNER, (c) => (c.method === "PATCH" ? [200, { ...ASSIGNMENT, allocationPercent: "60.00" }] : undefined));
    render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    await userEvent.click(await screen.findByRole("button", { name: "Adjust Arjun Mehta" }));
    const sheet = await screen.findByRole("dialog", { name: "Adjust Arjun Mehta" });
    expect(await within(sheet).findByText("Other projects")).toBeTruthy();
    expect(within(sheet).getByText(/40%/)).toBeTruthy();
    // The report's assignment on another manager's project is not offered for change.
    expect(within(sheet).queryByText("Claims Portal")).toBeNull();
    expect(within(sheet).getAllByRole("button", { name: "Change allocation on POS Modernisation" })).toHaveLength(1);
    await userEvent.click(within(sheet).getByRole("button", { name: "Change allocation on POS Modernisation" }));
    const pct = within(sheet).getByLabelText("Allocation (%)");
    await userEvent.clear(pct);
    await userEvent.type(pct, "150");
    await userEvent.click(within(sheet).getByRole("button", { name: "Save allocation" }));
    expect(await within(sheet).findByText("Enter 1 to 100.")).toBeTruthy();
    await userEvent.clear(pct);
    await userEvent.type(pct, "60");
    const before = calls.filter((c) => c.url === "/resource-planner").length;
    await userEvent.click(within(sheet).getByRole("button", { name: "Save allocation" }));
    expect(await screen.findByText("Allocation updated")).toBeTruthy();
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe("/projects/p1/assignments/a1");
    expect(patch.body).toEqual({ allocationPercent: "60" });
    expect(patch.headers.get("If-Match")).toBe('"v1"');
    expect(calls.filter((c) => c.url === "/resource-planner").length).toBe(before + 1);
  });

  it("ends an assignment and says why a stale or overlapping change was refused", async () => {
    let n = 0;
    const { api, calls } = fake(PLANNER, (c) => {
      if (c.method === "PATCH") return (n++ === 0 ? [412, { status: 412, code: "stale_version" }] : [200, { ...ASSIGNMENT, endDate: "2026-12-01" }]) as Reply;
      if (c.method === "POST") return [409, { status: 409, code: "overlapping_assignment" }];
      return undefined;
    });
    render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    await userEvent.click(await screen.findByRole("button", { name: "Adjust Arjun Mehta" }));
    const sheet = await screen.findByRole("dialog", { name: "Adjust Arjun Mehta" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "End assignment on POS Modernisation" }));
    const end = within(sheet).getByLabelText("Last day");
    await userEvent.clear(end);
    await userEvent.type(end, "2026-12-01");
    await userEvent.click(within(sheet).getByRole("button", { name: "Confirm end" }));
    expect(await within(sheet).findByText("Someone changed this assignment a moment ago. Close and open it again to see the latest.")).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Confirm end" }));
    expect(await screen.findByText("Assignment ended")).toBeTruthy();
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ endDate: "2026-12-01" });

    await userEvent.click(screen.getByRole("button", { name: "Adjust Arjun Mehta" }));
    const again = await screen.findByRole("dialog", { name: "Adjust Arjun Mehta" });
    await userEvent.click(await within(again).findByRole("button", { name: "Add to project" }));
    await userEvent.selectOptions(within(again).getByLabelText("Project"), "p1");
    await userEvent.type(within(again).getByLabelText("Allocation (%)"), "20");
    await userEvent.type(within(again).getByLabelText("From"), "2027-01-04");
    await userEvent.click(within(again).getByRole("button", { name: "Add assignment" }));
    expect(await within(again).findByText("Arjun Mehta already has an assignment on this project for some of these dates. End it first, then add the new one.")).toBeTruthy();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/projects/p1/assignments");
    expect(post.body).toEqual({ employeeId: "e1", allocationPercent: "20", startDate: "2027-01-04", billable: true });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
  });

  // Codex review (IMP-141): an address month beyond the range would 422 and strand the page.
  it("opens the current month when the address asks for one outside the range", async () => {
    const { api, calls } = fake();
    render(<ResourcePlanner api={api} today={TODAY} canEdit initialMonth="2028-06" />);
    await screen.findByRole("heading", { level: 1, name: "Resource planner" });
    expect(calls[0]!.search).toBe("");
    expect(screen.getByText("December 2026")).toBeTruthy();
  });

  // Codex review (IMP-141): a failed project list must not look like an empty one.
  it("says when the projects to add to could not be loaded, and tries again", async () => {
    let fail = true;
    const { api } = fake(PLANNER, (c) => (c.url === "/projects" && fail ? ((fail = false), [500, { status: 500 }]) : undefined));
    render(<ResourcePlanner api={api} today={TODAY} canEdit />);
    await userEvent.click(await screen.findByRole("button", { name: "Adjust Arjun Mehta" }));
    const sheet = await screen.findByRole("dialog", { name: "Adjust Arjun Mehta" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Add to project" }));
    expect(await within(sheet).findByText("The projects could not be loaded.")).toBeTruthy();
    expect((within(sheet).getByRole("button", { name: "Add assignment" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(sheet).getByRole("button", { name: "Try again" }));
    expect(await within(sheet).findByRole("option", { name: "POS Modernisation" })).toBeTruthy();
    expect((within(sheet).getByRole("button", { name: "Add assignment" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

// IMP-427: everyone who plans sees the thresholds are provisional in plain words; the setting's source stays
// on the project settings page.
describe("ResourcePlanner's note", () => {
  it("says the thresholds are provisional without naming a design file", async () => {
    const first = render(<ResourcePlanner api={fake().api} today={TODAY} canEdit={false} />);
    expect(await screen.findByText(/^The target and limits are provisional until your company sets them/)).toBeTruthy();
    expect(screen.queryByText(/dc\.html/)).toBeNull();
    first.unmount();
    render(<ResourcePlanner api={fake({ ...PLANNER, settings: { ...SETTINGS, isDefault: false, source: "Company setting" } }).api} today={TODAY} canEdit={false} />);
    expect(await screen.findByText(/^Planned from assignments/)).toBeTruthy();
  });
});
