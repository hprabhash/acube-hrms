// IMP-134: the client directory and project setup screens (Clients.dc.html), written before the
// code (RED first). Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ClientsProjects, type DirectoryCan } from "./directory";

const TODAY = "2026-12-07";
const page = (data: unknown[]) => ({ data, page: { limit: 100, nextCursor: null } });
const kaveri = {
  id: "c1",
  code: "KAVERI-RETAIL",
  name: "Kaveri Retail",
  status: "active",
  industry: "Retail",
  city: "Chennai",
  contactName: "Sunita Rao",
  contactRole: "IT Director",
  contactEmail: "sunita.rao@kaveri.example",
  contactPhone: "+91 44 2811 4500",
  billingAddress: "14 Cathedral Road, Gopalapuram, Chennai 600086",
  approvedHours: "4530.00",
  version: '"1"',
};
const orbis = { ...kaveri, id: "c2", code: "ORB", name: "Orbis Freight", industry: null, city: null, contactName: null, contactRole: null, contactEmail: null, contactPhone: null, billingAddress: null, approvedHours: "0.00" };
const karthik = { id: "e1", employeeCode: "ATS-000101", displayName: "Karthik Raman" };
const pos = {
  id: "p1",
  code: "POS",
  name: "POS Modernisation",
  description: "Replace the in-store billing system with a cloud POS.",
  client: { id: "c1", code: "KAVERI-RETAIL", name: "Kaveri Retail" },
  manager: karthik,
  billable: true,
  estimatedHours: "1600.00",
  startDate: "2026-06-15",
  endDate: "2027-01-15",
  status: "active",
  warnAtPercent: 80,
  externalKey: "KRT",
  approvedHours: "1410.00",
  version: '"2"',
};
const route = { ...pos, id: "p2", code: "ORB-ROUTE", name: "Route Optimiser", client: { id: "c2", code: "ORB", name: "Orbis Freight" }, manager: null, billable: false, estimatedHours: null, startDate: "2026-03-01", endDate: "2026-11-27", status: "closed", externalKey: null, approvedHours: "2050.00" };
const divya = { id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" };
const asg = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  project: { id: "p1", code: "POS", name: "POS Modernisation", client: { id: "c1", code: "KAVERI-RETAIL", name: "Kaveri Retail" } },
  employee: divya,
  startDate: "2026-06-15",
  endDate: null,
  allocationPercent: "60.00",
  billable: true,
  roleOnProject: "Developer",
  version: '"3"',
  ...over,
});
const ALL: DirectoryCan = { manageProjects: true, manageClients: true, viewAssignments: true, manageAssignments: true, viewIncome: false };

function api(over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/projects" && c.method === "GET") return [200, page([pos, route])];
    if (c.url === "/clients" && c.method === "GET") return [200, page([kaveri, orbis])];
    if (c.url === "/assignments") return [200, page([asg("a1"), asg("a2", { employee: { id: "e3", employeeCode: "ATS-000103", displayName: "Karan Mehta" }, project: { ...asg("a").project, id: "p2", code: "ORB-ROUTE", name: "Route Optimiser", client: { id: "c2", code: "ORB", name: "Orbis Freight" } }, startDate: "2026-03-01", endDate: "2026-11-27" }), asg("a3", { endDate: "2026-12-31", employee: { id: "e4", employeeCode: "ATS-000104", displayName: "Meena Krishnan" }, roleOnProject: "QA lead", allocationPercent: "100.00" })])];
    if (c.url === "/project-hours") {
      return c.search.includes("grain=week")
        ? [200, { grain: "week", from: "2026-09-21", to: TODAY, data: [{ projectId: "p1", periodStart: "2026-11-30", approvedHours: "120.00", pendingHours: "8.00" }] }]
        : [200, { grain: "month", from: "2026-06-01", to: TODAY, data: [{ projectId: "p1", periodStart: "2026-10-01", approvedHours: "812.00", pendingHours: "0.00" }, { projectId: "p1", periodStart: "2026-11-01", approvedHours: "780.00", pendingHours: "0.00" }] }];
    }
    if (c.url === "/employees") return [200, page([karthik, divya])];
    return [500];
  });
}

