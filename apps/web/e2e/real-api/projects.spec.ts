import { expect, test, type Page } from "@playwright/test";

// Clients & projects against the real API (12-01, 12-02; PRJ-001 to PRJ-003, BR-PRJ-001): an
// administrator with all-branch project and billing access adds a client and a billable
// project, assigns a colleague (billing must be chosen), sees that the assignment has no rate
// yet, sets one, and reads it back. Each browser project works in its own company (seeded by
// apitest.SeedBrowser). Synthetic data only; codes carry the run so reruns stay distinct.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { admin: "orgadmin@tenant-a.example", person: "Asha A · ATS-000001", name: "Asha A" }
    : { admin: "orgadmin@tenant-b.example", person: "Bala B · TBX-000001", name: "Bala B" };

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

  // A client.
  await page.goto("/projects?tab=clients");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Add client" }).click({ timeout: 15_000 });
  const addClient = page.getByRole("dialog", { name: "Add client" });
  await addClient.getByLabel("Code").fill(`CL${run}`);
  await addClient.getByLabel("Name").fill(`Client ${run}`);
  await addClient.getByRole("button", { name: "Add client" }).click();
  await expect(main.getByRole("table", { name: "Clients" })).toContainText(`Client ${run}`);

  // A billable project for it; the new project's page opens.
  await page.goto("/projects");
  await main.getByRole("button", { name: "New project" }).click({ timeout: 15_000 });
  const add = page.getByRole("dialog", { name: "New project" });
  await add.getByLabel("Client").selectOption({ label: `Client ${run} · CL${run}` });
  await add.getByLabel("Code").fill(`P${run}`);
  await add.getByLabel("Name").fill(`Portal ${run}`);
  await add.getByLabel("Billing").selectOption("true");
  await add.getByLabel("Start date").fill("2026-01-01");
  await add.getByRole("button", { name: "Create project" }).click();
  await expect(main.getByRole("heading", { level: 2, name: `Portal ${run}` })).toBeVisible({ timeout: 15_000 });

  // An assignment: billing has no default.
  await main.getByRole("button", { name: "Assign someone" }).click();
  const assign = page.getByRole("dialog");
  await assign.getByLabel("Person").selectOption({ label: c.person });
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
});
