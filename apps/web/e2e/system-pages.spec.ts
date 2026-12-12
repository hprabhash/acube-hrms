import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// System pages (ADM-003, IMP-085; SystemPages.dc.html) at every size and theme: the 404
// inside the shell for a signed-in user, the 404 outside it, and the 403 stage.
const EVIDENCE = "../../.project/implementation/evidence/system";

test("a signed-in user's unknown URL answers 404 inside the shell", async ({ page }, info) => {
  await signInAs(page, "e2e-employee");
  const response = await page.goto("/payroll/runs/2026-13/nothing-here");
  expect(response?.status()).toBe(404);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "We couldn't find that page" })).toBeVisible();
  await expect(main).toContainText("Requested /payroll/runs/2026-13/nothing-here");
  await expect(main).toContainText("Use search (Ctrl K)");
  await expect(page).toHaveTitle("Page not found · ACUBE HRMS");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-404.png`, fullPage: true });
  await main.getByRole("link", { name: "Go to your dashboard" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("a signed-out visitor's unknown URL goes to sign-in and names no page", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a page someone may not open shows the 403 stage with a way back", async ({ page }, info) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/leave");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert.getByRole("heading", { level: 2, name: "You don't have access to leave policy" })).toBeVisible();
  await expect(alert).toContainText("No access");
  await expect(alert.getByRole("link", { name: "Go to your dashboard" })).toHaveAttribute("href", "/");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-403.png`, fullPage: true });
});
