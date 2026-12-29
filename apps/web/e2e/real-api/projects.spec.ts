import { expect, test, type Page } from "@playwright/test";

// Clients & projects against the real API (12-01, 12-02; PRJ-001 to PRJ-003, BR-PRJ-001; IMP-134): an
// administrator with all-branch project and billing access adds a client and a billable
// project, assigns a colleague (billing must be chosen), sees that the assignment has no rate
// yet, sets one, and reads it back. Each browser project works in its own company (seeded by
// apitest.SeedBrowser). The administrator is Pranav Projects (projects@), an account of his own
// (IMP-184, KL-115). Synthetic data only; codes carry the run so reruns stay distinct.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "projects@tenant-a.example", person: "Asha A · ATS-000001", name: "Asha A" }
    : { admin: "projects@tenant-b.example", person: "Bala B · TBX-000001", name: "Bala B" };

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("an administrator adds a client and a project, assigns someone and sets a rate", async ({ page }, info) => {
  test.setTimeout(120_000);
  const c = company(info.project.name);
  const run = `${info.project.name.startsWith("desktop") ? "D" : "M"}${Date.now() % 1000000}`;
  await signIn(page, c.admin);
  await expect(page).toHaveURL(/\/$/);

  // A client from the directory (IMP-134): the code is made from the name; the contact is checked.
  await page.goto("/projects?tab=clients");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Add client" }).click({ timeout: 15_000 });
  const addClient = page.getByRole("dialog", { name: "Add client" });
  await addClient.getByLabel("Client name").fill(`Client ${run}`);
  await expect(addClient.getByLabel("Client code")).toHaveValue(`CLIENT-${run}`);
  await addClient.getByLabel("Email").fill("not-an-email");
  await addClient.getByRole("button", { name: "Add client" }).click();
  await expect(addClient.getByText("Enter a valid email.")).toBeVisible();
  await addClient.getByLabel("Email").fill("client-contact@tenant-a.example");
  await addClient.getByLabel("Name", { exact: true }).fill("Sunita Rao");
  await addClient.getByRole("button", { name: "Add client" }).click();
  await expect(main.getByRole("table", { name: "Clients" })).toContainText(`Client ${run}`, { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Clients" })).toContainText("Sunita Rao");

  // A billable project in three steps, with a budget.
  await page.goto("/projects");
  await main.getByRole("button", { name: "New project" }).click({ timeout: 15_000 });
  const add = page.getByRole("dialog", { name: "New project" });
  await add.getByLabel("Project name").fill(`Portal ${run}`);
  await add.getByLabel("Client", { exact: true }).selectOption({ label: `Client ${run}` });
  await add.getByLabel("Project code").fill(`P${run}`);
  await add.getByRole("radio", { name: "Billable", exact: true }).click();
  await add.getByRole("tab", { name: /Schedule & budget/ }).click();
  await add.getByLabel("Start date").fill("2026-01-01");
  await add.getByLabel("Budgeted hours").fill("400");
  await add.getByRole("button", { name: "Create project" }).click();
  await expect(main.getByRole("table", { name: "Projects" })).toContainText(`Portal ${run}`, { timeout: 15_000 });

  // Its sheet, then its page for assignments and rates.
  await main.getByRole("button", { name: `Open Portal ${run}` }).click();
  const sheet = page.getByRole("dialog", { name: `Portal ${run}` });
  await expect(sheet).toContainText("400 h");
  await sheet.getByRole("link", { name: "Billing and rates" }).click();
  await expect(main.getByRole("heading", { level: 1, name: `Portal ${run}` })).toBeVisible({ timeout: 15_000 });
  // An assignment: billing has no default.
  await main.getByRole("button", { name: "Assign someone" }).click();
  const assign = page.getByRole("dialog");
  await assign.getByLabel("Person", { exact: true }).selectOption({ label: c.person });
  await assign.getByLabel("Start date").fill("2026-01-01");
  await assign.getByLabel("Allocation (%)").fill("50");
  await assign.getByRole("button", { name: "Assign" }).click();
  await expect(assign.getByText("Say whether the work is billable.")).toBeVisible();
  await assign.getByLabel("Billing").selectOption("true");
  await assign.getByRole("button", { name: "Assign" }).click();
  await expect(main.getByRole("table", { name: "Assignments" })).toContainText(c.name);

  // No rate yet; set one from 1 Jan 2026 and read it back.
  const rates = main.getByRole("table", { name: "Billing rates" });
  await expect(rates).toContainText("No rate: earns nothing");
  await rates.getByRole("button", { name: /Set rate/ }).click();
  const rate = page.getByRole("dialog");
  await rate.getByLabel("Starts on").fill("2026-01-01");
  await rate.getByLabel("Hourly rate").fill("1500");
  await rate.getByRole("button", { name: "Set rate" }).click();
  await expect(rates).toContainText("₹1,500.00 / hour");
  await rates.getByRole("button", { name: /History/ }).click();
  await expect(rates.getByRole("list", { name: "Rate history" })).toContainText("1 Jan 2026 – present");

  // The assignment shows on the directory's Assignments tab.
  await page.goto("/projects?tab=assignments");
  await main.getByRole("searchbox", { name: "Search people or projects" }).fill(`Portal ${run}`, { timeout: 15_000 });
  await expect(main.getByRole("table", { name: "Assignments" })).toContainText(c.name);
});
