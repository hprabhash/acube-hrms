// The shared tabs and page header card (refinement R2, R4): every link tab carries the design's icon
// (15px, stroke 1.8) before its label, a count chip when given, the current tab is marked for
// assistive technology and gets the drawn underline; the page header is one card that can hold the
// page's tabs along its bottom edge.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { act, fireEvent } from "@testing-library/react";
import { IconTip, PageHeader, TabLinks, tabClass } from "@/components/app/kit";
import { TAB_ICONS } from "@/components/app/tab-icons";
import { SETTINGS_TABS, INTEGRATIONS_TABS } from "@/features/notifications/settings-tabs";
import { LEAVE_POLICY_TABS } from "@/features/leave/leave-policy-tabs";
import { APPRAISAL_TABS } from "@/features/appraisals/appraisals-client";

describe("TabLinks", () => {
  const tabs = [
    { id: "a", label: "Payslips", href: "/a", icon: "file" as const, count: 8 },
    { id: "b", label: "Declaration", href: "/b", icon: "receipt" as const },
  ];

  it("draws each tab's icon at the design's size and stroke, hidden from assistive technology", () => {
    render(<TabLinks label="My payroll" tabs={tabs} current="a" />);
    for (const link of within(screen.getByRole("navigation", { name: "My payroll" })).getAllByRole("link")) {
      const svg = link.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.getAttribute("class")).toContain("size-[15px]");
      expect(svg?.getAttribute("stroke-width")).toBe("1.8");
    }
  });

  it("marks the current tab and shows a count chip", () => {
    render(<TabLinks label="My payroll" tabs={tabs} current="a" />);
    const current = screen.getByRole("link", { name: /^Payslips\s*8$/ });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Declaration" }).hasAttribute("aria-current")).toBe(false);
    expect(within(current).getByText("8").className).toContain("rounded-[9px]");
  });

  it("draws the underline only under the current tab", () => {
    expect(tabClass(true)).toContain("after:scale-x-100");
    expect(tabClass(false)).toContain("after:scale-x-0");
    expect(tabClass(true)).toContain("h-[46px]");
  });

  it("names a known icon for every tab of the shared tab lists", () => {
    for (const t of [...SETTINGS_TABS, ...INTEGRATIONS_TABS, ...LEAVE_POLICY_TABS, ...APPRAISAL_TABS]) {
      expect(TAB_ICONS[t.icon], `${t.id} has an icon`).toBeDefined();
    }
  });
});

describe("PageHeader", () => {
  it("is one card holding the title, actions and the page's tabs", () => {
    render(
      <PageHeader
        title="Settings"
        description="Security settings."
        actions={<button type="button">Audit log</button>}
        tabs={<TabLinks label="Settings sections" tabs={[...SETTINGS_TABS]} current="security" />}
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Settings" });
    expect(heading.className).toContain("font-semibold");
    const card = heading.closest(".rounded-\\[14px\\]");
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByRole("navigation", { name: "Settings sections" })).toBeTruthy();
    expect(within(card as HTMLElement).getByRole("button", { name: "Audit log" })).toBeTruthy();
  });
});

// UX-A-004: icon-only buttons show the design's styled tooltip on keyboard focus too, and keep their
// accessible name (the tooltip adds no second name).
describe("IconTip", () => {
  it("shows its text when the control is focused, in the popover style", async () => {
    render(
      <IconTip tip="Switch to dark theme">
        <button type="button" aria-label="Switch to dark theme">
          x
        </button>
      </IconTip>,
    );
    const button = screen.getByRole("button", { name: "Switch to dark theme" });
    await act(async () => {
      fireEvent.focus(button);
    });
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toBe("Switch to dark theme");
    expect(document.querySelector('[data-slot="tooltip-content"]')?.className).toContain("bg-ac-popover");
  });
});
