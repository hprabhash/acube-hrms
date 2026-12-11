import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { offscreenElements } from "./layout";

/** Signs in as an e2e/mock-api.mjs session by setting its cookie. */
export async function signInAs(page: Page, token: string) {
  const url = new URL(test.info().project.use.baseURL ?? "http://localhost:3100");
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

/** One main landmark, no sideways scroll, nothing past the viewport edge, no WCAG 2.2 AA violations. */
export async function expectClean(page: Page) {
  expect(await page.locator("main").count(), "main landmarks").toBe(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    "sideways scroll",
  ).toBeLessThanOrEqual(0);
  expect(await offscreenElements(page), "elements past the viewport edge").toEqual([]);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
