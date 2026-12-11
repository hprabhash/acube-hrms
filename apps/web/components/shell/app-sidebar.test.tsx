// The sidebar renders the permission-union menu with the current page marked,
// and is usable by keyboard (component spec §22; frontend standard §5).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ALL_ROUTES, buildMenu } from "@/features/shell/navigation";
import { axeViolations } from "@/test/axe";
import { AppSidebar, isActive } from "./app-sidebar";
import { initials } from "./user-menu";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
const signOut = vi.fn(async (_api: unknown) => true);
vi.mock("@/features/auth/auth-client", () => ({ signOut: (api: unknown) => signOut(api) }));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "system", setTheme: vi.fn() }),
}));

beforeEach(() => {
  pathname = "/";
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
});

const user = { name: "Divya Natarajan", email: "divya@ats.example" };
const grants = (codes: string[]) =>
  codes.map((code) => ({ code, scope: "all" as const, branchIds: [] }));
const renderSidebar = (codes: string[]) =>
  render(
    <SidebarProvider>
      <AppSidebar
        menu={buildMenu(grants(codes), ALL_ROUTES)}
        user={user}
        organization="ATS Technologies"
        csrfToken="csrf-1"
      />
    </SidebarProvider>,
  );

describe("AppSidebar", () => {
  it("shows the employee portal to everyone and admin sections only with their codes", () => {
    renderSidebar([]);
    const nav =
      screen.getByRole("navigation", { name: "Main" }) ?? document.body;
    expect(within(nav).getByRole("link", { name: "Dashboard" })).toBeTruthy();
    expect(within(nav).queryByText("People")).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Employees" })).toBeNull();
  });

  it("adds the sections a user's codes allow", () => {
    renderSidebar(["employees.directory.view", "audit.view"]);
    expect(
      screen.getByRole("link", { name: "Employees" }).getAttribute("href"),
    ).toBe("/hr/employees");
    expect(screen.getByRole("link", { name: "Audit log" })).toBeTruthy();
  });

  it("marks the current page, including its sub-pages", () => {
    pathname = "/hr/employees/0190a0a0-0000-7000-8000-000000000001";
    renderSidebar(["employees.directory.view"]);
    expect(
      screen
        .getByRole("link", { name: "Employees" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen
        .getByRole("link", { name: "Dashboard" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  it("reaches every item by keyboard", async () => {
    renderSidebar(["approvals.decide"]);
    const u = userEvent.setup();
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) {
      await u.tab();
      seen.push(document.activeElement?.textContent ?? "");
    }
    for (const label of [
      "Dashboard",
      "Timesheets",
      "My projects",
      "Holidays",
      "My profile",
      "My assets",
      "Approvals",
    ])
      expect(
        seen.some((t) => t.includes(label)),
        label,
      ).toBe(true);
  });

  it("has no accessibility violations", async () => {
    const { container } = renderSidebar([
      "employees.directory.view",
      "organization.settings.view",
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("sign-out", () => {
  it("signs out from the user menu and goes to sign-in", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    try {
      renderSidebar([]);
      const u = userEvent.setup();
      await u.click(screen.getByRole("button", { name: /Divya Natarajan/ }));
      await u.click(await screen.findByRole("menuitem", { name: "Sign out" }));
      expect(signOut).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/sign-in"));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("failed sign-out", () => {
  it("stays signed in and says so when the API did not sign out", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    signOut.mockResolvedValueOnce(false);
    try {
      renderSidebar([]);
      const u = userEvent.setup();
      await u.click(screen.getByRole("button", { name: /Divya Natarajan/ }));
      await u.click(await screen.findByRole("menuitem", { name: "Sign out" }));
      expect(await screen.findByRole("menuitem", { name: "Couldn't sign out. Try again" })).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("isActive", () => {
  it("matches the dashboard exactly and other items by prefix", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/holidays", "/")).toBe(false);
    expect(isActive("/hr/employees/x", "/hr/employees")).toBe(true);
    expect(isActive("/hr/employeesx", "/hr/employees")).toBe(false);
  });
});

describe("initials", () => {
  it("uses the first and last names", () => {
    expect(initials("Divya Natarajan")).toBe("DN");
    expect(initials("  Karthik  Raman Iyer ")).toBe("KI");
    expect(initials("Prabhash")).toBe("P");
    expect(initials("அருண் குமார்")).toBe("அக");
    expect(initials("")).toBe("?");
  });
});
