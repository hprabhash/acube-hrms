// Organisation › Org chart (ORG-007; Organisation.dc.html L1020-1075): the root card, the first
// level with team chips, the second level with each manager's team behind a toggle, the chart
// controls (move, zoom, fit, expand and collapse) and the keyboard. Against the fake API.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { OrgChart } from "./org-chart";

const ref = (id: string, name: string) => ({ id, name });
const person = (id: string, name: string, title: string, dept: string, manager: string | null, status = "active") => ({
  id,
  employeeCode: `ATS-${id}`,
  firstName: name.split(" ")[0],
  lastName: name.split(" ").slice(1).join(" ") || "X",
  preferredName: null,
  displayName: name,
  workEmail: null,
  status,
  position: {
    branch: ref("b1", "Chennai HQ"),
    department: ref(`d-${dept}`, dept),
    designation: ref(`t-${title}`, title),
    reportingManager: manager ? { id: manager, displayName: "" } : null,
  },
});
const PEOPLE = [
  person("1", "Lakshmi Narayanan", "Chief Executive Officer", "Leadership", null),
  person("2", "Karthik Raman", "Head of Engineering", "Engineering", "1"),
  person("3", "Priya Venkatesh", "HR Manager", "People", "1"),
  person("4", "Divya Natarajan", "Engineering Manager", "Engineering", "2"),
  person("5", "Arjun Mehta", "Software Engineer", "Engineering", "4"),
  person("6", "Rohan Das", "QA Engineer", "Engineering", "4"),
  person("7", "Joiner Not Yet", "Engineer", "Engineering", "4", "onboarding"),
];

function fake(over: (c: Call) => Reply | undefined = () => undefined, people = PEOPLE) {
  return routedApi((c) => {
    const r = over(c);
    if (r) return r;
    if (c.url === "/employees") return [200, { data: people, page: { limit: 100, nextCursor: null } }];
    return [404, { status: 404 }];
  });
}
const chart = () => screen.getByRole("application", { name: /Organisation chart/ });

describe("OrgChart", () => {
  it("draws the root, the first level with team chips and the second level's toggles", async () => {
    const { container } = render(<OrgChart api={fake().api} canOpenProfiles />);
    await screen.findByText("Lakshmi Narayanan");
    expect(screen.getByText("Chief Executive Officer · Leadership")).toBeTruthy();
    expect(screen.getByText("Karthik Raman")).toBeTruthy();
    expect(screen.getByText("Head of Engineering")).toBeTruthy();
    expect(screen.getAllByText("Engineering").length).toBeGreaterThan(0);
    const toggle = screen.getByRole("button", { name: "Show the team of Divya Natarajan" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Arjun Mehta")).toBeNull();
    // Joiners before their first day are not in the structure.
    expect(screen.queryByText("Joiner Not Yet")).toBeNull();
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Arjun Mehta")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Arjun Mehta/ }).getAttribute("href")).toBe("/hr/employees/5");
    expect(screen.getByText("Reporting structure")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("expands and collapses every team from the toolbar", async () => {
    render(<OrgChart api={fake().api} canOpenProfiles />);
    await screen.findByText("Lakshmi Narayanan");
    const bar = screen.getByRole("toolbar", { name: "Chart controls" });
    await userEvent.click(within(bar).getByRole("button", { name: "Expand all teams" }));
    expect(screen.getByText("Rohan Das")).toBeTruthy();
    await userEvent.click(within(bar).getByRole("button", { name: "Collapse all teams" }));
    expect(screen.queryByText("Rohan Das")).toBeNull();
  });

  it("zooms in steps from the toolbar and the keyboard, within 20% to 150%", async () => {
    render(<OrgChart api={fake().api} canOpenProfiles />);
    await screen.findByText("Lakshmi Narayanan");
    const bar = screen.getByRole("toolbar", { name: "Chart controls" });
    await userEvent.click(within(bar).getByRole("button", { name: "Zoom in" }));
    expect(within(bar).getByRole("button", { name: "Zoom 110%. Reset to 100%" })).toBeTruthy();
    chart().focus();
    for (let i = 0; i < 12; i++) await userEvent.keyboard("-");
    expect(within(bar).getByRole("button", { name: "Zoom 20%. Reset to 100%" })).toBeTruthy();
    expect((within(bar).getByRole("button", { name: "Zoom out" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.keyboard("0");
    expect(within(bar).getByRole("button", { name: "Zoom 100%. Reset to 100%" })).toBeTruthy();
  });

  it("pans with the arrow keys and the move buttons, and re-centres", async () => {
    render(<OrgChart api={fake().api} canOpenProfiles />);
    await screen.findByText("Lakshmi Narayanan");
    const layer = screen.getByTestId("org-chart-layer");
    const before = layer.style.transform;
    chart().focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(layer.style.transform).not.toBe(before);
    await userEvent.click(screen.getByRole("button", { name: "Re-centre" }));
    expect(layer.style.transform).toBe(before);
    await userEvent.click(screen.getByRole("button", { name: "Move up" }));
    expect(layer.style.transform).not.toBe(before);
  });

  it("shows names without links to someone who may not open profiles", async () => {
    render(<OrgChart api={fake().api} canOpenProfiles={false} />);
    await screen.findByText("Lakshmi Narayanan");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("reads every page of the directory", async () => {
    const { api, calls } = fake((c) =>
      c.url === "/employees" && !c.search.includes("cursor=")
        ? [200, { data: PEOPLE.slice(0, 3), page: { limit: 100, nextCursor: "next-1" } }]
        : c.url === "/employees"
          ? [200, { data: PEOPLE.slice(3), page: { limit: 100, nextCursor: null } }]
          : undefined,
    );
    render(<OrgChart api={api} canOpenProfiles />);
    await screen.findByRole("button", { name: "Show the team of Divya Natarajan" });
    expect(calls.filter((c) => c.url === "/employees")).toHaveLength(2);
  });

  it("reads past a hundred pages, however long the directory (Codex, IMP-139)", async () => {
    const { api, calls } = fake((c) => {
      if (c.url !== "/employees") return undefined;
      const n = Number(new URLSearchParams(c.search).get("cursor") ?? "0");
      return [200, { data: n === 0 ? PEOPLE : [], page: { limit: 100, nextCursor: n < 120 ? String(n + 1) : null } }];
    });
    render(<OrgChart api={api} canOpenProfiles />);
    await screen.findByText("Lakshmi Narayanan", undefined, { timeout: 10_000 });
    expect(calls.filter((c) => c.url === "/employees")).toHaveLength(121);
  });

  it("has empty and error states", async () => {
    const empty = render(<OrgChart api={fake(undefined, []).api} canOpenProfiles />);
    expect(await screen.findByText("No reporting structure yet")).toBeTruthy();
    empty.unmount();
    render(<OrgChart api={fake(() => [500]).api} canOpenProfiles />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    await act(async () => {});
  });
});
