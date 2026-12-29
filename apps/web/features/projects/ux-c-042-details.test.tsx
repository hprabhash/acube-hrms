// UX-C-042 (MyProjects.dc.html L2289-2307): each row of All projects opens a Details sheet with
// Overview and Your time, from the assignments and the hours the page already reads; the filters by
// client, status and project manager use the same data. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProjects } from "./my-projects";

type Proj = { id: string; code: string; name: string; client: { id: string; code: string; name: string } };
const assignment = (id: string, project: Proj, startDate = "2026-04-01", endDate: string | null = null, over: object = {}) => ({
  id, project, employee: { id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
  startDate, endDate, allocationPercent: "50.00", billable: true, roleOnProject: "Developer", version: '"1"', ...over,
});
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const orbis = { id: "c2", code: "ORB", name: "Orbis Freight" };
const portal = { id: "p1", code: "NW-PORTAL", name: "Customer portal rebuild", client: kaveri };
const fleet = { id: "p2", code: "BP-TRACK", name: "Fleet tracking app", client: orbis };
const old = { id: "p3", code: "OLD", name: "Old work", client: kaveri };
const next = { id: "p4", code: "NEXT", name: "Next year's work", client: orbis };
const weeks = [0, 6, 8, 7.5, 0, 9, 10, 1].map((hours, i) => ({ weekStart: `2026-${i < 2 ? "10" : i < 7 ? "11" : "12"}-${["19", "26", "02", "09", "16", "23", "30", "07"][i]}`, hours }));

function api({ hours = "full" as "full" | "bare" | "fail" } = {}) {
  return routedApi((c) => {
    if (c.url === "/me/assignments")
      return [200, { data: [assignment("a1", portal), assignment("a2", fleet, "2026-06-01", null, { billable: false, roleOnProject: null }), assignment("a3", old, "2025-01-01", "2025-12-31"), assignment("a4", next, "2027-01-04")], page: { limit: 100, nextCursor: null } }];
    if (c.url === "/me/project-hours") {
      if (hours === "fail") return [500, { status: 500, title: "Server error" }];
      const extra = hours === "full";
      return [200, { month: "2026-12", data: [
        { project: portal, client: kaveri, totalHours: 326.5, monthHours: 41.5, ...(extra ? { managerName: "Karthik Raman", weeks } : {}) },
        { project: old, client: kaveri, totalHours: 120, monthHours: 0, ...(extra ? { managerName: "Anitha Joseph", weeks: weeks.map((w) => ({ ...w, hours: 0 })) } : {}) },
        { project: fleet, client: orbis, totalHours: 12, monthHours: 12, ...(extra ? { weeks } : {}) },
      ] }];
    }
    return [404];
  });
}

const table = () => screen.getByRole("table", { name: "All my projects" });
const projectsShown = () => within(table()).getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);
const kv = (panel: HTMLElement, k: string) => within(panel).getByText(k).closest("div")!.querySelector("dd")!.textContent;

