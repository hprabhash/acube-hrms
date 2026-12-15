import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The audit log at every size and theme (15-03): layout and accessibility over e2e/mock-api.mjs
// data with worst-case actors and actions. Behaviour runs against the real API in
// e2e/real-api/activity.spec.ts. Notifications are in notifications-pages.spec.ts (IMP-136).
const EVIDENCE = "../../.project/implementation/evidence/s4";

test("the audit log and an event's details", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/audit");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Audit events" })).toContainText("project.assignment_updated", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-audit.png`, fullPage: true });
  await main.getByRole("button", { name: "Details of project.assignment_updated" }).click();
  await expect(page.getByRole("dialog", { name: "project.assignment_updated" })).toContainText("allocationPercent");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-audit-event.png` });
});

test("the audit log refuses people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/audit");
  await expect(page.getByRole("main")).toContainText("You don't have access to the audit log");
});
