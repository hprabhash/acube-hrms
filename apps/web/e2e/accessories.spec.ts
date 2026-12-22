import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Assets › Accessories (IMP-169) at every size and theme: the stock with its low mark, one
// accessory with who holds it, the return dialog that asks for a note on a loss, the editable
// categories with their source, and what the employee holds on My assets. Layout and accessibility
// over e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's
// integration tests.
const EVIDENCE = "../../.project/implementation/evidence/accessories";
const ITEM = "0198b000-0000-7000-8000-00000000f001";

test("Assets › Accessories", async ({ page }, info) => {
  test.setTimeout(90_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets/accessories");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Accessories" });
  await expect(table).toContainText("Logitech M185", { timeout: 15_000 });
  await expect(table).toContainText("Low stock");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-stock.png`, fullPage: true });

  await page.goto(`/assets/accessories/${ITEM}`);
  await expect(main.getByRole("table", { name: "Issued to" })).toContainText("Still held", { timeout: 15_000 });
  await expect(main).toContainText("Nothing is deducted from pay");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-item.png`, fullPage: true });
  // Z-37e: a part already back is listed, and the dialog asks how many of those still held.
  await expect(main.getByRole("list", { name: "Returned in parts" })).toContainText("1 returned on");
  await expect(main.getByRole("table", { name: "Issued to" })).toContainText("2 of 3");
  await main.getByRole("button", { name: /^Record return of/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(/How many came back/)).toHaveValue("2");
  await dialog.getByLabel(/What came back/).selectOption("lost");
  await expect(dialog.getByLabel(/What happened/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-return.png`, fullPage: true });
  await page.keyboard.press("Escape");

  await page.goto("/assets/accessories/settings");
  await expect(main.getByText(/Source: Owner decision 2026-12-16 \(item 16\)/)).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("Category 1")).toHaveValue("Mouse");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-settings.png`, fullPage: true });
});

test("My assets shows the accessories an employee holds", async ({ page }, info) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/me/assets");
  await expect(page.getByRole("list", { name: "Your accessories" })).toContainText("Logitech M185", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-mine.png`, fullPage: true });
});

test("Accessories refuse people without access", async ({ page }) => {
  await signInAs(page, "e2e-employee");
  await page.goto("/assets/accessories");
  await expect(page.getByRole("main")).toContainText("You don't have access to accessories");
  await page.goto("/assets/accessories/settings");
  await expect(page.getByRole("main")).toContainText("You don't have access to accessory settings");
});