describe("Projects tab", () => {
  it("shows the timeline, hours against budget, the team and the status, and filters", async () => {
    const { api: a } = api();
    const { container } = render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    const table = await screen.findByRole("table", { name: "Projects" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toMatch(/POS Modernisation.*Kaveri Retail.*Karthik Raman.*About a month left.*88%.*1,410 \/ 1,600 h.*Active/);
    expect(rows[2]!.textContent).toMatch(/Route Optimiser.*No manager.*Ended 27 Nov 2026.*2,050 h logged.*Not staffed.*Closed/);
    expect(within(rows[1]!).getByLabelText("2 people assigned")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: /Closed/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    await user.click(screen.getByRole("radio", { name: /All/ }));
    await user.type(screen.getByRole("searchbox", { name: "Search projects or clients" }), "orbis");
    expect(within(screen.getByRole("table", { name: "Projects" })).getAllByRole("row")[1]!.textContent).toMatch(/Route Optimiser/);
    await user.clear(screen.getByRole("searchbox", { name: "Search projects or clients" }));
    await user.type(screen.getByRole("searchbox", { name: "Search projects or clients" }), "nothing like it");
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    // UX-B-049: said where the rows would be, as a status, not as a second card with an icon.
    expect(screen.getByText("Nothing matches").closest('[role="status"]')).not.toBeNull();
    expect(document.querySelector(".lucide-inbox")).toBeNull();
  });

  // UX-B-044: the Filter (Manager, Client, Billing) and Sort popovers of the shared table.
  it("filters by billing and sorts by end date", async () => {
    const { api: a } = api();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    const table = await screen.findByRole("table", { name: "Projects" });
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Manager/ });
    // Manager, Client, Billing; then the values Billable, Non-billable.
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}");
    await screen.findByRole("menuitemcheckbox", { name: /Non-billable/ });
    await user.keyboard("{ArrowDown}{Enter}{Escape}{Escape}");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/Route Optimiser/);
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Filter, 1 applied" }));
    await user.click(await screen.findByRole("menuitem", { name: "Clear filters" }));
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Sort, by name" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Ending soonest" }));
    expect(within(table).getAllByRole("row")[1]!.textContent).toMatch(/Route Optimiser/);
  });

  // Z-36 (D-26 (8)): the income tab, for all-branch billing viewers.
  it("links the income tab only for billing viewers", async () => {
    const { api: a } = api();
    const { unmount } = render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    await screen.findByRole("table", { name: "Projects" });
    expect(within(screen.getByRole("navigation", { name: "Project sections" })).queryByRole("link", { name: /Income/ })).toBeNull();
    unmount();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={{ ...ALL, viewIncome: true }} />);
    await screen.findByRole("table", { name: "Projects" });
    expect(within(screen.getByRole("navigation", { name: "Project sections" })).getByRole("link", { name: /Income/ }).getAttribute("href")).toBe("/projects/income");
  });

  it("shows cards", async () => {
    const { api: a } = api();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    await screen.findByRole("table", { name: "Projects" });
    await userEvent.setup().click(screen.getByRole("radio", { name: "Cards" }));
    const cards = screen.getByRole("list", { name: "Projects" });
    expect(within(cards).getAllByRole("listitem")[0]!.textContent).toMatch(/POS Modernisation.*Hours vs budget.*1,410 \/ 1,600 h.*Project manager.*Karthik Raman.*Ends.*15 Jan 2027/);
  });

  it("opens the project sheet: overview, hours and team", async () => {
    const { api: a, calls } = api();
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Open POS Modernisation" }));
    const sheet = await screen.findByRole("dialog", { name: "POS Modernisation" });
    expect(within(sheet).getByText("Budget nearly used")).toBeTruthy();
    expect(within(sheet).getByText(/88% of 1,600 budgeted hours is used, with the project ending 15 Jan 2027\./)).toBeTruthy();
    expect(within(sheet).getByText("KRT")).toBeTruthy();
    expect(within(sheet).getByText("190 h")).toBeTruthy(); // remaining
    await user.click(within(sheet).getByRole("tab", { name: "Hours" }));
    expect(await within(sheet).findByRole("img", { name: /Approved hours, last 12 weeks/ })).toBeTruthy();
    expect(calls.some((c) => c.url === "/project-hours" && /grain=week/.test(c.search) && /projectId=p1/.test(c.search))).toBe(true);
    expect(within(sheet).getByText("128 h")).toBeTruthy(); // submitted last week
    // The chart has a text equivalent: both series, week by week (Codex IMP-134, Medium).
    const weekly = within(sheet).getByRole("table", { name: "Hours by week" });
    expect(within(weekly).getAllByRole("row")).toHaveLength(13);
    expect(within(weekly).getByRole("row", { name: /30 Nov 2026.*120 h.*8 h/ })).toBeTruthy();
    await user.click(within(sheet).getByRole("tab", { name: /Team/ }));
    expect(within(sheet).getByText("Divya Natarajan")).toBeTruthy();
    expect(within(sheet).getByText("Developer · 60%")).toBeTruthy();
  });

  it("creates a project in three steps, with the first error focused", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.url === "/projects" && c.method === "POST") {
        sent = c;
        return [409, { code: "duplicate_external_key", status: 409, title: "Another project already uses this key" }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "New project" }));
    const form = await screen.findByRole("dialog", { name: "New project" });
    await user.click(within(form).getByRole("button", { name: "Create project" }));
    expect(within(form).getByText("Project name is required.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByLabelText(/Project name/));
    expect(within(form).getByRole("tab", { name: /Schedule & budget, has errors/ })).toBeTruthy();
    await user.type(within(form).getByLabelText(/Project name/), "Claims Portal");
    expect((within(form).getByLabelText(/Project code/) as HTMLInputElement).value).toBe("CLAIMS-PORTAL");
    await within(form).findByRole("option", { name: "Kaveri Retail" });
    await user.selectOptions(within(form).getByLabelText(/^Client/), "c1");
    await user.type(within(form).getByLabelText("Jira project key"), "KRT");
    expect(within(form).getByRole("radio", { name: "Non-billable" }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(form).getByRole("radio", { name: "Billable" }));
    await user.click(within(form).getByRole("tab", { name: /Schedule & budget/ }));
    await user.type(within(form).getByLabelText(/Start date/), "2026-06-15");
    await user.type(within(form).getByLabelText("Budgeted hours"), "1600");
    await user.click(within(form).getByRole("button", { name: "Create project" }));
    expect(await within(form).findByText("Another project already uses this key.")).toBeTruthy();
    expect(sent!.body).toEqual({ clientId: "c1", code: "CLAIMS-PORTAL", name: "Claims Portal", startDate: "2026-06-15", billable: true, estimatedHours: "1600", warnAtPercent: 80, externalKey: "KRT" });
    expect(sent!.headers.get("idempotency-key")).toBeTruthy();
  });

  it("offers no editing without the permission", async () => {
    const { api: a } = api();
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={{ manageProjects: false, manageClients: false, viewAssignments: true, manageAssignments: false, viewIncome: false }} />);
    await screen.findByRole("table", { name: "Projects" });
    expect(screen.queryByRole("button", { name: "New project" })).toBeNull();
    expect(screen.getByRole("button", { name: "Request assignment change" })).toBeTruthy();
  });

  // UX-B-043 (Clients.dc.html L2549-2550): one primary action per tab, "New project", "Add client"
  // or "Assign people"; a manager's "Request assignment change" stays on every tab.
  it("shows one header action per tab", async () => {
    const { api: a } = api();
    const header = () => screen.getByRole("heading", { level: 1, name: "Clients & projects" }).closest<HTMLElement>('[class~="rounded-[14px]"]')!;
    const names = () => within(header()).getAllByRole("button").map((b) => b.textContent);
    const first = render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    await screen.findByRole("table", { name: "Projects" });
    expect(names()).toEqual(["New project"]);
    first.unmount();
    const second = render(<ClientsProjects api={a} tab="clients" today={TODAY} can={ALL} />);
    await screen.findByText("Kaveri Retail");
    expect(names()).toEqual(["Add client"]);
    second.unmount();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    await screen.findByRole("table", { name: "Assignments" });
    expect(names()).toEqual(["Assign people"]);
    expect(within(header()).getByRole("button", { name: "Assign people" }).className).toMatch(/bg-ac-primary\b/);
  });

  it("fails the list rather than show part of it when pages never end (Codex IMP-134, Medium)", async () => {
    const { api: a } = api((c) => (c.url === "/projects" && c.method === "GET" ? [200, { data: [pos], page: { limit: 100, nextCursor: "more" } }] : undefined));
    render(<ClientsProjects api={a} tab="projects" today={TODAY} can={ALL} />);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Projects" })).toBeNull();
  });
});

