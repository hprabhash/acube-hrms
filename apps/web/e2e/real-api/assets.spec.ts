import { expect, test, type Browser, type Page } from "@playwright/test";

// Assets against the real API (11-01 to 11-04; AST-001 to AST-004): an IT administrator adds a
// device and hands it to an employee; the employee acknowledges it and reports a problem; the
// administrator approves the request in Asset requests and records the device's return, after
// which it is back in stock and gone from the employee's devices. Each browser project works
// in its own company (apitest.SeedBrowser). Synthetic data only; the tag carries the run.
// The confirmations are toasts (D-68), outside the page's main region. Loading placeholders share
// the role, so the checks name the toast by its title: a list reloading beside it is not a failure.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? {
        admin: "it@tenant-a.example",
        login: "devi@tenant-a.example",
        person: "Devi D · ATS-000900",
        name: "Devi D",
      }
    : {
        admin: "it@tenant-b.example",
        login: "devi@tenant-b.example",
        person: "Devi D · TBX-000900",
        name: "Devi D",
      };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
}

async function signOut(page: Page, name: string) {
  // The account menu is on the avatar in the top bar (IMP-075).
  await page.getByRole("button", { name: new RegExp("^Account menu: " + name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
}

async function as(browser: Browser, identifier: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, identifier);
  return page;
}

test("a device from inventory to the employee and back", async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const c = company(info.project.name);
  const tag = `E2E-${Date.now().toString(36).toUpperCase()}`;
  const name = `Test laptop ${tag}`;

  // The administrator adds the device and hands it over.
  const admin = await as(browser, c.admin);
  await admin.goto("/assets");
  await admin
    .getByRole("button", { name: "Add asset" })
    .click({ timeout: 15_000 });
  let dialog = admin.getByRole("dialog", { name: "Add asset" });
  await dialog.getByLabel(/^Tag/).fill(tag.toLowerCase());
  await dialog.getByLabel(/^Name/).fill(name);
  await dialog.getByLabel(/^Purchase date/).fill("2026-01-10");
  await dialog.getByLabel(/^Value in rupees/).fill("75000");
  await dialog.getByLabel(/^Warranty ends/).fill("2029-01-09");
  await dialog.getByRole("button", { name: "Add asset" }).click();
  const main = admin.getByRole("main");
  await expect(main.getByRole("heading", { name })).toBeVisible({
    timeout: 15_000,
  });
  await expect(main).toContainText(tag); // stored in capitals
  await main.getByRole("button", { name: "Hand over" }).click();
  dialog = admin.getByRole("dialog", { name: `Hand over ${tag}` });
  await expect(dialog.getByRole("option", { name: c.person })).toBeAttached({
    timeout: 15_000,
  });
  await dialog.getByLabel(/^Person/).selectOption({ label: c.person });
  await dialog.getByRole("button", { name: "Hand over" }).click();
  await expect(admin.getByRole("status", { name: "Device assigned" })).toContainText(
    `Handed ${tag} to ${c.name}`,
  );
  await expect(main.getByRole("list", { name: "Handovers" })).toContainText(
    "Not yet",
  );

  // The employee acknowledges it and reports a problem.
  const employee = await as(browser, c.login);
  await employee.goto("/me/assets");
  const devices = employee.getByRole("list", { name: "Your devices" });
  await devices
    .getByRole("button", { name: `Acknowledge ${name} (${tag})` })
    .click({ timeout: 15_000 });
  await expect(employee.getByRole("status", { name: "Device acknowledged" })).toContainText(
    `you acknowledged ${name}`,
  );
  await employee
    .getByRole("button", { name: `Report a problem with ${tag}` })
    .click();
  dialog = employee.getByRole("dialog", { name: "Ask IT" });
  await dialog.getByLabel(/^Details/).fill(`Fan noise on ${tag}`);
  await dialog.getByRole("button", { name: "Send to IT" }).click();
  await expect(employee.getByRole("status", { name: "Request sent" })).toContainText(
    `Sent to IT: repair for ${tag}`,
  );

  // The administrator approves the request, then records the return.
  await admin.goto("/assets/requests");
  const row = admin.getByRole("row").filter({ hasText: `Fan noise on ${tag}` });
  await row
    .getByRole("button", { name: /^Approve:/ })
    .click({ timeout: 15_000 });
  dialog = admin.getByRole("dialog");
  await dialog
    .getByLabel(/^Note for the person/)
    .fill("Bring it to the IT desk");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByRole("status", { name: "Request updated" })).toContainText(
    "request is now: approved",
  );
  await admin.goto("/assets");
  await admin.getByRole("searchbox", { name: "Search" }).fill(tag);
  await admin.getByRole("link", { name, exact: true }).click({ timeout: 15_000 });
  await expect(
    admin.getByRole("main").getByRole("list", { name: "Handovers" }),
  ).not.toContainText("Not yet", { timeout: 15_000 });
  await admin.getByRole("button", { name: "Record return" }).click();
  dialog = admin.getByRole("dialog", { name: `Record the return of ${tag}` });
  await dialog.getByLabel(/^Note/).fill("Returned for repair");
  await dialog.getByRole("button", { name: "Record return" }).click();
  await expect(admin.getByRole("status", { name: "Return recorded" })).toContainText(
    `Recorded the return of ${tag}.`,
  );
  await expect(admin.getByRole("main")).toContainText("In stock");
  await expect(
    admin.getByRole("main").getByRole("list", { name: "Handovers" }),
  ).toContainText("Returned for repair");

  // The employee no longer holds it, and sees the request approved with IT's note.
  await employee.reload();
  await expect(
    employee.getByRole("table", { name: "My requests" }),
  ).toContainText("IT: Bring it to the IT desk", { timeout: 15_000 });
  await expect(employee.getByRole("main")).not.toContainText(`${tag} · Serial`);
  await signOut(employee, c.name);
});
