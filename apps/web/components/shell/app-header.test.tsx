// The top bar of the 2026-12-12 design export (Main.dc.html header; IMP-075):
// breadcrumbs, the search palette (Ctrl K), one quick action, the theme switch,
// the notification bell and the account menu on the avatar.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ALL_ROUTES, buildMenu } from "@/features/shell/navigation";
import { axeViolations } from "@/test/axe";
import { AppHeader } from "./app-header";
import { ShellProvider, type ShellValue } from "./shell-context";

let pathname = "/";
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
}));
const setTheme = vi.fn();
let resolvedTheme = "light";
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "system", resolvedTheme, setTheme }),
}));
const signOut = vi.fn(async (_api: unknown) => true);
vi.mock("@/features/auth/auth-client", () => ({ signOut: (api: unknown) => signOut(api) }));
const listEmployees = vi.fn();
vi.mock("@/features/employees/employees-client", () => ({
  listEmployees: (...a: unknown[]) => listEmployees(...a),
}));
vi.mock("@/features/activity/screens", () => ({
  HeaderBell: () => <a href="/notifications">Notifications</a>,
}));

beforeEach(() => {
  pathname = "/";
  resolvedTheme = "light";
  push.mockReset();
  setTheme.mockReset();
  signOut.mockClear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }),
  });
});

const grants = (codes: string[]) => codes.map((code) => ({ code, scope: "all" as const, branchIds: [] }));
function shell(codes: string[] = [], hasEmployee = true): ShellValue {
  return {
    user: { name: "Divya Natarajan", email: "divya@ats.example" },
    organization: "ATS Technologies",
    csrfToken: "csrf-1",
    menu: buildMenu(grants(codes), ALL_ROUTES),
    codes,
    hasEmployee,
  };
}
const renderHeader = (title = "Dashboard", value = shell()) =>
  render(
    <SidebarProvider>
      <ShellProvider value={value}>
        <AppHeader title={title} />
      </ShellProvider>
    </SidebarProvider>,
  );

