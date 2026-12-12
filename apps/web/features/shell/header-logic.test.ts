// The top bar's pure rules (design export 2026-12-12, Main.dc.html header):
// breadcrumbs from the menu, the one quick action a user's codes allow, and the
// search palette's matching. The menu is a convenience; the API checks every call.
import { describe, expect, it } from "vitest";
import { ALL_ROUTES, buildMenu } from "./navigation";
import { crumbsFor, paletteItems, quickActionFor } from "./header-logic";

const grants = (codes: string[]) =>
  codes.map((code) => ({ code, scope: "all" as const, branchIds: [] }));
const menuOf = (codes: string[]) => buildMenu(grants(codes), ALL_ROUTES);

describe("crumbsFor", () => {
  it("puts the dashboard under Home", () => {
    expect(crumbsFor(menuOf([]), "/", "Dashboard")).toEqual([
      { label: "Home", href: "/", icon: { home: true } },
      { label: "Dashboard", icon: { item: "LayoutDashboard" } },
    ]);
  });

  it("puts a menu page under its section", () => {
    expect(
      crumbsFor(menuOf(["employees.directory.view"]), "/hr/employees", "Employees"),
    ).toEqual([
      { label: "People", icon: { section: "people" } },
      { label: "Employees", icon: { item: "Users" } },
    ]);
  });

  it("links the section's page when a sub-page is open", () => {
    expect(
      crumbsFor(
        menuOf(["employees.directory.view"]),
        "/hr/employees/0190a0a0-0000-7000-8000-000000000001",
        "Chitra C",
      ),
    ).toEqual([
      { label: "People", icon: { section: "people" } },
      { label: "Employees", href: "/hr/employees", icon: { item: "Users" } },
      { label: "Chitra C" },
    ]);
  });

  it("falls back to Home for a page outside the menu", () => {
    expect(crumbsFor(menuOf([]), "/notifications", "Notifications")).toEqual([
      { label: "Home", href: "/", icon: { home: true } },
      { label: "Notifications" },
    ]);
  });

  it("prefers the longest matching item", () => {
    expect(
      crumbsFor(
        menuOf(["assets.view"]),
        "/assets/requests",
        "Asset requests",
      ),
    ).toEqual([
      { label: "Operations", icon: { section: "operations" } },
      { label: "Asset requests", icon: { item: "RefreshCw" } },
    ]);
  });
});

describe("quickActionFor", () => {
  it("offers Apply leave to an employee with a record", () => {
    expect(quickActionFor(new Set(), true)).toEqual({
      id: "apply-leave",
      label: "Apply leave",
      href: "/leave?apply=1",
    });
  });

  it("offers nothing to a user without an employee record or codes", () => {
    expect(quickActionFor(new Set(), false)).toBeNull();
  });

  it("offers approvals to a manager", () => {
    expect(quickActionFor(new Set(["approvals.decide"]), true)).toEqual({
      id: "review-approvals",
      label: "Review approvals",
      href: "/team/approvals",
    });
  });

  it("offers adding an employee to HR, only with the manage code", () => {
    expect(
      quickActionFor(new Set(["employees.records.manage", "employees.directory.view", "approvals.decide"]), true),
    ).toEqual({ id: "add-employee", label: "Add employee", href: "/hr/employees?new=1" });
    expect(quickActionFor(new Set(["employees.directory.view"]), false)).toBeNull();
    expect(quickActionFor(new Set(["employees.records.manage"]), false)).toBeNull();
  });
});

describe("paletteItems", () => {
  const menu = menuOf(["employees.directory.view"]);

  it("lists every page of the menu and the actions with no query", () => {
    const items = paletteItems(menu, "");
    expect(items.filter((i) => i.group === "Pages").map((i) => i.label)).toContain(
      "Employees",
    );
    expect(items.some((i) => i.group === "Actions")).toBe(true);
  });

  it("never lists a page the menu does not have", () => {
    expect(paletteItems(menu, "audit")).toEqual([]);
  });

  it("matches the label and the section, ignoring case", () => {
    expect(paletteItems(menu, "PEOPLE").map((i) => i.label)).toEqual(["Employees"]);
    expect(paletteItems(menu, "holi").map((i) => i.label)).toEqual(["Holidays"]);
  });

  it("finds the theme and sidebar actions", () => {
    expect(paletteItems(menu, "theme").map((i) => i.id)).toEqual(["toggle-theme"]);
    expect(paletteItems(menu, "sidebar").map((i) => i.id)).toEqual(["toggle-sidebar"]);
  });
});
