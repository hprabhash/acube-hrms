import { expect, test, type Page } from "@playwright/test";

// Employees against the real API (03-02, 01-02; HR-001 to HR-004, HR-016): a records manager
// adds a person and gets the next employee ID, finds them in the directory (and nobody from
// the other company), edits their details with the record's version, and schedules a new
// position, adds a bank account (masked) and sends a sign-in invitation once a work email is
// set. Each project works in its own company (seeded by apitest.SeedBrowser). The records
// manager is Rekha Records (records@), an account of her own (IMP-184, KL-115). Synthetic
// data only; names carry the project so reruns stay distinct.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "records@tenant-a.example", branch: "Head office A", prefix: "ATS-", otherPerson: "Bala" }
    : { admin: "records@tenant-b.example", branch: "Head office B", prefix: "TBX-", otherPerson: "Asha" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a records manager adds, finds, edits and moves an employee", async ({ page }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  const last = `Joseph${info.project.name.startsWith("desktop") ? "Desk" : "Mob"}${Date.now() % 100000}`;
  await signIn(page, c.admin);
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/hr/employees");
  const main = page.getByRole("main");
  // These steps read the table; under 720px the directory opens as cards (UX-B-014).
  await main.getByRole("button", { name: "Table view" }).click({ timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Employees" })).toBeVisible({ timeout: 15_000 });

  // Add: the server issues the next ID in this company's series.
  await main.getByRole("button", { name: "Add employee" }).click();
  const add = page.getByRole("dialog", { name: "Add employee" });
  await add.getByLabel("First name").fill("Lata");
  await add.getByLabel("Last name").fill(last);
  await add.getByLabel("Joining date").fill("2026-12-01");
  await add.getByLabel("Branch").selectOption({ label: c.branch });
  await add.getByLabel("Department").selectOption({ label: "Engineering" });
  await add.getByLabel("Designation").selectOption({ label: "Engineer" });
  await add.getByRole("button", { name: "Add employee" }).click();
  await expect(page.getByRole("status").filter({ hasText: new RegExp(`Lata ${last} added as ${c.prefix}\\d{6}`) })).toBeVisible();

  // Find: this company's people only.
  await main.getByLabel("Search employees").fill(c.otherPerson);
  await main.getByLabel("Search employees").press("Enter");
  await expect(main.getByText("No one matches")).toBeVisible();
  await main.getByLabel("Search employees").fill(last);
  await main.getByLabel("Search employees").press("Enter");
  const row = main.getByRole("table", { name: "Employees" }).getByRole("row", { name: new RegExp(last) });
  await expect(row).toContainText(c.branch);
  await expect(row).toContainText("Probation");
  await row.getByRole("link", { name: `Lata ${last}`, exact: true }).click();

  // Profile, then edit with the record's version.
  await expect(main.getByRole("heading", { level: 1, name: `Lata ${last}` })).toBeVisible();
  await main.getByRole("button", { name: "Edit profile" }).click();
  const edit = page.getByRole("dialog", { name: "Edit profile" });
  await edit.getByLabel(/Preferred name/).fill("Lata J");
  await edit.getByLabel(/Mobile/).fill("+91 90000 12345");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(main.getByRole("heading", { level: 1, name: "Lata J" })).toBeVisible();
  await expect(main.getByRole("list", { name: "Key facts" })).toContainText("+91 90000 12345");
  // A second edit uses the new version, so it is accepted too.
  await main.getByRole("button", { name: "Edit profile" }).click();
  await page.getByRole("dialog", { name: "Edit profile" }).getByLabel(/Preferred name/).fill("");
  await page.getByRole("dialog", { name: "Edit profile" }).getByRole("button", { name: "Save" }).click();
  await expect(main.getByRole("heading", { level: 1, name: `Lata ${last}` })).toBeVisible();

  // Position: a date before the current one is refused; a later one is scheduled.
  await main.getByRole("tab", { name: "Employment" }).click();
  await main.getByRole("button", { name: "Change position" }).click();
  const move = page.getByRole("dialog", { name: "Change position" });
  await move.getByLabel("Starts on").fill("2026-11-01");
  await move.getByRole("button", { name: "Change position" }).click();
  await expect(move.getByText("The new position must start after the current one.")).toBeVisible();
  await move.getByLabel("Starts on").fill("2030-01-01");
  await move.getByRole("button", { name: "Change position" }).click();
  await expect(page.getByRole("status").filter({ hasText: "New position from 1 Jan 2030" })).toBeVisible();
  const history = main.getByRole("table", { name: "Position history" });
  await expect(history.getByRole("row")).toHaveCount(3);
  await expect(history.getByRole("row").nth(1)).toContainText("Scheduled");

  // Bank account (S6b): stored encrypted, shown masked.
  await main.getByRole("tab", { name: "Bank & IDs" }).click();
  await expect(main.getByText("No bank account yet")).toBeVisible();
  await main.getByRole("button", { name: "Add bank account" }).click();
  const bank = page.getByRole("dialog", { name: "Add bank account" });
  await bank.getByLabel("Account number", { exact: true }).fill("000123456789");
  await bank.getByLabel("Confirm account number").fill("000123456789");
  await bank.getByLabel("IFSC").fill("HDFC0001234");
  await bank.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account ending 6789 added as the primary account" })).toBeVisible();
  const accounts = main.getByRole("table", { name: "Bank accounts" });
  await expect(accounts).toContainText("6789");
  await expect(accounts).not.toContainText("000123456789");

  // IMP-220 (KL-83): a second account becomes primary, the first is verified, then closed.
  await main.getByRole("button", { name: "Add bank account" }).click();
  await bank.getByLabel("Account number", { exact: true }).fill("099887766");
  await bank.getByLabel("Confirm account number").fill("099887766");
  await bank.getByLabel("IFSC").fill("ICIC0000001");
  await bank.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account ending 7766 added" })).toBeVisible();
  await accounts.getByRole("button", { name: "Make primary: account ending 7766" }).click();
  await page.getByRole("dialog", { name: "Make account ending 7766 primary?" }).getByRole("button", { name: "Make primary" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account ending 7766 is now the primary account" })).toBeVisible();
  await accounts.getByRole("button", { name: "Mark verified: account ending 6789" }).click();
  await page.getByRole("dialog", { name: "Mark account ending 6789 verified?" }).getByRole("button", { name: "Mark verified" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account ending 6789 marked verified" })).toBeVisible();
  await accounts.getByRole("button", { name: "Close account ending 6789" }).click();
  const closing = page.getByRole("dialog", { name: "Close account ending 6789?" });
  await closing.getByLabel("Reason").fill("Account closed at the bank");
  await closing.getByRole("button", { name: "Close account" }).click();
  await expect(accounts.getByRole("row", { name: /6789/ })).toContainText("Account closed at the bank");

  // PAN (IMP-096): stored encrypted, shown masked, revealed for a reason.
  const ids = main.getByRole("region", { name: "Statutory IDs" });
  await expect(ids).toContainText("Not on file");
  await ids.getByRole("button", { name: "Edit PAN" }).click();
  const panDialog = page.getByRole("dialog", { name: "Edit PAN" });
  await panDialog.getByLabel("PAN", { exact: true }).fill("ABCPL1234K");
  await panDialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "PAN saved" })).toBeVisible();
  await expect(ids).toContainText("•••••1234K");
  await expect(ids).not.toContainText("ABCPL1234K");
  await ids.getByRole("button", { name: "Reveal PAN" }).click();
  const reveal = page.getByRole("dialog", { name: "Reveal PAN" });
  await reveal.getByLabel("Reason").selectOption("Statutory filing");
  await reveal.getByRole("button", { name: "Reveal" }).click();
  await expect(ids).toContainText("ABCPL1234K");

  // Professional-tax exemption class (IMP-099), kept with the statutory IDs.
  await expect(ids).toContainText("None recorded");
  await ids.getByRole("button", { name: "Edit professional-tax exemption" }).click();
  const ptDialog = page.getByRole("dialog", { name: "Professional-tax exemption" });
  await ptDialog.getByLabel("Exemption").selectOption("armed_forces");
  await ptDialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Exemption saved" })).toBeVisible();
  await expect(ids).toContainText("Armed forces");

  // Invitation (S6b): refused without a work email, sent once one is added.
  await main.getByRole("button", { name: "Send invitation" }).click();
  // The refusal is a toast (D-68), outside the page's main region.
  await expect(page.getByRole("alert", { name: "Couldn't send the invitation" })).toContainText("Add a work email");
  // An error toast stays until dismissed; on a phone the toasts cover the page's top actions, so it
  // is dismissed, with the earlier success, as a person would.
  // A success toast may close by itself meanwhile, so the list is read afresh until none is left.
  const dismiss = page.getByRole("button", { name: "Dismiss notification" });
  await expect(async () => {
    if ((await dismiss.count()) > 0) await dismiss.first().click({ timeout: 1_000 });
    await expect(dismiss).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 30_000 });
  await main.getByRole("button", { name: "Edit profile" }).click();
  const email = `lata.${last.toLowerCase()}@${c.prefix === "ATS-" ? "tenant-a" : "tenant-b"}.example`;
  await page.getByRole("dialog", { name: "Edit profile" }).getByLabel(/Work email/).fill(email);
  await page.getByRole("dialog", { name: "Edit profile" }).getByLabel("Gender").selectOption("female");
  await page.getByRole("dialog", { name: "Edit profile" }).getByRole("button", { name: "Save" }).click();
  await expect(main.getByRole("list", { name: "Key facts" })).toContainText(email);
  // The personal details are on the Personal tab (UX-B-018).
  await main.getByRole("tab", { name: "Personal" }).click();
  await expect(main.getByRole("region", { name: "Personal details" })).toContainText("Female");
  await main.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Invitation sent to ${email}` })).toBeVisible();
  await expect(main.getByRole("button", { name: "Resend invitation" })).toBeVisible();

  // My profile (S6c): this administrator has no employee record, and the page says so.
  await page.goto("/me/profile");
  await expect(main.getByText(/not linked to an employee record/)).toBeVisible();
  await page.goto("/me/profile/bank");
  await expect(main.getByText("No bank account on record")).toBeVisible();
});
