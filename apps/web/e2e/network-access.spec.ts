import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// D-52 (owner decision 2026-12-24; ADM-004; IMP-393): Settings › Network access, the IP allow-list
// for sign-in, with another org admin's request to turn it on waiting; and the sign-in page's
// message when a Google sign-in returns refused by the list. Layout and accessibility over
// e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's integration
// tests. Fictional data only.
const EVIDENCE = "../../.project/implementation/evidence/network";

test("Settings › Network access with a request waiting", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/network");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "IP allow-list" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("Waiting for a second org admin")).toBeVisible();
  await expect(main.getByLabel("Allowed addresses and ranges")).toHaveValue("198.51.100.0/24\n2001:db8:4c2a:91f0::/64");
  await expect(main.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Network access" })).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => window.innerWidth), "layout width").toBe(page.viewportSize()!.width);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("the sign-in page says when the network refused a sign-in", async ({ page }, info) => {
  await page.goto("/sign-in?error=network");
  await expect(page.getByText("Sign-in isn't allowed from this network")).toBeVisible({ timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-sign-in.png`, fullPage: true });
});
