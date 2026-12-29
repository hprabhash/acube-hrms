// The sidebar renders the permission-union menu with the current page marked,
// and is usable by keyboard (component spec §22; frontend standard §5).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ALL_ROUTES, buildMenu } from "@/features/shell/navigation";
import { axeViolations } from "@/test/axe";
import { AppSidebar, isActive } from "./app-sidebar";
import { avatarColour, initials } from "./account-menu";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));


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


const grants = (codes: string[]) =>
  codes.map((code) => ({ code, scope: "all" as const, branchIds: [] }));
const renderSidebar = (codes: string[]) =>
  render(
    <SidebarProvider>
      <AppSidebar
        menu={buildMenu(grants(codes), ALL_ROUTES)}
        organization="ATS Technologies"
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
    // One tab per item: My records gained Payroll (IMP-081), Loans & gratuity (IMP-109),
    // Reimbursements (IMP-113), Announcements (IMP-116) and Policies (IMP-177), and Support & growth's
    // Help desk (IMP-118) and Appraisals (IMP-183) come before Team, so Approvals is the 17th stop.
    for (let i = 0; i < 17; i++) {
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
      "Policies",
      "Help desk",
      "Appraisals",
      "Approvals",
    ])
      expect(
        seen.some((t) => t.includes(label)),
        label,
      ).toBe(true);
  });

  it("shows the unread announcements on the reader's item, in its name too (IMP-116)", async () => {
    const { container, rerender } = render(
      <SidebarProvider>
        <AppSidebar menu={buildMenu(grants(["announcements.manage"]), ALL_ROUTES)} organization="ATS Technologies" counts={{ announcements: 3 }} />
      </SidebarProvider>,
    );
    // Browsers name it "Announcements 3 unread" (e2e/announcements-pages.spec.ts); jsdom drops the space.
    const reader = screen.getByRole("link", { name: /^Announcements ?3 unread$/ });
    expect(reader.getAttribute("href")).toBe("/announcements");
    expect(within(reader).getByText("3").getAttribute("aria-hidden")).toBe("true");
    // HR's item has no count.
    expect(screen.getByRole("link", { name: "Announcements" }).getAttribute("href")).toBe("/hr/announcements");
    expect(await axeViolations(container)).toEqual([]);
    rerender(
      <SidebarProvider>
        <AppSidebar menu={buildMenu(grants([]), ALL_ROUTES)} organization="ATS Technologies" counts={{ announcements: 0 }} />
      </SidebarProvider>,
    );
    expect(screen.getByRole("link", { name: "Announcements" }).getAttribute("href")).toBe("/announcements");
  });

  // UX-A-009 (Main.dc.html L81, L96): collapsed, a 7px dot stands in for the count badge.
  it("shows a decorative dot for a count when collapsed, the count still in the link's name", async () => {
    const { container } = render(
      <SidebarProvider defaultOpen={false}>
        <AppSidebar menu={buildMenu(grants([]), ALL_ROUTES)} organization="ATS Technologies" counts={{ announcements: 2 }} />
      </SidebarProvider>,
    );
    expect(container.querySelector('[data-collapsible="icon"]')).not.toBeNull();
    const reader = screen.getByRole("link", { name: /^Announcements ?2 unread$/ });
    const dot = reader.querySelector("[data-nav-dot]")!;
    expect(dot).not.toBeNull();
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    expect(dot.textContent).toBe("");
    // Only the counted item has a dot.
    expect(container.querySelectorAll("[data-nav-dot]")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Dashboard" }).querySelector("[data-nav-dot]")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("draws no dot without a count", () => {
    render(
      <SidebarProvider defaultOpen={false}>
        <AppSidebar menu={buildMenu(grants([]), ALL_ROUTES)} organization="ATS Technologies" counts={{ announcements: 0 }} />
      </SidebarProvider>,
    );
    expect(document.querySelector("[data-nav-dot]")).toBeNull();
    expect(screen.getByRole("link", { name: "Announcements" })).toBeTruthy();
  });

  // UX-A-010 (Main.dc.html L872-873): the brand wordmark, not live text; the link keeps its name.
  it("draws the wordmark from the brand artwork, the home link keeping its name", () => {
    renderSidebar([]);
    // jsdom applies no theme CSS, so both theme marks' alt texts are in the name here.
    const home = screen.getByRole("link", { name: /^ACUBE home/ });
    expect(home.getAttribute("href")).toBe("/");
    const mark = home.querySelector('svg[viewBox="52 7.4 140 30.2"]');
    expect(mark).not.toBeNull();
    expect(mark!.getAttribute("aria-hidden")).toBe("true");
    expect(home.textContent).toContain("EMPLOYEE PORTAL");
    expect(home.textContent).not.toContain("ACUBE");
  });

  it("names the company in the footer, with nothing to switch", () => {
    renderSidebar([]);
    expect(screen.getByText("ATS Technologies")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /ATS Technologies/ })).toBeNull();
  });

  it("has no accessibility violations", async () => {
    const { container } = renderSidebar([
      "employees.directory.view",
      "organization.settings.view",
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("isActive", () => {
  it("matches the dashboard exactly and other items by prefix", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/holidays", "/")).toBe(false);
    expect(isActive("/hr/employees/x", "/hr/employees")).toBe(true);
    expect(isActive("/hr/employeesx", "/hr/employees")).toBe(false);
  });

  it("marks only the longest matching link when one menu link sits under another", () => {
    const hrefs = ["/", "/payroll", "/payroll/salary", "/payroll/settings"];
    expect(isActive("/payroll/salary", "/payroll", hrefs)).toBe(false);
    expect(isActive("/payroll/salary", "/payroll/salary", hrefs)).toBe(true);
    expect(isActive("/payroll/runs/7", "/payroll", hrefs)).toBe(true);
    expect(isActive("/payroll/settings", "/payroll/salary", hrefs)).toBe(false);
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

describe("avatarColour", () => {
  it("follows the design's name hash, so a person keeps one colour", () => {
    // Main.dc.html person("Divya Natarajan") picks AV[h % 8] with h = (h*31 + code) % 997.
    let h = 0;
    for (const ch of "Divya Natarajan") h = (h * 31 + ch.charCodeAt(0)) % 997;
    const design = ["#3766A2", "#23436E", "#355D92", "#264B7C", "#4C81C7", "#424245", "#203C60", "#646467"][h % 8];
    expect(avatarColour("Divya Natarajan")).toBe(design === "#4C81C7" ? "#3F72B5" : design);
    expect(avatarColour("Divya Natarajan")).toBe(avatarColour("Divya Natarajan"));
  });
});