// UX-B-035 (Settings.dc.html L1088-1167, L2161, L2179-2180): Settings is the design's `st-wrap`: a
// "Sections" library on the left, grouped and searchable, each existing settings page a section with
// its icon, and the open section's content beside it.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { SETTINGS_SECTIONS } from "./settings-tabs";
import { SettingsWrap } from "./settings-sections";

describe("Settings: the section library (UX-B-035)", () => {
  it("lists every settings page as a section, in the design's groups", async () => {
    const { container } = render(
      <SettingsWrap current="security">
        <p>Section content</p>
      </SettingsWrap>,
    );
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getByRole("heading", { level: 2, name: "Sections" })).toBeTruthy();
    expect(within(nav).getByText(String(SETTINGS_SECTIONS.length))).toBeTruthy();
    expect(within(nav).getAllByRole("button", { expanded: true }).map((b) => b.textContent)).toEqual(["Organisation3", "Work rules1", "Access & alerts4"]);
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/admin/settings/organisation",
      "/admin/settings/retention",
      "/admin/settings/legal",
      "/admin/policy-settings",
      "/admin/settings",
      "/admin/settings/notifications",
      "/admin/settings/network",
      "/admin/integrations/email-templates",
    ]);
    // The open section, and only it, is the current page.
    expect(links.filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.getAttribute("href"))).toEqual(["/admin/settings"]);
    // Each has its icon and a line saying what is in it.
    for (const l of links) expect(l.querySelector("svg")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Security/ }).textContent).toContain("Passwords, sign-in lockout and sessions");
    expect(screen.getByText("Section content")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("finds a section by its name or by a setting in it", async () => {
    const user = userEvent.setup();
    render(
      <SettingsWrap current="security">
        <p>Section content</p>
      </SettingsWrap>,
    );
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    const find = within(nav).getByRole("searchbox", { name: "Find a setting" });
    await user.type(find, "lockout");
    expect(within(nav).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/admin/settings"]);
    await user.clear(find);
    await user.type(find, "retention");
    expect(within(nav).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/admin/settings/retention"]);
    await user.clear(find);
    await user.type(find, "zzz");
    expect(within(nav).queryAllByRole("link")).toHaveLength(0);
    expect(within(nav).getByText("No sections match")).toBeTruthy();
  });

  it("closes and opens a group", async () => {
    const user = userEvent.setup();
    render(
      <SettingsWrap current="security">
        <p>Section content</p>
      </SettingsWrap>,
    );
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    const group = within(nav).getByRole("button", { name: /Work rules/ });
    await user.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link", { name: /Policy settings/ })).toBeNull();
    await user.click(group);
    expect(within(nav).getByRole("link", { name: /Policy settings/ })).toBeTruthy();
  });

  it("shows the content alone to someone without the sections", () => {
    render(
      <SettingsWrap current={null}>
        <p>Section content</p>
      </SettingsWrap>,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByText("Section content")).toBeTruthy();
  });
});
