import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// My assets, the asset inventory, a device and asset requests at every size and theme
// (11-01 to 11-04): layout and accessibility over e2e/mock-api.mjs data with a long model
// name, long request details and every status. Behaviour runs against the real API in
// e2e/real-api/assets.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/s13";

test("my assets", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/assets");
  const main = page.getByRole("main");
  const devices = main.getByRole("list", { name: "Your devices" });
  await expect(devices).toContainText("Lenovo ThinkPad T14 Gen 4", {
    timeout: 15_000,
  });
  await expect(
    devices.getByRole("button", { name: /^Acknowledge Lenovo/ }),
  ).toBeVisible();
  await expect(main.getByRole("table", { name: "My requests" })).toContainText(
    "USB-C hub",
  );
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-my-assets.png`,
    fullPage: true,
  });
  await main
    .getByRole("button", { name: "Report a problem with LAP-0101" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Ask IT" });
  await expect(dialog.getByLabel(/^Device/)).toHaveValue(/.+/);
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-ask-it.png`,
  });
});

test("asset inventory and a device", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Devices" });
  await expect(table).toContainText("Dell Vostro 3500", { timeout: 15_000 });
  await expect(table).toContainText("₹98,500");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-inventory.png`,
    fullPage: true,
  });
  // UX-E-104 (D-79): Group by type, and the card view; back to the table for what follows.
  await main.getByLabel("Group").selectOption("category");
  await expect(table.getByRole("rowheader", { name: /^Laptop · \d+$/ })).toBeVisible();
  await main.getByRole("button", { name: "Card view" }).click();
  await expect(main.getByRole("list", { name: "Devices" }).first()).toContainText("Dell Vostro 3500");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-inventory-cards.png`, fullPage: true });
  await main.getByRole("button", { name: "Table view" }).click();
  await main.getByLabel("Group").selectOption("none");
  await main.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("dialog", { name: "Add asset" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-add-device.png`,
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  await table.getByRole("link", { name: "Lenovo ThinkPad T14 Gen 4", exact: true }).click();
  const handovers = main.getByRole("list", { name: "Handovers" });
  await expect(handovers).toContainText("Scratched lid", { timeout: 15_000 });
  // UX-E-109 (D-79): the IT assets figures.
  await expect(main.getByRole("region", { name: "The fleet at a glance" })).toContainText("Tagged assets");
  // Z-37a (D-27 (1), (4)): the branch and the day it is due back.
  await expect(main).toContainText("Chennai head office");
  await expect(handovers).toContainText(/Due back 31 Dec 2026|Overdue since 31 Dec 2026/);
  // UX-E-110 (D-78 (5)): the holder's exit, with a recovery in force.
  await expect(main.getByRole("link", { name: "Recovery requested" })).toHaveAttribute("href", "/hr/exits?exit=01937000-0000-7000-8000-0000000f1201");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-device.png`,
    fullPage: true,
  });
  await main.getByRole("button", { name: "Record return" }).click();
  await expect(
    page.getByRole("dialog", { name: "Record the return of LAP-0101" }),
  ).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-return.png`,
  });
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  // Z-37a (D-27 (2)): a one-step transfer.
  await main.getByRole("button", { name: "Transfer" }).click();
  await expect(page.getByRole("dialog", { name: "Transfer LAP-0101" })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-transfer.png`,
  });
});

test("asset requests", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets/requests");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Requests to IT" });
  await expect(table).toContainText("The battery drains", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-requests.png`,
    fullPage: true,
  });
  await table
    .getByRole("button", {
      name: /^Reject: Arjun Subramanian's repair request/,
    })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toContainText("Reason");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-reject.png`,
  });
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  // UX-E-120 (D-79): the submitted requests selected together, approved in one step.
  await table.getByRole("checkbox", { name: "Select all requests waiting for a decision" }).check();
  const bar = page.getByRole("toolbar", { name: /^Bulk actions for \d+ requests?$/ });
  await expect(bar).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-requests-bulk.png` });
  await bar.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("dialog", { name: /^Approve \d+ requests?$/ })).toContainText("Note for each person");
  await expectClean(page);
});

// Z-37b (D-27 (6)): software licences, one licence with its seats, and the employee's own.
test("software licences", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets/licences");
  const main = page.getByRole("main");
  const table = main.getByRole("table", { name: "Software licences" });
  await expect(table).toContainText("Adobe Acrobat Pro", { timeout: 15_000 });
  await expect(table).toContainText("4 of 10");
  await expect(table).toContainText("All branches");
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-licences.png`,
    fullPage: true,
  });
  await table.getByRole("link", { name: /^Adobe Acrobat Pro/ }).click();
  await expect(main.getByRole("table", { name: "Seats" })).toContainText("Asha A", { timeout: 15_000 });
  await main.getByRole("button", { name: "Give a seat" }).click();
  await expect(page.getByRole("dialog", { name: /^Give a seat of Adobe/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-licence-seat.png`,
  });
  await signInAs(page, "e2e-employee");
  await page.goto("/me/assets");
  await expect(
    page.getByRole("main").getByRole("list", { name: "Software you have a seat of" }),
  ).toContainText("Adobe Acrobat Pro", { timeout: 15_000 });
});

// Z-37c (D-27 (7), (8)): a device's maintenance log and the warranty and refresh due report.
test("maintenance log and due dates", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets/0190a0a0-0000-7000-8000-000000001601");
  const main = page.getByRole("main");
  await expect(main.getByRole("table", { name: "Maintenance log" })).toContainText(
    "Keyboard replaced",
    { timeout: 15_000 },
  );
  await main.getByRole("button", { name: "Log maintenance" }).click();
  await expect(page.getByRole("dialog", { name: /^Log maintenance on/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-maintenance.png`,
  });
  await page.goto("/assets/due");
  const due = main.getByRole("table", { name: "Devices due" });
  await expect(due).toContainText("Warranty ended", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-due-dates.png`,
    fullPage: true,
  });
});

// Z-37d (D-27 (9), (10)): the import page and a sheet of labels with QR codes. The import's
// checks and saving run against the real API (TestAssetImport); this mock answers reads only.
test("asset import and labels", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/assets/labels");
  const main = page.getByRole("main");
  const sheet = main.getByRole("list", { name: "Labels" });
  await expect(sheet.getByRole("img", { name: "QR code for LAP-0101" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole("button", { name: /^Print \d+ labels$/ })).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-labels.png`,
    fullPage: true,
  });
  await page.goto("/assets/import");
  await expect(main.getByRole("link", { name: "Download the template" })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByLabel("CSV file")).toBeVisible();
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-import.png`,
  });
});
