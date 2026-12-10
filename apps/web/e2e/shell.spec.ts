import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { offscreenElements } from "./layout";

// The application shell (P08-F): the session gate, the permission-union menu,
// the floating sidebar at desktop and the navigation sheet below 900px, in both
// themes. Sessions come from e2e/mock-api.mjs until the identity slice (S2).
const EVIDENCE = "../../.project/implementation/evidence/p08f";

async function signIn(page: Page, token: string) {
  const url = new URL(
    test.info().project.use.baseURL ?? "http://localhost:3100",
  );
  await page.context().addCookies([
    {
      name: "__Host-acube_session",
      value: token,
      domain: url.hostname,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

async function expectClean(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
    "sideways scroll",
  ).toBeLessThanOrEqual(0);
  expect(
    await offscreenElements(page),
    "elements past the viewport edge",
  ).toEqual([]);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
}

const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function openMenu(page: Page) {
  if (isNarrow(page)) {
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  return page.getByRole("navigation", { name: "Main" });
}

test("a signed-out visitor is sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
});

test("an employee sees the employee portal only", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "e2e-employee");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Welcome, Divya" }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-employee.png`,
    fullPage: true,
  });
  const nav = await openMenu(page);
  for (const label of ["Dashboard", "My projects", "Holidays", "My profile"])
    await expect(
      nav.getByRole("link", { name: label, exact: true }),
    ).toBeVisible();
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
  for (const label of [
    "Team",
    "People",
    "Organisation",
    "Insights",
    "Administration",
  ])
    await expect(nav.getByText(label, { exact: true })).toBeVisible();
  for (const label of [
    "Approvals",
    "Projects",
    "Employees",
    "Branches & departments",
    "Holiday calendar",
    "Audit log",
    "Users & roles",
    "Settings",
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
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect.poll(async () => Math.round(await width())).toBe(64);
  await page.reload();
  await expect.poll(async () => Math.round(await width())).toBe(64);
  await expectClean(page);
});

test("the theme can be chosen from the account menu", async ({ page }) => {
  await signIn(page, "e2e-employee");
  await page.goto("/");
  await openMenu(page);
  await page.getByRole("button", { name: /Divya Natarajan/ }).click();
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
  expect(Number.parseFloat(bar.left)).toBeGreaterThanOrEqual(0); // inside the row, so the button's overflow does not clip it
});