describe("My projects: the Details sheet (UX-C-042)", () => {
  it("opens a project's details with its overview, from what the page has read", async () => {
    const user = userEvent.setup();
    const a = api();
    render(<MyProjects api={a.api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    expect(within(table()).getAllByRole("button", { name: /^Details for / })).toHaveLength(4);
    const reads = a.calls.length;
    await user.click(within(table()).getByRole("button", { name: "Details for Customer portal rebuild" }));
    const sheet = screen.getByRole("dialog", { name: "Customer portal rebuild" });
    expect(within(sheet).getByText("Current")).toBeTruthy();
    expect(sheet.textContent).toContain("Kaveri Retail · 1 Apr 2026 – present");
    expect(within(sheet).getByText("326.5 h logged")).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Log time" }).getAttribute("href")).toBe("/timesheets");
    // Two tabs over one panel.
    const tabs = within(sheet).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Your time"]);
    const panel = within(sheet).getByRole("tabpanel");
    for (const t of tabs) expect(t.getAttribute("aria-controls")).toBe(panel.id);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]!.id);
    expect(kv(panel, "Client")).toBe("Kaveri Retail");
    expect(kv(panel, "Project code")).toBe("NW-PORTAL");
    expect(kv(panel, "Project manager")).toBe("Karthik Raman");
    expect(kv(panel, "Role")).toBe("Developer");
    expect(kv(panel, "Period")).toBe("1 Apr 2026 – present");
    expect(kv(panel, "Allocation")).toBe("50%");
    expect(kv(panel, "Billing")).toBe("Billable");
    expect(kv(panel, "Hours logged")).toBe("326.5 h");
    // Nothing more was read to draw it.
    expect(a.calls).toHaveLength(reads);
    expect(await axeViolations(sheet)).toEqual([]);
  });

  it("shows your time: this month, all time and the last eight weeks", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api().api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    await user.click(within(table()).getByRole("button", { name: "Details for Customer portal rebuild" }));
    const sheet = screen.getByRole("dialog", { name: "Customer portal rebuild" });
    await user.click(within(sheet).getByRole("tab", { name: "Your time" }));
    const panel = within(sheet).getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(within(sheet).getByRole("tab", { name: "Your time" }).id);
    expect(kv(panel, "This month")).toBe("41.5 h");
    expect(kv(panel, "All time")).toBe("326.5 h");
    const chart = within(panel).getByRole("img", { name: /^Your hours in the last 8 weeks/ });
    expect(chart.getAttribute("aria-label")).toContain("week of 30 Nov 10 h");
    expect(chart.getAttribute("aria-label")).toContain("week of 19 Oct 0 h");
    expect(chart.querySelectorAll("[data-bar]")).toHaveLength(8);
  });

  it("moves between the tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api().api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await user.click(within(table()).getByRole("button", { name: "Details for Customer portal rebuild" }));
    const sheet = screen.getByRole("dialog", { name: "Customer portal rebuild" });
    within(sheet).getByRole("tab", { name: "Overview" }).focus();
    await user.keyboard("{ArrowRight}");
    const time = within(sheet).getByRole("tab", { name: "Your time" });
    expect(time.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(time);
  });

  it("says when a past assignment ended, and offers no Log time on it", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api().api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    await user.click(within(table()).getByRole("button", { name: "Details for Old work" }));
    const sheet = screen.getByRole("dialog", { name: "Old work" });
    expect(within(sheet).getByText("Past")).toBeTruthy();
    expect(within(sheet).queryByRole("link", { name: "Log time" })).toBeNull();
    expect(kv(within(sheet).getByRole("tabpanel"), "Project manager")).toBe("Anitha Joseph");
    await user.click(within(sheet).getByRole("tab", { name: "Your time" }));
    const panel = within(sheet).getByRole("tabpanel");
    expect(panel.textContent).toContain("Your assignment ended on 31 Dec 2025.");
    expect(kv(panel, "All time")).toBe("120 h");
    expect(within(panel).queryByRole("img")).toBeNull();
  });

  it("leaves out what the hours read does not send", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api({ hours: "bare" }).api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    await user.click(within(table()).getByRole("button", { name: "Details for Customer portal rebuild" }));
    const sheet = screen.getByRole("dialog", { name: "Customer portal rebuild" });
    expect(within(sheet).queryByText("Project manager")).toBeNull();
    await user.click(within(sheet).getByRole("tab", { name: "Your time" }));
    expect(within(sheet).queryByRole("img")).toBeNull();
    expect(kv(within(sheet).getByRole("tabpanel"), "This month")).toBe("41.5 h");
  });

  it("still opens when the hours cannot be read", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api({ hours: "fail" }).api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await user.click(within(table()).getByRole("button", { name: "Details for Fleet tracking app" }));
    const sheet = screen.getByRole("dialog", { name: "Fleet tracking app" });
    expect(within(sheet).queryByText(/h logged$/)).toBeNull();
    const panel = within(sheet).getByRole("tabpanel");
    expect(kv(panel, "Role")).toBe("—");
    expect(kv(panel, "Billing")).toBe("Not billable");
    expect(kv(panel, "Hours logged")).toBe("—");
    await user.click(within(sheet).getByRole("tab", { name: "Your time" }));
    expect(within(sheet).getByRole("tabpanel").textContent).toContain("Your hours could not be read.");
  });

  it("gives focus back to the row's Details button when it closes", async () => {
    const user = userEvent.setup();
    render(<MyProjects api={api().api} today="2026-12-11" />);
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    const opener = within(table()).getByRole("button", { name: "Details for Fleet tracking app" });
    await user.click(opener);
    const sheet = screen.getByRole("dialog", { name: "Fleet tracking app" });
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe("My projects: the table's filters (UX-C-042)", () => {
  async function open() {
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "All my projects" });
    await waitFor(() => expect(within(table()).getAllByRole("row")[1]!.textContent).toContain("326.5 h"));
    return user;
  }
  async function pick(user: ReturnType<typeof userEvent.setup>, field: RegExp, option: RegExp) {
    screen.getByRole("button", { name: /^Filter/ }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: field })).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: option }));
    await user.keyboard("{Escape}{Escape}");
  }

  it("filters by status", async () => {
    render(<MyProjects api={api().api} today="2026-12-11" />);
    const user = await open();
    expect(projectsShown()).toHaveLength(4);
    await pick(user, /Status/, /Upcoming/);
    await waitFor(() => expect(projectsShown()).toEqual(["Next year's workNEXT"]));
    expect(screen.getByRole("button", { name: "Filter, 1 applied" })).toBeTruthy();
  });

  it("filters by client", async () => {
    render(<MyProjects api={api().api} today="2026-12-11" />);
    const user = await open();
    await pick(user, /Client/, /Orbis Freight/);
    await waitFor(() => expect(projectsShown()).toEqual(["Fleet tracking appBP-TRACK", "Next year's workNEXT"]));
  });

  it("filters by project manager when the hours name one", async () => {
    render(<MyProjects api={api().api} today="2026-12-11" />);
    const user = await open();
    await pick(user, /Project manager/, /Anitha Joseph/);
    await waitFor(() => expect(projectsShown()).toEqual(["Old workOLD"]));
  });

  it("offers no project manager filter when no manager is named", async () => {
    render(<MyProjects api={api({ hours: "bare" }).api} today="2026-12-11" />);
    const user = await open();
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    expect(await screen.findByRole("menuitem", { name: /Status/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Project manager/ })).toBeNull();
  });
});
