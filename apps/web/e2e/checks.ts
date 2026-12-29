import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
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

/**
 * Waits for entrances to end. A drawer slides in from past the screen's edge, so measured half-way
 * it is "past the viewport edge" though it rests inside it. Only animations and transitions that
 * end are waited for (the page art drifts for ever), and never longer than two seconds.
 */
export async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.playState === "running" && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
          .map((a) => a.finished.catch(() => undefined)),
      ),
      new Promise((done) => setTimeout(done, 2000)),
    ]),
  );
}

/**
 * One main landmark, no sideways scroll, nothing past the viewport edge, no WCAG 2.2 AA violations:
 * of the page at rest.
 */
export async function expectClean(page: Page) {
  await settled(page);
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

/** Each drawn box of `items` lies between the screen's left and right edges, without scrolling sideways. */
export async function expectInView(page: Page, items: Locator) {
  await expect(items.first()).toBeAttached();
  const past = await items.evaluateAll((els) =>
    els
      .map((el) => ({ text: (el.textContent ?? "").slice(0, 40), box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.left < 0 || box.right > document.documentElement.clientWidth + 0.5))
      .map(({ text, box }) => `${text} [${Math.round(box.left)}, ${Math.round(box.right)}]`),
  );
  expect(past, "past the screen's edge").toEqual([]);
}
