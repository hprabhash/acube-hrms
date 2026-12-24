import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// D-61 (d) (KL-87): HR's queue of project managers' staffing requests, at every size and theme,
// over e2e/mock-api.mjs data with a worst-case profile. Behaviour runs against the real API in
// apps/api/internal/projects/z61_staffing_integration_test.go.
const EVIDENCE = "../../.project/implementation/evidence/staffing-requests";

test("the staffing requests queue", async ({ page }, info) => {
  await signInAs(page, "e2e-admin");
  await page.goto("/projects/staffing-requests");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Staffing requests" })).toBeVisible({ timeout: 15_000 });
  const open = main.getByRole("region", { name: "Open requests" });
  await expect(open).toContainText("offline-first point-of-sale");
  await expect(open).toContainText("POS Modernisation · 100% from January 2027 · asked by Karthik Raman");
  await expect(main.getByRole("region", { name: "Closed requests" })).toContainText("Declined by Meena Subramaniam: No budget this quarter");
  await open.getByRole("button", { name: /^Close React engineer/ }).click();
  await expect(page.getByRole("dialog", { name: "Close the request" }).getByLabel("Outcome")).toBeVisible();
  await expectClean(page);
  await page.getByRole("dialog", { name: "Close the request" }).getByRole("button", { name: "Cancel" }).click();
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-queue.png`, fullPage: true });
});