describe("AppHeader", () => {
  it("shows where the user is as breadcrumbs", () => {
    renderHeader();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
    expect(within(crumbs).getByText("Dashboard").closest("[aria-current]")?.getAttribute("aria-current")).toBe("page");
  });

  it("names the section of a menu page", () => {
    pathname = "/hr/employees";
    renderHeader("Employees", shell(["employees.directory.view"]));
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByText("People")).toBeTruthy();
    expect(within(crumbs).queryByRole("link", { name: "People" })).toBeNull();
  });

  it("offers the quick action the user's codes allow", () => {
    renderHeader();
    expect(screen.getByRole("link", { name: "Apply leave" }).getAttribute("href")).toBe("/leave?apply=1");
  });

  it("asks the open page by event when the quick action targets it", async () => {
    pathname = "/leave";
    const heard = vi.fn();
    const listener = (e: Event) => heard((e as CustomEvent).detail);
    window.addEventListener("acube:quick-action", listener);
    try {
      renderHeader("Leave");
      await userEvent.setup().click(screen.getByRole("link", { name: "Apply leave" }));
      expect(heard).toHaveBeenCalledWith("apply-leave");
    } finally {
      window.removeEventListener("acube:quick-action", listener);
    }
  });

  it("has no quick action for a user with nothing to do", () => {
    renderHeader("Dashboard", shell([], false));
    expect(screen.queryByRole("link", { name: "Apply leave" })).toBeNull();
  });

  it("switches the theme", async () => {
    renderHeader();
    await userEvent.setup().click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("switches the theme with Ctrl Shift L", async () => {
    resolvedTheme = "dark";
    renderHeader();
    await userEvent.setup().keyboard("{Control>}{Shift>}L{/Shift}{/Control}");
    expect(setTheme).toHaveBeenCalledWith("light");
  });
});

describe("search palette", () => {
  it("opens from the search button and goes to the chosen page", async () => {
    const u = userEvent.setup();
    renderHeader("Dashboard", shell(["employees.directory.view"]));
    await u.click(screen.getByRole("button", { name: "Search people, pages and actions" }));
    const dialog = screen.getByRole("dialog", { name: "Search people, pages and actions" });
    const box = within(dialog).getByRole("combobox", { name: "Search people, pages and actions" });
    await u.type(box, "employ");
    const options = within(dialog).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining("Employees")]);
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    await u.keyboard("{Enter}");
    expect(push).toHaveBeenCalledWith("/hr/employees");
  });

  it("opens with Ctrl K and moves with the arrow keys", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.keyboard("{Control>}k{/Control}");
    const dialog = screen.getByRole("dialog", { name: "Search pages and actions" });
    const box = within(dialog).getByRole("combobox");
    await u.keyboard("{ArrowDown}");
    const options = within(dialog).getAllByRole("option");
    expect(options[1]!.getAttribute("aria-selected")).toBe("true");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
  });

  it("does not open over another dialog", async () => {
    const u = userEvent.setup();
    renderHeader();
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    other.setAttribute("data-state", "open");
    document.body.append(other);
    try {
      await u.keyboard("{Control>}k{/Control}");
      expect(screen.queryByRole("dialog", { name: "Search pages and actions" })).toBeNull();
    } finally {
      other.remove();
    }
  });

  it("says so when nothing matches", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.keyboard("{Control>}k{/Control}");
    // "payroll" was the unmatched word until the Payroll page joined the menu (IMP-081).
    await u.type(screen.getByRole("combobox"), "zebra crossing");
    expect(screen.getByRole("status").textContent).toMatch(/No pages or actions match/);
  });

  it("finds people for a user who may see the directory", async () => {
    listEmployees.mockResolvedValue({
      kind: "ok",
      data: {
        data: [
          {
            id: "e-1",
            employeeCode: "ATS-000003",
            displayName: "Chitra C",
            position: { designation: { name: "QA Engineer" }, branch: { name: "Chennai" } },
          },
        ],
      },
    });
    const u = userEvent.setup();
    renderHeader("Dashboard", shell(["employees.directory.view"]));
    await u.keyboard("{Control>}k{/Control}");
    await u.type(screen.getByRole("combobox"), "chit");
    const option = await screen.findByRole("option", { name: /Chitra C/ });
    expect(option.textContent).toContain("ATS-000003 · QA Engineer · Chennai");
    expect(listEmployees).toHaveBeenLastCalledWith(expect.anything(), { q: "chit", limit: 5, status: "active" });
    await u.click(option);
    expect(push).toHaveBeenCalledWith("/hr/employees/e-1");
  });

  it("never asks the directory for a user who may not see it", async () => {
    listEmployees.mockClear();
    const u = userEvent.setup();
    renderHeader();
    await u.keyboard("{Control>}k{/Control}");
    await u.type(screen.getByRole("combobox"), "chitra");
    await new Promise((r) => setTimeout(r, 300));
    expect(listEmployees).not.toHaveBeenCalled();
  });

  it("runs an action", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.keyboard("{Control>}k{/Control}");
    await u.type(screen.getByRole("combobox"), "theme");
    await u.keyboard("{Enter}");
    expect(setTheme).toHaveBeenCalledWith("dark");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("palette group headers", () => {
  // UX-A-014 (Main.dc.html L1248): sentence-case 12px/500 headers naming each group, in the
  // export's order, the first without a divider.
  it("labels each group in sentence case, in the export's order", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.keyboard("{Control>}k{/Control}");
    await u.type(screen.getByRole("combobox"), "e");
    const dialog = await screen.findByRole("dialog");
    const groups = within(dialog).getAllByRole("group");
    expect(groups.map((g) => g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent)).toEqual(["Pages", "Actions"]);
    const heads = dialog.querySelectorAll("[data-palette-group]");
    expect([...heads].map((h) => h.textContent)).toEqual(["Pages", "Actions"]);
    for (const h of heads) {
      expect(h.className).toContain("text-[12px]");
      expect(h.className).toContain("font-medium");
      expect(h.className).not.toContain("uppercase");
    }
    expect(heads[0]!.className).not.toContain("border-t");
    expect(heads[1]!.className).toContain("border-t");
    // Each group is named by its header.
    expect(within(dialog).getByRole("group", { name: "Pages" })).toBeTruthy();
    expect(within(dialog).getByRole("group", { name: "Actions" })).toBeTruthy();
  });
});

describe("keyboard shortcuts", () => {
  it("lists the shortcuts, from the account menu and with Ctrl /", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    await u.click(screen.getByRole("menuitem", { name: /Keyboard shortcuts/ }));
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    // UX-A-016: the export's labels (Main.dc.html L1227-1233).
    for (const what of ["Search and commands", "Collapse or expand sidebar", "Switch light or dark theme", "Move through results", "Open selected", "Close dialog, menu or drawer"])
      expect(within(dialog).getByText(what)).toBeTruthy();
    // The symbols are read as keys, and the Mac note stays for assistive technology.
    expect(within(dialog).getByLabelText("Ctrl Shift L")).toBeTruthy();
    expect(within(dialog).getByLabelText("Enter")).toBeTruthy();
    expect(within(dialog).getByText("On a Mac, use Cmd in place of Ctrl.").className).toContain("sr-only");
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await u.keyboard("{Control>}/{/Control}");
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
  });
});

