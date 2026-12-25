// Z-52c (KL-121; IMP-371): Projects › Settings edits the project manager dashboard's working week,
// leave day, utilisation bands and approval wait, and the resource planner's thresholds. Both cards
// share one record and version; the area's lock is shown before a save and makes the form read-only.
// Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ProjectSettingsView, plannerErrors, projectSettingsErrors } from "./project-settings";

const project = { weeklyHours: 40, leaveDayHours: 8, underUtilisationPercent: 70, overUtilisationPercent: 110, approvalWaitDays: 3, isDefault: true, source: "Provisional default (IMP-131)", version: '"0"' };
const planner = { targetPercent: 85, overAllocatedAbovePercent: 100, benchBelowPercent: 50, isDefault: true, source: "Provisional default (IMP-140)", version: '"0"' };
const area = (locked = false) => ({
  data: [{
    area: "projects", title: "Project dashboard and planner", statutory: false, version: 0, effectiveFrom: null,
    source: "Provisional default", changedBy: null, changedAt: null, closedThrough: null, canEdit: !locked, canLock: false,
    schedulable: false, screenPath: "/projects/settings",
    ...(locked ? { lock: { reason: "Fixed for the audit", lockedBy: "Pia Admin", lockedAt: "2026-12-16T05:00:00Z" } } : {}),
  }],
});

function fake(locked = false) {
  let version = 0;
  return routedApi((c) => {
    if (c.url === "/policy-settings") return [200, area(locked)];
    if (c.url === "/project-settings" && c.method === "GET") return [200, { ...project, version: `"${version}"` }, { etag: `"${version}"` }];
    if (c.url === "/resource-planner/settings" && c.method === "GET") return [200, { ...planner, version: `"${version}"` }, { etag: `"${version}"` }];
    if (c.url === "/project-settings" && c.method === "PUT") {
      version += 1;
      return [200, { ...project, ...(c.body as object), isDefault: false, source: "Company setting", version: `"${version}"` }, { etag: `"${version}"` }];
    }
    if (c.url === "/resource-planner/settings" && c.method === "PUT") {
      if (c.headers.get("If-Match") !== `"${version}"`) return [412, { status: 412, title: "Stale", code: "stale" }];
      version += 1;
      return [200, { ...planner, ...(c.body as object), isDefault: false, source: "Company setting", version: `"${version}"` }, { etag: `"${version}"` }];
    }
    return [404];
  });
}

describe("project settings validation", () => {
  it("follows the API's ranges", () => {
    const ok = { weeklyHours: "40", leaveDayHours: "8", underUtilisationPercent: "70", overUtilisationPercent: "110", approvalWaitDays: "3" };
    expect(projectSettingsErrors(ok)).toEqual({});
    expect(projectSettingsErrors({ ...ok, weeklyHours: "40.25", leaveDayHours: "0", underUtilisationPercent: "100", overUtilisationPercent: "100", approvalWaitDays: "31" })).toEqual({
      weeklyHours: "Enter 1 to 100 hours, in half hours.",
      leaveDayHours: "Enter 0.5 to 24 hours, in half hours.",
      underUtilisationPercent: "Enter a whole number from 1 to 99.",
      overUtilisationPercent: "Enter a whole number from 101 to 300.",
      approvalWaitDays: "Enter a whole number of days from 1 to 30.",
    });
    expect(plannerErrors({ targetPercent: "85", overAllocatedAbovePercent: "100", benchBelowPercent: "50" })).toEqual({});
    expect(plannerErrors({ targetPercent: "0", overAllocatedAbovePercent: "99", benchBelowPercent: "100" })).toEqual({
      targetPercent: "Enter a whole number from 1 to 100.",
      overAllocatedAbovePercent: "Enter a whole number from 100 to 300.",
      benchBelowPercent: "Enter a whole number from 1 to 99.",
    });
  });
});

describe("Projects › Settings", () => {
  it("saves the dashboard card, then the planner card on the new shared version", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    const { container } = render(<ProjectSettingsView api={api} canManage canViewPlanner />);
    const dash = await screen.findByRole("region", { name: /Project manager dashboard/ });
    expect(within(dash).getByText(/Provisional default \(IMP-131\)/)).toBeTruthy();
    const week = within(dash).getByLabelText("Working week (hours)");
    await user.clear(week);
    await user.type(week, "45");
    await user.click(within(dash).getByRole("button", { name: "Save dashboard settings" }));
    // The outcome is a toast (D-68), named by its title.
    expect(await screen.findByRole("status", { name: "Dashboard settings saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/project-settings")?.body).toEqual({ weeklyHours: 45, leaveDayHours: 8, underUtilisationPercent: 70, overUtilisationPercent: 110, approvalWaitDays: 3 });

    const plan = screen.getByRole("region", { name: /Resource planner/ });
    const bench = within(plan).getByLabelText("On the bench below (%)");
    await user.clear(bench);
    await user.type(bench, "40");
    await user.click(within(plan).getByRole("button", { name: "Save planner settings" }));
    expect(await screen.findByRole("status", { name: "Planner settings saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT" && c.url === "/resource-planner/settings")?.headers.get("If-Match")).toBe('"1"');
    expect(await axeViolations(container)).toEqual([]);
  });

  it("refuses an out-of-range value before sending it", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    render(<ProjectSettingsView api={api} canManage canViewPlanner={false} />);
    const dash = await screen.findByRole("region", { name: /Project manager dashboard/ });
    const wait = within(dash).getByLabelText("Flag approvals waiting more than (days)");
    await user.clear(wait);
    await user.type(wait, "45");
    await user.click(within(dash).getByRole("button", { name: "Save dashboard settings" }));
    expect(await within(dash).findByText("Enter a whole number of days from 1 to 30.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    expect(screen.queryByRole("region", { name: /Resource planner/ })).toBeNull();
  });

  it("shows the lock before a save and keeps the form read-only", async () => {
    const { api } = fake(true);
    render(<ProjectSettingsView api={api} canManage canViewPlanner />);
    const dash = await screen.findByRole("region", { name: /Project manager dashboard/ });
    expect((await screen.findAllByRole("note"))[0]!.textContent).toMatch(/Locked by Pia Admin: Fixed for the audit\. An org admin unlocks it in Admin › Policy settings\./);
    expect(within(dash).getByLabelText("Working week (hours)")).toHaveProperty("disabled", true);
    expect(within(dash).queryByRole("button", { name: "Save dashboard settings" })).toBeNull();
  });

  it("is read-only without the all-branch manage grant", async () => {
    const { api } = fake();
    render(<ProjectSettingsView api={api} canManage={false} canViewPlanner />);
    const plan = await screen.findByRole("region", { name: /Resource planner/ });
    expect(within(plan).getByLabelText("Planned utilisation target (%)")).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
  });
});
