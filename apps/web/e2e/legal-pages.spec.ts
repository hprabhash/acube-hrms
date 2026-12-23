import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The Privacy and Acceptable use pages (Z-92f; owner decision D-48; KL-100) at every size and theme:
// the sign-in footer's Legal links and their company-neutral pages (X-25); the signed-in pages with
// the company's text, and the notice while one is still to be supplied; Settings › Privacy and
// acceptable use for the org admin. Layout and accessibility over e2e/mock-api.mjs data; behaviour is
// covered by the component tests and the API's integration tests. Fictional data only.
const EVIDENCE = "../../.project/implementation/evidence/legal";

test("before sign-in: the Legal links open company-neutral pages", async ({ page }, info) => {
  await page.goto("/sign-in");
  const legal = page.getByRole("navigation", { name: "Legal" });
  await expect(legal.getByRole("link", { name: "Privacy" })).toBeVisible({ timeout: 15_000 });
  await legal.getByRole("link", { name: "Acceptable use" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Acceptable use policy" })).toBeVisible();
  await expect(page.getByText("Each company using ACUBE HRMS supplies its own acceptable use policy. Sign in to read your company's.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-public.png`, fullPage: true });
});

test("signed in: the company's texts, and the notice until supplied", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/privacy");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2, name: "Privacy notice" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText("This fictional notice stands in for the company's own.")).toBeVisible();
  await expect(main.getByText("In force from 23 Dec 2026.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-privacy.png`, fullPage: true });
  await page.goto("/acceptable-use");
  await expect(main.getByText("Your company has not supplied its acceptable use policy yet. It appears here once an organisation admin adds it.")).toBeVisible({
    timeout: 15_000,
  });
  await expectClean(page);
});

test("the org admin: Settings › Privacy and acceptable use", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/admin/settings/legal");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Privacy and acceptable use" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Privacy notice")).toHaveValue(/fictional notice/);
  await expect(main.getByLabel("Acceptable use policy")).toHaveValue("");
  await expect(main.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Privacy and acceptable use" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});