describe("account menu", () => {
  // Z-51a (KL-36; Main.dc.html): "Help & support" sits above Sign out and opens the help desk.
  it("offers Help & support, opening the help desk", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent);
    expect(items.indexOf("Help & support")).toBe(items.length - 2);
    expect(screen.getByRole("menuitem", { name: "Help & support" }).getAttribute("href")).toBe("/helpdesk");
  });

  // Z-92f (D-48): the company's Privacy and Acceptable use pages, just above Help & support.
  it("offers the Privacy and Acceptable use pages", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent);
    expect(items.slice(-4, -2)).toEqual(["Privacy", "Acceptable use"]);
    expect(screen.getByRole("menuitem", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("menuitem", { name: "Acceptable use" }).getAttribute("href")).toBe("/acceptable-use");
  });

  it("lives on the avatar and signs out", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    try {
      const u = userEvent.setup();
      renderHeader();
      await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
      expect(screen.getByRole("menuitem", { name: "My profile" })).toBeTruthy();
      expect(screen.getByRole("menuitemradio", { name: "System" })).toBeTruthy();
      await u.click(screen.getByRole("menuitem", { name: "Sign out" }));
      expect(signOut).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/sign-in"));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // UX-A-011 (Main.dc.html L1000-1009): one "Appearance" row with three icon-only choices.
  it("offers the appearance as one named group of three choices, the current one checked", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    const group = screen.getByRole("group", { name: "Appearance" });
    const choices = within(group).getAllByRole("menuitemradio");
    expect(choices.map((c) => c.getAttribute("aria-label"))).toEqual(["Light", "Dark", "System"]);
    for (const c of choices) expect(c.textContent).toBe(""); // icon-only: the name is the aria-label
    // next-themes reports "system" (the mock): System is checked, the others are not.
    expect(within(group).getByRole("menuitemradio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
    expect(within(group).getByRole("menuitemradio", { name: "Light" }).getAttribute("aria-checked")).toBe("false");
    expect(within(group).getByRole("menuitemradio", { name: "Dark" }).getAttribute("aria-checked")).toBe("false");
    await u.click(within(group).getByRole("menuitemradio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
    // The old three-row "Theme" section is gone.
    expect(screen.queryByText("Theme")).toBeNull();
  });

  it("chooses an appearance by keyboard", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    screen.getByRole("menuitemradio", { name: "Light" }).focus();
    await u.keyboard("{Enter}");
    expect(setTheme).toHaveBeenCalledWith("light");
  });

  // UX-A-013 (Main.dc.html L1013): Sign out is in the error colour, its icon too.
  it("shows Sign out in the error tone", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    const item = screen.getByRole("menuitem", { name: "Sign out" });
    expect(item.className).toContain("text-ac-error");
    const icon = item.querySelector("svg")!;
    expect(icon.getAttribute("class")).toContain("text-current");
    expect(icon.getAttribute("class")).not.toContain("text-ac-muted");
    // Help & support keeps the muted icon of the other items.
    expect(screen.getByRole("menuitem", { name: "Help & support" }).className).not.toContain("text-ac-error");
  });

  // UX-A-012 (Main.dc.html L979-988): the menu's header shows the name, the email and the avatar.
  it("heads the menu with the user's name, email and avatar", async () => {
    const u = userEvent.setup();
    renderHeader();
    await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Divya Natarajan")).toBeTruthy();
    expect(within(menu).getByText("divya@ats.example")).toBeTruthy();
    const avatar = within(menu).getByText("DN");
    expect(avatar.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it("stays signed in and says so when the API did not sign out", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    signOut.mockResolvedValueOnce(false);
    try {
      const u = userEvent.setup();
      renderHeader();
      await u.click(screen.getByRole("button", { name: "Account menu: Divya Natarajan" }));
      await u.click(screen.getByRole("menuitem", { name: "Sign out" }));
      expect(await screen.findByRole("menuitem", { name: "Couldn't sign out. Try again" })).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("has no accessibility violations", async () => {
  const { container } = renderHeader("Employees", shell(["employees.directory.view", "employees.records.manage"]));
  expect(await axeViolations(container)).toEqual([]);
});