describe("Clients tab", () => {
  it("offers no client changes to a branch-scoped project manager (Codex IMP-134, Low)", async () => {
    const { api: a } = api();
    render(<ClientsProjects api={a} tab="clients" today={TODAY} can={{ manageProjects: true, manageClients: false, viewAssignments: true, manageAssignments: true, viewIncome: false }} />);
    await screen.findByRole("table", { name: "Clients" });
    expect(screen.queryByRole("button", { name: "Add client" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Kaveri Retail" })).toBeNull();
  });

  it("says when the monthly trend could not be loaded (Codex IMP-134, Medium)", async () => {
    const { api: a } = api((c) => (c.url === "/project-hours" ? [500] : undefined));
    render(<ClientsProjects api={a} tab="clients" today={TODAY} can={ALL} />);
    const table = await screen.findByRole("table", { name: "Clients" });
    expect(within(table).queryByText(/vs Oct/)).toBeNull();
    expect(screen.getByText(/The monthly trend could not be loaded\./)).toBeTruthy();
  });
  it("shows the contact, the active projects and the approved hours", async () => {
    const { api: a } = api();
    const { container } = render(<ClientsProjects api={a} tab="clients" today={TODAY} can={ALL} />);
    const table = await screen.findByRole("table", { name: "Clients" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toMatch(/Kaveri Retail.*Retail · Chennai.*Sunita Rao.*IT Director · \+91 44 2811 4500.*1 active project.*POS Modernisation.*4,530 h/);
    expect(rows[2]!.textContent).toMatch(/Orbis Freight.*No contact.*No active projects.*No hours yet/);
    expect(within(rows[1]!).getByText("▼ 4% vs Oct")).toBeTruthy();
    expect(within(rows[1]!).getByRole("link", { name: "View projects for Kaveri Retail" }).getAttribute("href")).toBe("/projects?tab=projects&q=Kaveri%20Retail");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a client with a code made from the name and a checked contact", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.url === "/clients" && c.method === "POST") {
        sent = c;
        return [201, { ...kaveri, id: "c9", name: "Meridian Health", code: "MERIDIAN-HEALTH" }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="clients" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Add client" }));
    const form = await screen.findByRole("dialog", { name: "Add client" });
    await user.type(within(form).getByLabelText(/Client name/), "Meridian Health");
    expect((within(form).getByLabelText(/Client code/) as HTMLInputElement).value).toBe("MERIDIAN-HEALTH");
    await user.type(within(form).getByLabelText("Email"), "arvind@");
    await user.click(within(form).getByRole("button", { name: "Add client" }));
    expect(within(form).getByText("Enter a valid email.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByLabelText("Email"));
    await user.clear(within(form).getByLabelText("Email"));
    await user.type(within(form).getByLabelText("Email"), "arvind.menon@meridian.example");
    await user.type(within(form).getByLabelText("Name"), "Dr. Arvind Menon");
    await user.selectOptions(within(form).getByLabelText("Industry"), "Healthcare");
    await user.click(within(form).getByRole("button", { name: "Add client" }));
    expect(await screen.findByText("Meridian Health added")).toBeTruthy();
    expect(sent!.body).toEqual({ name: "Meridian Health", code: "MERIDIAN-HEALTH", industry: "Healthcare", contactName: "Dr. Arvind Menon", contactEmail: "arvind.menon@meridian.example" });
    expect(sent!.headers.get("idempotency-key")).toBeTruthy();
  });

  it("edits a client with its version, clearing a field", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.method === "PATCH") {
        sent = c;
        return [200, { ...kaveri, contactPhone: null }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="clients" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Edit Kaveri Retail" }));
    const form = await screen.findByRole("dialog", { name: "Edit Kaveri Retail" });
    expect(within(form).queryByLabelText(/Client code/)).toBeNull();
    await user.clear(within(form).getByLabelText("Phone"));
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Kaveri Retail updated")).toBeTruthy();
    expect(sent!.headers.get("if-match")).toBe('"1"');
    expect(sent!.body).toMatchObject({ name: "Kaveri Retail", contactPhone: null, contactEmail: "sunita.rao@kaveri.example", status: "active" });
  });
});

describe("Assignments tab", () => {
  it("lists assignments with their state, and filters ending soon", async () => {
    const { api: a } = api();
    const { container } = render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    const table = await screen.findByRole("table", { name: "Assignments" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toMatch(/Divya Natarajan.*Developer.*POS Modernisation.*Kaveri Retail.*60%.*Part time.*Ongoing.*Current/);
    expect(rows[2]!.textContent).toMatch(/Karan Mehta.*Route Optimiser.*Ended · time can't be logged.*Ended.*Reassign/);
    expect(rows[3]!.textContent).toMatch(/Meena Krishnan.*QA lead.*100%.*Full time.*24 days left.*Ending soon.*Change/);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.setup().click(screen.getByRole("radio", { name: /Ending in 30 days/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });

  it("assigns a person, billable from the project", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.method === "POST" && c.url === "/projects/p1/assignments") {
        sent = c;
        return [201, asg("a9")];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Assign people" }));
    const form = await screen.findByRole("dialog", { name: "Assign people to a project" });
    await user.click(within(form).getByRole("button", { name: "Assign" }));
    expect(within(form).getByText("Person is required.")).toBeTruthy();
    await within(form).findByRole("option", { name: "Divya Natarajan · ATS-000102" });
    await user.selectOptions(within(form).getByLabelText(/^Person/), "e2");
    await user.selectOptions(within(form).getByLabelText(/^Project/), "p1");
    // Billing comes from the project and stays editable (IMP-133 spec, point 9).
    expect(within(form).getByRole("radio", { name: "Billable" }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(form).getByRole("radio", { name: "50%" }));
    await user.type(within(form).getByLabelText(/^From/), "2026-12-14");
    await user.click(within(form).getByRole("button", { name: "Assign" }));
    expect(await screen.findByText("Divya Natarajan assigned to POS Modernisation")).toBeTruthy();
    expect(sent!.body).toEqual({ employeeId: "e2", startDate: "2026-12-14", allocationPercent: "50", billable: true });
    expect(sent!.headers.get("idempotency-key")).toBeTruthy();
  });

  it("changes an assignment with its version", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.method === "PATCH") {
        sent = c;
        return [200, asg("a3", { allocationPercent: "75.00" })];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Change Meena Krishnan on POS Modernisation" }));
    const form = await screen.findByRole("dialog", { name: "Change Meena Krishnan on POS Modernisation" });
    await user.click(within(form).getByRole("radio", { name: "75%" }));
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Assignment updated")).toBeTruthy();
    expect(sent!.url).toBe("/projects/p1/assignments/a3");
    expect(sent!.headers.get("if-match")).toBe('"3"');
    expect(sent!.body).toEqual({ allocationPercent: "75", endDate: "2026-12-31", roleOnProject: "QA lead", billable: true });
  });

  it("explains only an overlap as an overlap (Codex IMP-134, Medium)", async () => {
    let reply: Reply = [409, { type: "about:blank", title: "Conflict", status: 409, code: "something_else" }];
    const { api: a } = api((c) => (c.method === "PATCH" ? reply : undefined));
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Change Meena Krishnan on POS Modernisation" }));
    const form = await screen.findByRole("dialog", { name: "Change Meena Krishnan on POS Modernisation" });
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("This conflicts with an existing record.")).toBeTruthy();
    reply = [409, { type: "about:blank", title: "Conflict", status: 409, code: "overlapping_assignment" }];
    await user.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("This person already has an assignment on this project for some of these dates.")).toBeTruthy();
  });
  it("finds a person by searching the directory, not only its first page (KL-81)", async () => {
    const zara = { ...divya, id: "e9", employeeCode: "ATS-000909", displayName: "Zara Q", firstName: "Zara", lastName: "Q" };
    let sent: Call | undefined;
    const { api: a, calls } = api((c) => {
      if (c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Zara") return [200, page([zara])];
      if (c.url === "/projects/p1/assignments" && c.method === "POST") {
        sent = c;
        return [201, asg("a9", { employee: { id: "e9", employeeCode: "ATS-000909", displayName: "Zara Q" } })];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={ALL} />);
    await user.click(await screen.findByRole("button", { name: "Assign people" }));
    const form = await screen.findByRole("dialog", { name: "Assign people to a project" });
    await user.type(within(form).getByLabelText("Find a person"), "Zara");
    await waitFor(() => expect(calls.some((c) => c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Zara")).toBe(true));
    await user.selectOptions(within(form).getByLabelText(/^Person/), await within(form).findByRole("option", { name: "Zara Q · ATS-000909" }));
    await user.selectOptions(within(form).getByLabelText(/^Project/), "p1");
    await user.click(within(form).getByRole("radio", { name: "50%" }));
    await user.type(within(form).getByLabelText(/^From/), "2026-12-14");
    await user.click(within(form).getByRole("button", { name: "Assign" }));
    expect(await screen.findByText("Zara Q assigned to POS Modernisation")).toBeTruthy();
    expect(sent!.body).toMatchObject({ employeeId: "e9" });
  });

  it("offers the people already on assignments when the directory is closed to the caller", async () => {
    const { api: a } = api((c) => (c.url === "/employees" ? [403, { status: 403, title: "Forbidden", code: "forbidden" }] : undefined));
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={{ manageProjects: false, manageClients: false, viewAssignments: true, manageAssignments: false, viewIncome: false }} />);
    await user.click(await screen.findByRole("button", { name: "Request assignment change" }));
    const form = await screen.findByRole("dialog", { name: "Request an assignment change" });
    expect(await within(form).findByRole("option", { name: "Karan Mehta · ATS-000103" })).toBeTruthy();
    expect(within(form).getByText("Choosing a person needs access to the employee directory.")).toBeTruthy();
  });

  it("asks for an assignment change through the help desk when the person may not edit", async () => {
    let sent: Call | undefined;
    const { api: a } = api((c) => {
      if (c.url === "/me/tickets" && c.method === "POST") {
        sent = c;
        return [201, { id: "t1", number: "HD-2026-0001" }];
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<ClientsProjects api={a} tab="assignments" today={TODAY} can={{ manageProjects: false, manageClients: false, viewAssignments: true, manageAssignments: false, viewIncome: false }} />);
    await screen.findByRole("table", { name: "Assignments" });
    expect(screen.queryByRole("button", { name: /^Change / })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Request assignment change" }));
    const form = await screen.findByRole("dialog", { name: "Request an assignment change" });
    await within(form).findByRole("option", { name: "Divya Natarajan · ATS-000102" });
    await user.selectOptions(within(form).getByLabelText(/^Person/), "e2");
    await user.selectOptions(within(form).getByLabelText(/^Project/), "p1");
    await user.click(within(form).getByRole("radio", { name: "25%" }));
    await user.type(within(form).getByLabelText(/^From/), "2027-01-04");
    await user.click(within(form).getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("Request sent")).toBeTruthy();
    expect(sent!.body).toMatchObject({ category: "hr", priority: "normal", subject: "Assignment change: Divya Natarajan on POS Modernisation" });
    expect((sent!.body as { details: string }).details).toMatch(/Divya Natarajan \(ATS-000102\).*POS Modernisation \(POS\).*25%.*from 4 Jan 2027/s);
  });
});
