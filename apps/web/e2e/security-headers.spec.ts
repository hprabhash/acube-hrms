import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./checks";

// Z-57 (SECURITY_CONTROLS section 13): every page is served with the strict, nonce-based policy
// and works under it. The pages below cover the signed-out frame (its art and theme script), the
// app shell, a settings form with a dialog, a page with uploads, and a theme change; any
// securitypolicyviolation the browser raises fails the test. Synthetic data from e2e/mock-api.mjs.

async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`);
    });
  });
}

async function violations(page: Page) {
  return page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

test("the sign-in page is served with the policy and raises no violation", async ({ page }) => {
  test.setTimeout(60_000);
  await watchViolations(page);
  const res = await page.goto("/sign-in");
  const csp = res?.headers()["content-security-policy"] ?? "";
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
  expect(nonce, csp).toBeTruthy();
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).not.toContain("unsafe-eval");
  expect(res?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  await expect(page.getByRole("button", { name: /sign in/i }).first()).toBeVisible({ timeout: 15_000 });
  // Every script the page runs carries this response's nonce.
  const scripts = await page.locator("script").evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).nonce));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((n) => n === nonce)).toBe(true);
  expect(await violations(page)).toEqual([]);
});

test("each page request gets a fresh nonce", async ({ page }) => {
  const a = (await page.goto("/sign-in"))?.headers()["content-security-policy"];
  const b = (await page.goto("/sign-in"))?.headers()["content-security-policy"];
  expect(a).toBeTruthy();
  expect(a).not.toBe(b);
});

for (const path of ["/", "/admin/settings/retention", "/me/profile/documents", "/leave"]) {
  test(`${path} works under the policy`, async ({ page }) => {
    test.setTimeout(60_000);
    await watchViolations(page);
    await signInAs(page, "e2e-admin");
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible({ timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    expect(await violations(page)).toEqual([]);
  });
}

test("opening a dialog and changing the theme raise no violation", async ({ page }) => {
  test.setTimeout(60_000);
  await watchViolations(page);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/retention");
  await page.getByRole("button", { name: /^Edit terms:/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(300);
  expect(await violations(page)).toEqual([]);
});
