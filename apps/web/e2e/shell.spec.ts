import { expect, test, type Page } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The application shell (P08-F): the session gate, the permission-union menu,
// the floating sidebar at desktop and the navigation sheet below 900px, in both
// themes. Sessions come from e2e/mock-api.mjs until the identity slice (S2).
const EVIDENCE = "../../.project/implementation/evidence/p08f";

const signIn = signInAs;

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function openMenu(page: Page) {
  if (isNarrow(page)) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  return page.getByRole("navigation", { name: "Main" });
}

test("a signed-out visitor is sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("an employee sees the employee portal only", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "e2e-employee");
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: /^Good (morning|afternoon|evening), Divya$/,
    }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-employee.png`,
    fullPage: true,
  });
  const nav = await openMenu(page);
  for (const label of [
    "Dashboard",
    "Attendance",
    "Leave",
    "Timesheets",
    "My projects",
    "Holidays",
    "My profile",
    "My assets",
  ])
    await expect(
      nav.getByRole("link", { name: label, exact: true }),
    ).toBeVisible();
  // Items whose page is not built yet stay hidden (KL-69); Projects needs a grant.
  await expect(
    nav.getByRole("link", { name: "Projects", exact: true }),
  ).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByText("People")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Employees" })).toHaveCount(0);
  if (isNarrow(page)) {
    await expectClean(page);
    await page.screenshot({
      path: `${EVIDENCE}/${info.project.name}-employee-menu.png`,
    });
  }
  expect(errors).toEqual([]);
});

test("an administrator's menu is the union of their grants", async ({
  page,
}, info) => {
  await signIn(page, "e2e-admin");
  await page.goto("/");
  const nav = await openMenu(page);
  for (const label of ["Organisation", "Administration"])
    await expect(nav.getByText(label, { exact: true })).toBeVisible();
  for (const label of [
    "Branches & departments",
    "Holiday calendar",
    "Settings",
    "Users & roles",
    "Employees",
    "Projects",
    "Audit log",
    "Approvals",
    "Leave policy",
    "Attendance corrections",
    "Timesheet weeks",
    "Asset inventory",
    "Asset requests",
    "Reports",
    "People overview",
    "Team leave",
  ])
    await expect(
      nav.getByRole("link", { name: label, exact: true }),
    ).toBeVisible();
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-admin${isNarrow(page) ? "-menu" : ""}.png`,
  });
});

test("the desktop sidebar collapses to icons and remembers it", async ({
  page,
}) => {
  test.skip(isNarrow(page), "below 900px the menu is a sheet");
  await signIn(page, "e2e-employee");
  await page.goto("/");
  const width = async () =>
    (await page.locator('[data-slot="sidebar-inner"]').boundingBox())?.width ??
    0;
  expect(Math.round(await width())).toBe(256);
  // UX-A-003: the toggle is named for what it does.
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect.poll(async () => Math.round(await width())).toBe(64);
  await page.reload();
  await expect.poll(async () => Math.round(await width())).toBe(64);
  await expectClean(page);
});

test("the theme can be chosen from the account menu", async ({ page }) => {
  await signIn(page, "e2e-employee");
  await page.goto("/");
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: /^Account menu: Divya/ }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.keyboard.press("Escape");
});

test("between 900 and 1099px the sidebar starts collapsed on a first visit", async ({
  page,
}) => {
  test.skip(isNarrow(page), "below 900px the menu is a sheet");
  await page.setViewportSize({ width: 1024, height: 800 });
  await signIn(page, "e2e-employee");
  await page.goto("/");
  const width = async () =>
    (await page.locator('[data-slot="sidebar-inner"]').boundingBox())?.width ??
    0;
  await expect.poll(async () => Math.round(await width())).toBe(64);
});

test("the selected item shows its 3px primary bar", async ({ page }) => {
  test.skip(isNarrow(page), "checked on the desktop sidebar");
  await signIn(page, "e2e-employee");
  await page.goto("/");
  const bar = await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Dashboard" })
    .evaluate((el) => {
      const s = getComputedStyle(el, "::before");
      const r = el.getBoundingClientRect();
      return {
        width: s.width,
        visible: s.content !== "none" && el.scrollWidth > 0 && r.width > 0,
        overflow: getComputedStyle(el).overflow,
        left: s.left,
      };
    });
  expect(bar.width).toBe("3px");
  // UX-A-008 (Main.dc.html L810): the bar hugs the sidebar's edge, 12px left of the row, so the
  // row no longer clips its overflow.
  expect(bar.left).toBe("-12px");
  expect(bar.overflow).toBe("visible");
});

test("the top bar: breadcrumbs, search, the quick action, theme and account", async ({ page }, info) => {
  await signIn(page, "e2e-employee");
  await page.goto("/");
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Dashboard");
  await expect(bar.getByRole("link", { name: "Apply leave" })).toHaveAttribute("href", "/leave?apply=1");
  await expect(bar.getByRole("button", { name: /^Account menu: Divya/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `../../.project/implementation/evidence/shell-v2/${info.project.name}-dashboard.png` });
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search pages and actions" });
  await expect(palette).toBeVisible();
  await page.keyboard.type("holi");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await expectClean(page);
  await page.screenshot({ path: `../../.project/implementation/evidence/shell-v2/${info.project.name}-search.png` });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/holidays$/);
  await expect(page.getByRole("banner").getByRole("navigation", { name: "Breadcrumb" })).toContainText("Holidays");
  await page.getByRole("banner").getByRole("link", { name: "Apply leave" }).click();
  await expect(page.getByRole("dialog", { name: "Apply leave" })).toBeVisible();
  await expect(page).toHaveURL(/\/leave$/);
});

// IMP-430: a button lifts by 1px under the pointer. With the pointer on its bottom edge the lift used
// to take it out from under the pointer, so it dropped and lifted without end.
test("a button stays still with the pointer on its bottom edge", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("desktop"), "hover needs a pointer");
  await signInAs(page, "e2e-employee");
  await page.goto("/leave");
  const button = page.getByRole("main").getByRole("button", { name: "Apply leave" }).first();
  await expect(button).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height - 0.5);
  await page.waitForTimeout(400);
  const tops = await button.evaluate(async (el) => {
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      await new Promise(requestAnimationFrame);
      seen.add(el.getBoundingClientRect().top);
    }
    return [...seen];
  });
  expect(tops).toEqual([box.y - 1]);
});
