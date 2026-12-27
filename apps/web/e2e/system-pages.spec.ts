import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectClean, signInAs } from "./checks";
import { offscreenElements } from "./layout";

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

// IMP-127: the 503 stage, the offline banner and the 401 stage, at every size and theme.
// Behind a stage the page is hidden, so it is checked by role (one main landmark in the
// accessibility tree) rather than by counting <main> elements.
async function expectCleanStage(page: Page) {
  await expect(page.getByRole("main")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "sideways scroll").toBeLessThanOrEqual(0);
  expect(await offscreenElements(page), "elements past the viewport edge").toEqual([]);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

const answer503 = (route: Route) =>
  route.fulfill({
    status: 503,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: "The service is temporarily unavailable", status: 503, code: "unavailable" }),
  });

test("a 503 shows the stage in the page's place, keeps what was typed and recovers", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/audit");
  const table = page.getByRole("table", { name: "Audit events" });
  await expect(table).toContainText("project.assignment_updated", { timeout: 15_000 });
  await page.getByLabel("Record type").fill("employee");

  await page.route("**/api/v1/**", answer503);
  await page.getByRole("button", { name: "Apply" }).click();
  const heading = page.getByRole("heading", { level: 1, name: "ACUBE is unavailable right now" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  const stage = page.getByRole("main");
  await expect(stage).toContainText("Service unavailable");
  await expect(stage).toContainText("503");
  await expect(stage).toContainText("nothing you typed is lost");
  await expect(stage).toContainText("Checking again automatically");
  await expectCleanStage(page);
  await page.screenshot({ path: info.outputPath("503.png"), fullPage: true });

  // Still down: "Try again" keeps the stage. Back: the page returns as it was and reloads.
  await page.keyboard.press("Tab");
  await expect(stage.getByRole("button", { name: "Try again" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeVisible();
  await page.unroute("**/api/v1/**");
  await stage.getByRole("button", { name: "Try again" }).click();
  await expect(table).toContainText("project.assignment_updated", { timeout: 15_000 });
  await expect(page.getByLabel("Record type")).toHaveValue("employee");
  await expect(page.getByRole("status").filter({ hasText: "ACUBE is available again." })).toHaveCount(1);
  await expect(page.locator("[data-connection-page]")).toBeFocused();
  await expectClean(page);
});

test("the server sends a signed-in page to /unavailable when the API answers 503", async ({ page }, info) => {
  await signInAs(page, "e2e-unavailable");
  await page.goto("/leave");
  await expect(page).toHaveURL(/\/unavailable$/);
  await expect(page).toHaveTitle("Service unavailable · ACUBE HRMS");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "ACUBE is unavailable right now" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/");
  await expectClean(page);
  await page.screenshot({ path: info.outputPath("503-page.png"), fullPage: true });
});

test("offline shows a banner in a live region, keeps the page usable and clears itself", async ({ page, context }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/audit");
  await expect(page.getByRole("table", { name: "Audit events" })).toContainText("project.assignment_updated", { timeout: 15_000 });
  const field = page.getByLabel("Action", { exact: true });
  await field.fill("employee.updated");

  await context.setOffline(true);
  const banner = page.getByRole("status").filter({ hasText: "You're offline" });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("No connection");
  await expect(banner).toContainText("What you've typed stays on this page");
  // The banner does not take focus, and the page stays usable.
  await expect(field).toBeFocused();
  await field.press("End");
  await field.pressSequentially("d");
  await expect(field).toHaveValue("employee.updatedd");
  await expectClean(page);
  await page.screenshot({ path: info.outputPath("offline.png"), fullPage: true });

  // Still offline: Try again keeps the banner.
  await banner.getByRole("button", { name: "Try again" }).click();
  await expect(banner).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByRole("status").filter({ hasText: "You're back online." })).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByRole("status").filter({ hasText: "You're offline" })).toHaveCount(0);
  await expect(field).toHaveValue("employee.updatedd");
  await expectClean(page);
});

test("a 401 on a signed-in page shows the signed-out stage with sign-in", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.route("**/api/v1/audit-events**", (route) =>
    route.fulfill({ status: 401, contentType: "application/problem+json", body: JSON.stringify({ status: 401, code: "unauthenticated" }) }),
  );
  await page.goto("/audit");
  const heading = page.getByRole("heading", { level: 1, name: "You've been signed out" });
  await expect(heading).toBeVisible({ timeout: 15_000 });
  await expect(heading).toBeFocused();
  const main = page.getByRole("main");
  await expect(main).toContainText("Session expired");
  await expect(main.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/sign-in");
  await expectCleanStage(page);
  await page.screenshot({ path: info.outputPath("401.png"), fullPage: true });
});