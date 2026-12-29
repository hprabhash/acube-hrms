import { expect, test, type Browser, type Page } from "@playwright/test";

// Family members and nominations against the real API (Z-22c, IMP-251): Devi adds a family member on
// My profile › Family and nominates them for group insurance at 100%, which files the nomination for
// HR; HR finds her and sees the member and the nominee on her Family tab; Devi removes the
// nomination and the member again, so the spec can run again. Each browser project works in its own
// company (apitest.SeedBrowser). HR is Dina Documents (docs@), an account of her own (IMP-184,
// KL-115). Fictional people only.
const PASSWORD = "Correct-Horse-Battery-9";

const company = (project: string) =>
  project.startsWith("desktop")
    ? { employee: "devi@tenant-a.example", hr: "docs@tenant-a.example" }
    : { employee: "devi@tenant-b.example", hr: "docs@tenant-b.example" };

async function as(browser: Browser, identifier: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  return page;
}

test("Devi adds a family member and nominates them; HR sees the nomination", async ({ browser }, info) => {
  test.setTimeout(150_000);
  const c = company(info.project.name);
  const name = `Kiran Devi ${Date.now() % 100000}`;

  const devi = await as(browser, c.employee);
  await devi.goto("/me/profile/family");
  const members = devi.getByRole("region", { name: "Family members" });
  await members.getByRole("button", { name: "Add a family member" }).click({ timeout: 15_000 });
  const add = devi.getByRole("dialog", { name: "Add a family member" });
  await add.getByLabel("Full name").fill(name);
  await add.getByLabel("Relation").selectOption("sibling");
  await add.getByLabel("Date of birth").fill("1995-03-14");
  await add.getByRole("button", { name: "Add member" }).click();
  await expect(devi.getByRole("status").filter({ hasText: `${name} added` })).toBeVisible({ timeout: 15_000 });
  await expect(members.getByText(`${name} · Sibling`)).toBeVisible();

  const nominations = devi.getByRole("region", { name: "Nominations" });
  await nominations.getByRole("button", { name: /^(Add|Change) Group insurance nominees$/ }).click();
  const nominate = devi.getByRole("dialog", { name: "Group insurance nominees" });
  for (const remove of await nominate.getByRole("button", { name: /^Remove nominee/ }).all()) await remove.click();
  await nominate.getByRole("button", { name: "Add a nominee" }).click();
  await nominate.getByLabel("Family member, nominee 1").selectOption({ label: `${name} (sibling)` });
  await nominate.getByLabel("Share %, nominee 1").fill("100");
  await nominate.getByRole("button", { name: "Save nominees" }).click();
  await expect(devi.getByRole("status").filter({ hasText: "Group insurance nominee saved" })).toBeVisible({ timeout: 15_000 });
  await expect(nominations).toContainText(`Group insurance · ${name}`);
  await expect(nominations).toContainText("HR to verify by");

  const hr = await as(browser, c.hr);
  const hm = hr.getByRole("main");
  await hr.goto("/hr/employees");
  await hm.getByLabel("Search employees").fill("Devi");
  await hm.getByLabel("Search employees").press("Enter");
  // The table, or the cards under 720px (UX-B-014): both are named Employees. Exact, so "View Devi D" is not matched.
  await hm.getByLabel("Employees", { exact: true }).getByRole("link", { name: "Devi D", exact: true }).click({ timeout: 15_000 });
  await hm.getByRole("tab", { name: "Family" }).click({ timeout: 15_000 });
  await expect(hm.getByRole("region", { name: "Family members" })).toContainText(`${name} · Sibling`, { timeout: 15_000 });
  await expect(hm.getByRole("region", { name: "Nominations" })).toContainText(`Group insurance · ${name}`);

  // Clean up: the nomination, then the member.
  await nominations.getByRole("button", { name: "Change Group insurance nominees" }).click();
  const again = devi.getByRole("dialog", { name: "Group insurance nominees" });
  await again.getByRole("button", { name: "Remove nominee 1" }).click();
  await again.getByRole("button", { name: "Save nominees" }).click();
  await expect(nominations.getByRole("button", { name: "Add Group insurance nominees" })).toBeVisible({ timeout: 15_000 });
  await members.getByRole("button", { name: `Remove ${name}` }).click();
  await devi.getByRole("dialog", { name: `Remove ${name}` }).getByRole("button", { name: "Remove" }).click();
  await expect(devi.getByRole("status").filter({ hasText: `${name} removed.` })).toBeVisible({ timeout: 15_000 });
});
