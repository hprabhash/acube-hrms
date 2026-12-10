import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { offscreenElements } from "./layout";

const EVIDENCE = "../../.project/implementation/evidence/s2w6";

// The signed-out screens render cleanly in every viewport and theme: no console
// errors, no sideways scrolling or clipped content, no WCAG A/AA violations
// (16-01, 16-04-c1; responsive-behavior.md). Their journeys run against the real
// API in e2e/real-api.
for (const path of ["/sign-in", "/forgot-password", "/reset-password"]) {
  test(`${path} renders cleanly`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));

    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("main")).toBeVisible();
    const main = page.locator("main");
    await expect(main.getByRole("heading", { level: 1 }).or(main.getByRole("alert"))).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
    expect(await offscreenElements(page), "elements past the viewport edge").toEqual([]);

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `${EVIDENCE}/${info.project.name}${path.replace("/", "-")}.png` });
  });
}
