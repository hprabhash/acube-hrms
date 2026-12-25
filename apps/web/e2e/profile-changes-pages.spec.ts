import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// Profile changes at every size and theme (IMP-143; HR-008; Profile.dc.html): layout and
// accessibility over e2e/mock-api.mjs data with worst-case addresses, bank names, notes and
// reasons. Behaviour runs against the real API in e2e/real-api/profile-changes.spec.ts.
const EVIDENCE = "../../.project/implementation/evidence/profile-changes";
const LONG = "Meenakshi Sundaram Ramachandran Venkataraghavan";

test("my contact details, what HR holds, and their dialogs", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  // The contact details and what HR holds are on the Personal view (UX-B-021).
  await page.goto("/me/profile/personal");
  const main = page.getByRole("main");
  const contact = main.getByRole("region", { name: "Contact details" });
  await expect(contact).toContainText("Venkatanarasimharajuvaripeta Extension", { timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Held by HR" })).toContainText("Thiruvidaimaruthur");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-profile.png`, fullPage: true });

  await contact.getByRole("button", { name: "Edit contact details" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit contact details" });
  await expect(dialog.getByLabel("Personal email (optional)")).toHaveValue(/personal-mail\.example/);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-contact-edit.png` });
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await main.getByRole("button", { name: "Ask HR to change" }).click();
  const ask = page.getByRole("dialog", { name: "Ask HR to change" });
  await ask.getByRole("button", { name: "Send to HR" }).click();
  await expect(ask.getByText("Choose what should change.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-ask-hr.png` });
  // Z-41e (IMP-345): the permanent address goes with its new value.
  await ask.getByLabel("What should change").selectOption("permanentAddress");
  await expect(ask.getByLabel("PIN code")).toBeVisible();
  await ask.getByRole("button", { name: "Send to HR" }).click();
  await expect(ask.getByText("Enter the six-digit PIN code.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-ask-hr-value.png` });
});

test("the records manager's review of a new permanent address (Z-41e)", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Details changes/ }).click({ timeout: 15_000 });
  const list = main.getByRole("list", { name: "Waiting for your decision" });
  await expect(list).toContainText("Thiruvananthapuram", { timeout: 15_000 });
  await list.getByRole("button", { name: `Review ${LONG}'s permanent address change` }).click();
  const sheet = page.getByRole("dialog", { name: "Review permanent address change" });
  await expect(sheet.getByRole("region", { name: "On file now" })).toContainText("Kumbakonam");
  await expect(sheet.getByRole("button", { name: /Reveal/ })).toHaveCount(0);
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-review-details.png` });
});

test("bank and PAN change requests: pending, history and the forms", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/me/profile/bank");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Waiting for approval" })).toContainText("account ending 9054", { timeout: 15_000 });
  const history = main.getByRole("table", { name: "My change requests" });
  await expect(history).toContainText("Upload a clearer scan and send it again.");
  await expect(main.getByRole("button", { name: "Change bank account" })).toBeDisabled();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-my-bank.png`, fullPage: true });

  await main.getByRole("button", { name: "Request a correction" }).click();
  const pan = page.getByRole("dialog", { name: "Request a PAN correction" });
  await pan.getByRole("button", { name: "Submit for approval" }).click();
  await expect(pan.getByText("Enter the new PAN.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-pan.png` });
});

test("the bank change drawer checks its fields", async ({ page }, info) => {
  test.setTimeout(60_000);
  // The mock lists a pending bank change, which disables the button; this test has none.
  await signInAs(page, "e2e-admin");
  await page.route("**/api/v1/me/change-requests", (route) => route.fulfill({ json: { data: [] } }));
  await page.goto("/me/profile/bank");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Change bank account" }).click({ timeout: 15_000 });
  const drawer = page.getByRole("dialog", { name: "Change bank account" });
  await drawer.getByLabel("IFSC").fill("TEST123");
  await drawer.getByRole("button", { name: "Submit for approval" }).click();
  await expect(drawer.getByText("That doesn't look like a valid IFSC.")).toBeVisible();
  await expect(drawer.getByText("Choose the account type.")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-bank-drawer.png` });
});

test("the approver's review of a bank change and a PAN correction", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/team/approvals");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Bank changes/ }).click({ timeout: 15_000 });
  const list = main.getByRole("list", { name: "Waiting for your decision" });
  await expect(list).toContainText("account ending 9054", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-inbox.png`, fullPage: true });
  await list.getByRole("button", { name: `Review ${LONG}'s bank change` }).click();
  const sheet = page.getByRole("dialog", { name: "Review bank change" });
  await expect(sheet.getByRole("region", { name: "Requested" })).toContainText("Venkatanarasimharajuvaripeta");
  await sheet.getByRole("button", { name: "Reveal the full number" }).click();
  await expect(sheet.getByLabel("Reason for revealing")).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-review.png` });
});

test("HR: the bank detail changes card and the record's contact details", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-admin");
  await page.goto("/hr");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Bank detail changes" })).toContainText("2", { timeout: 15_000 });
  await page.goto("/hr/employees/0190a0a0-0000-7000-8000-000000000802");
  // The record's contact details are on the Personal tab (UX-B-018).
  await main.getByRole("tab", { name: "Personal" }).click({ timeout: 15_000 });
  await expect(main.getByRole("region", { name: "Contact details" })).toContainText("Kumbakonam", { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-record.png`, fullPage: true });
  await main.getByRole("button", { name: "Edit profile" }).click();
  await expect(page.getByRole("dialog", { name: "Edit profile" }).getByLabel("Permanent address")).toHaveValue("Door 7, Agraharam Street, Thiruvidaimaruthur");
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-hr-edit.png` });
});
