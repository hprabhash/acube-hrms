import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInAs } from "./checks";

// Visual regression (UX refinement, phase 8): a full-page screenshot of each key screen, compared
// with its stored baseline in every project (desktop, tablet and mobile, light and dark). The
// clock is fixed and animations are off, so a difference is a change in the screen, not in time.
// Baselines live in e2e/visual.spec.ts-snapshots; update them with --update-snapshots only when a
// change is meant, and review every changed image before committing it.

// The mock API dates its data from the real today, so the browser's clock is today at 11:30: a
// baseline compares within a day's data. A run on another day can differ where a screen shows
// dates; compare on the day the baselines were taken, or retake them.
const NOW = new Date();
NOW.setHours(11, 30, 0, 0);

// The mock server stamps today's punches from its own clock, which the browser's fixed clock does
// not reach: the dashboard's Today card (check-in time, worked so far) is masked.
const SCREENS: { name: string; who: string; path: string; mask?: (page: Page) => Locator[] }[] = [
  { name: "dashboard", who: "e2e-employee", path: "/", mask: (page) => [page.locator(".datt")] },
  { name: "hr-overview", who: "e2e-admin", path: "/hr" },
  { name: "employees", who: "e2e-admin", path: "/hr/employees" },
  { name: "my-profile", who: "e2e-employee", path: "/me/profile" },
  { name: "organisation", who: "e2e-admin", path: "/organisation/structure" },
  { name: "timesheet", who: "e2e-employee", path: "/timesheets" },
  { name: "leave", who: "e2e-employee", path: "/leave" },
  { name: "attendance", who: "e2e-employee", path: "/attendance" },
  { name: "approvals", who: "e2e-manager", path: "/team/approvals" },
  { name: "payslips", who: "e2e-employee", path: "/me/payroll?tab=slips" },
  { name: "payroll-runs", who: "e2e-payroll", path: "/payroll" },
  { name: "handbook", who: "e2e-employee", path: "/policies" },
  { name: "assets", who: "e2e-admin", path: "/assets" },
  { name: "helpdesk", who: "e2e-employee", path: "/helpdesk" },
  { name: "notifications", who: "e2e-employee", path: "/notifications" },
  { name: "holidays", who: "e2e-admin", path: "/holidays?year=2026" },
  { name: "not-found", who: "e2e-employee", path: "/this-page-does-not-exist" },
];

// The baselines are taken on the Windows development machine; text renders differently on the
// Linux runner, so these comparisons run locally only (first full CI run, 2026-12-28).
test.skip(process.platform !== "win32", "the baselines are Windows screenshots");

async function settle(page: Page) {
  await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
  // Every first load done: no loading placeholder left on the page.
  await expect(page.locator('[role="status"][aria-label^="Loading"]')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

for (const s of SCREENS) {
  test(`visual: ${s.name}`, async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await signInAs(page, s.who);
    await page.goto(s.path);
    await settle(page);
    await expect(page).toHaveScreenshot(`${s.name}.png`, {
      fullPage: true,
      animations: "disabled",
      caret: "hide",
      mask: s.mask?.(page),
      // Text antialiasing differs by a few pixels between runs; a real change moves far more.
      maxDiffPixelRatio: 0.002,
    });
  });
}
