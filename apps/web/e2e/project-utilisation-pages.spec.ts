import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Project utilisation at the checked sizes (Z-40c2; owner decision D-24 (6)): layout and accessibility
// over the mock's figures. Whose projects count is the API's rule (TestProjectUtilisationReport).
const EVIDENCE = "../../.project/implementation/evidence/s14";

test("project utilisation", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/pm/utilisation");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Utilisation by person" })).toContainText("Meenakshi Sundaram", { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Hours by project" })).toContainText("ERP rollout");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-project-utilisation.png`, fullPage: true });
});

test("project utilisation is refused without the project codes", async ({ page }) => {
  await signInAs(page, "e2e-manager");
  await page.goto("/pm/utilisation");
  await expect(page.getByRole("main")).toContainText(/project utilisation/i);
  await expect(page.getByRole("table", { name: "Utilisation by person" })).toHaveCount(0);
});
