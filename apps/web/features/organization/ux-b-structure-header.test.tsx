// UX-B-024, UX-B-025 (Organisation.dc.html L1016-1018, L2435, L2448-2449, L2510): the tabs carry
// live counts from the lists the panels already read, and the page header holds the one add action
// of the open tab.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { TabLink } from "@/components/app/kit";
import { StructurePage, type StructurePageTab } from "./structure-page";

const TABS: TabLink[] = [
  { id: "chart", label: "Org chart", icon: "users", href: "/organisation/structure?tab=chart" },
  { id: "branches", label: "Branches", icon: "org", href: "/organisation/structure?tab=branches" },
  { id: "departments", label: "Departments", icon: "grid", href: "/organisation/structure?tab=departments" },
  { id: "designations", label: "Designations & grades", icon: "sliders", href: "/organisation/structure?tab=designations" },
  { id: "lists", label: "Master data", icon: "layers", href: "/organisation/structure?tab=lists" },
];

function server(refuse: string[] = []) {
  let branches = [
    { id: "b1", code: "CHN", name: "Chennai head office", city: "Chennai", state: "Tamil Nadu", status: "active", version: '"11"' },
    { id: "b2", code: "BLR", name: "Bengaluru", city: "Bengaluru", state: "Karnataka", status: "inactive", version: '"12"' },
  ];
  const lists = [
    { key: "banks", group: "Payroll & banking", name: "Banks", description: "For salary accounts and the bank file", editable: true, values: 1, hidden: 0, fixedNote: null },
    { key: "employee_statuses", group: "People & HR", name: "Employee statuses", description: "Shown on profiles", editable: false, values: 1, hidden: 0, fixedNote: "Set by the system." },
  ];
  return routedApi((c) => {
    if (c.method === "GET" && refuse.includes(c.url)) return [403, { status: 403 }];
    if (c.method === "GET" && c.url === "/branches") return [200, { data: branches }];
    if (c.method === "POST" && c.url === "/branches") {
      const row = { id: "b3", status: "active", version: '"1"', city: "", state: "", ...(c.body as { code: string; name: string }) };
      branches = [...branches, row];
      return [201, row];
    }
    if (c.method === "GET" && c.url === "/departments") return [200, { data: [{ id: "d1", name: "Engineering", parentDepartmentId: null, status: "active", version: '"1"' }] }];
    if (c.method === "GET" && c.url === "/designations")
      return [200, { data: [{ id: "g1", name: "Engineer", status: "active", gradeId: null, version: '"2"' }, { id: "g2", name: "Lead", status: "active", gradeId: null, version: '"2"' }, { id: "g3", name: "Manager", status: "active", gradeId: null, version: '"2"' }] }];
    if (c.method === "GET" && c.url === "/grades") return [200, { data: [{ id: "gr1", code: "G1", name: "Associate", level: 1, status: "active", designations: [], people: 0, version: '"3"' }], ctcBand: { status: "payroll_only", note: "Pay data · set in Payroll settings" } }];
    if (c.method === "GET" && c.url === "/master-lists") return [200, { data: lists, routing: [] }];
    if (c.method === "GET" && c.url === "/master-lists/banks/values")
      return [200, { list: lists[0], data: [{ id: "v1", code: null, label: "Canara Bank", active: true, sortOrder: 0, usedBy: null, version: '"1"' }], suggested: null }];
    if (c.method === "GET" && c.url === "/master-lists/employee_statuses/values")
      return [200, { list: lists[1], data: [{ id: null, code: "probation", label: "Probation", active: true, sortOrder: 0, usedBy: null, version: null }], suggested: null }];
    if (c.method === "GET" && c.url === "/shifts") return [403, { status: 403 }];
    return [500];
  });
}

const page = (tab: StructurePageTab, over: Partial<Parameters<typeof StructurePage>[0]> = {}, a = server()) => ({
  a,
  ...render(<StructurePage api={a.api} tab={tab} tabs={TABS} canOpenProfiles={false} canManage canManageAll {...over} />),
});
const header = () => screen.getByRole("heading", { level: 1, name: "Organisation" }).closest<HTMLElement>('[class~="rounded-[14px]"]')!;
const tabText = () => within(screen.getByRole("navigation", { name: "Organisation sections" })).getAllByRole("link").map((l) => l.textContent);

