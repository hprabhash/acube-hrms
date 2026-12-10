import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { offscreenElements } from "./layout";

// Proves the browser harness on the app as it stands: a page renders in every
// viewport and theme, with no console errors, no sideways scrolling or clipped content and no WCAG
// A/AA violations. Module journeys are added with their slices.
test("the home page renders cleanly in every viewport and theme", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("main")).toBeVisible();

  const scheme = testInfo.project.use.colorScheme;
  expect(
    await page.evaluate(
      (s) => matchMedia(`(prefers-color-scheme: ${s})`).matches,
      scheme,
    ),
  ).toBe(true);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
  expect(
    await offscreenElements(page),
    "elements past the viewport edge",
  ).toEqual([]);

  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`),
  ).toEqual([]);

  expect(errors).toEqual([]);
});
