import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The Policies page (IMP-177) at every size and theme: the reader with a document waiting for
// acknowledgement and one acknowledged, HR's documents with who has not acknowledged and the publish
// dialog, and the refusal for people without access. Layout and accessibility over e2e/mock-api.mjs
// data; behaviour is covered by the component tests and the API's integration tests. Fictional data.
const EVIDENCE = "../../.project/implementation/evidence/policies";

test("the reader: acknowledge the new version", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/policies");
  const main = page.getByRole("main");
  await expect(main.getByText("Please acknowledge version 2")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByText(/You acknowledged version 1 on/)).toBeVisible();
  // Z-38a: the due date, and the reports still waiting.
  await expect(main.getByText(/Acknowledge by 31 Dec 2026|Overdue: it was due on 31 Dec 2026|Acknowledge by today/).first()).toBeVisible();
  await expect(main.getByRole("region", { name: "Your team" })).toContainText("Divya Natarajan");
  // Z-38b: version 1 stays in force until version 2 takes effect.
  await expect(main.getByRole("region", { name: "Version 2 takes effect on 1 Jan 2027" }).first()).toBeVisible();
  if (info.project.name.startsWith("desktop")) await expect(page.getByRole("navigation").locator('a[href="/policies"]')).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-reader.png`, fullPage: true });
});

test("HR: documents, who has not acknowledged, and publishing", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-hr");
  await page.goto("/hr/policies");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /Employee handbook/ }).click({ timeout: 15_000 });
  const detail = main.getByRole("region", { name: "Employee handbook" });
  // D-66: the document opens on its Read tab (a PDF-only version here); the other tabs follow.
  await expect(detail.getByText("This version is an uploaded PDF.")).toBeVisible({ timeout: 15_000 });
  await detail.getByRole("tab", { name: /Acknowledgements/ }).click();
  await expect(detail.getByText("People who haven't acknowledged (2)")).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: /Policies settings/ })).toContainText("Provisional");
  // Z-38b: each version's audience, on the Versions tab; version 2 is for two branches.
  await detail.getByRole("tab", { name: /Versions/ }).click();
  await expect(detail.getByText(/for branches: Chennai head office, Bengaluru/).first()).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr.png`, fullPage: true });
  await detail.getByRole("button", { name: "Publish new version" }).click();
  const dialog = page.getByRole("dialog", { name: "Publish version 3" });
  // Z-38a: the due date, and email where the company sends it (Z-45).
  await expect(dialog.getByText("Tell employees")).toBeVisible();
  await expect(dialog.getByLabel(/Acknowledge by/)).toBeVisible();
  // Z-38b: choosing an audience.
  await dialog.getByLabel("Who is asked").selectOption("branches");
  await dialog.getByRole("group", { name: "Branches" }).getByLabel("Bengaluru").check();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-publish.png`, fullPage: true });
});

test("HR's policies refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/hr/policies");
  await expect(page.getByRole("main")).toContainText("You don't have access to managing policies");
});
