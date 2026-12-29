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
  // UX-B-009: the foot counts the matching events.
  await expect(main.getByText(/^Showing 1–\d+ of 1,284$/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-audit.png`, fullPage: true });
  await main.getByRole("button", { name: "View project.assignment_updated" }).click();
  await expect(page.getByRole("dialog", { name: "project.assignment_updated" })).toContainText("allocationPercent");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-audit-event.png` });
});

// The design's "Active sessions" action (Audit.dc.html): who is signed in now is the Users & roles
// tab (IMP-216), for people who can see users (Z-09d, KL-90).
test("the audit log links to who is signed in now", async ({ page }) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/audit");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Active sessions" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?tab=sessions$/);
  await expect(page.getByRole("main").getByRole("table", { name: "Signed in now" })).toBeVisible({ timeout: 15_000 });
});

test("the audit log refuses people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/audit");
  await expect(page.getByRole("main")).toContainText("You don't have access to the audit log");
});