describe("Organisation: live counts on the tabs (UX-B-024)", () => {
  it("counts branches, departments, designations and the master lists", async () => {
    const { container } = page("branches");
    // The master data count is the lists and the help desk routing, as the tab's own side list counts.
    await waitFor(() => expect(tabText()).toEqual(["Org chart", "Branches2", "Departments1", "Designations & grades3", "Master data3"]));
    expect(screen.getByRole("link", { name: /Branches/ }).getAttribute("aria-current")).toBe("page");
    await screen.findByRole("list", { name: "Branches" });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("leaves a tab without a chip when its list cannot be read", async () => {
    page("branches", {}, server(["/departments", "/master-lists"]));
    await waitFor(() => expect(tabText()).toEqual(["Org chart", "Branches2", "Departments", "Designations & grades3", "Master data"]));
  });

  it("recounts after a record is added", async () => {
    const user = userEvent.setup();
    page("branches");
    await waitFor(() => expect(tabText()).toContain("Branches2"));
    await user.click(await within(header()).findByRole("button", { name: "Add branch" }));
    const dialog = screen.getByRole("dialog", { name: "Add branch" });
    await user.type(within(dialog).getByLabelText("Code"), "MDU");
    await user.type(within(dialog).getByLabelText("Name"), "Madurai");
    await user.click(within(dialog).getByRole("button", { name: "Add branch" }));
    await waitFor(() => expect(tabText()).toContain("Branches3"));
  });
});

describe("Organisation: one header action for the open tab (UX-B-025)", () => {
  it("puts Add branch in the header, and no count line or second button in the panel", async () => {
    page("branches");
    await screen.findByRole("list", { name: "Branches" });
    const add = await within(header()).findByRole("button", { name: "Add branch" });
    expect(add.className).toMatch(/bg-ac-primary\b/);
    expect(screen.getAllByRole("button", { name: "Add branch" })).toHaveLength(1);
    expect(screen.queryByText("2 branches")).toBeNull();
  });

  it("shows no action to someone who cannot manage the structure", async () => {
    page("branches", { canManage: false, canManageAll: false });
    await screen.findByRole("list", { name: "Branches" });
    expect(screen.queryByRole("button", { name: /^Add / })).toBeNull();
  });

  it("changes with the tab: Add department", async () => {
    const user = userEvent.setup();
    page("departments");
    const add = await within(header()).findByRole("button", { name: "Add department" });
    expect(within(header()).getAllByRole("button")).toHaveLength(1);
    await user.click(add);
    expect(screen.getByRole("dialog", { name: "Add department" })).toBeTruthy();
  });

  it("changes with the tab: Add designation, while Add grade stays with the grades", async () => {
    page("designations");
    expect(await within(header()).findByRole("button", { name: "Add designation" })).toBeTruthy();
    const grade = await screen.findByRole("button", { name: "Add grade" });
    expect(header().contains(grade)).toBe(false);
    expect(within(header()).getAllByRole("button")).toHaveLength(1);
  });

  it("changes with the tab: Add value moves to the open list's new value field", async () => {
    const user = userEvent.setup();
    page("lists");
    await user.click(await within(header()).findByRole("button", { name: "Add value" }));
    expect(document.activeElement).toBe(screen.getByLabelText("New value"));
    // A list the system sets takes no value, so the header offers none.
    await user.click(screen.getByRole("button", { name: /Employee statuses/ }));
    await screen.findByText("Set by the system.");
    expect(within(header()).queryByRole("button", { name: "Add value" })).toBeNull();
  });

  it("offers no action on the org chart", async () => {
    page("chart");
    await waitFor(() => expect(tabText()).toContain("Branches2"));
    expect(within(header()).queryByRole("button")).toBeNull();
  });
});
