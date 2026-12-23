import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Get ready for day one (Z-51f; KL-100; IMP-363; Activate.dc.html): the steps after the invitation,
// over e2e/mock-api.mjs data with worst-case addresses. Each step's own behaviour has its own spec.
const EVIDENCE = "../../.project/implementation/evidence/welcome";

test("a new joiner's steps for day one", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/welcome");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: /let's get you ready for day one/ })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(5);
  await expect(main.getByRole("region", { name: "Contact details" })).toContainText("Venkatanarasimharajuvaripeta Extension", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-about.png`, fullPage: true });

  await main.getByRole("button", { name: "Next" }).click();
  await expect(main.getByRole("heading", { level: 2, name: "Step 4 of 5: Bank and IDs" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-bank.png`, fullPage: true });

  await main.getByRole("button", { name: "Next" }).click();
  await expect(main.getByRole("heading", { level: 2, name: "Step 5 of 5: Documents" })).toBeVisible();
  await expect(main.getByRole("link", { name: "Finish and go to my dashboard" })).toHaveAttribute("href", "/");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-documents.png`, fullPage: true });
});
