import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The project dashboard at every size and theme (12-04, PMDashboard.dc.html; IMP-132): layout and
// accessibility over e2e/mock-api.mjs data with a worst-case name. Behaviour runs against the
// real API in e2e/real-api/pm-dashboard.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/pm-dashboard";

test("the project dashboard", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/pm");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Team timesheets" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("8 people on Kaveri Retail · POS Modernisation and Meridian Health · Claims Portal")).toBeVisible();
  // D-61 (b): the count includes work-from-home requests (was "Review 4 timesheets").
  await expect(main.getByRole("link", { name: "Review 5 requests" })).toHaveAttribute("href", "/team/approvals");
  await expect(main.getByRole("region", { name: /Weekly team utilisation/ })).toContainText("Venkatanarasimharajuvaripeta");
  await expect(main.getByRole("region", { name: "Needs your attention" })).toContainText("Claims Portal is at 88% of budgeted hours");
  await expect(main.getByRole("table", { name: "Waiting for your approval" })).toContainText("Sneha Pillai");
  // D-61: a work-from-home row in the queue; a flag held a second week says so.
  await expect(main.getByRole("table", { name: "Waiting for your approval" }).getByRole("row", { name: /Work from home/ })).toContainText("Fri 4 Dec");
  await expect(main.getByRole("region", { name: "Needs your attention" })).toContainText("Second week in a row · Above the");
  // D-61 (d): "Request a person", for the projects the caller manages only.
  await main.getByRole("button", { name: "Request a person" }).click();
  const ask = page.getByRole("dialog", { name: "Request a person" });
  await expect(ask.getByLabel("Project")).toContainText("POS Modernisation (KRT-POS)");
  await expect(ask.getByLabel("Project")).not.toContainText("Claims Portal");
  await expectClean(page);
  await ask.getByRole("button", { name: "Cancel" }).click();
  // The sidebar shows on desktop; smaller sizes fold it into a menu.
  if (info.project.name.startsWith("desktop"))
    await expect(page.getByRole("navigation").getByRole("link", { name: "Project dashboard" }).first()).toHaveAttribute("aria-current", "page");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-dashboard.png`, fullPage: true });
});
