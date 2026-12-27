import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// On duty on My attendance (UX-A-034; owner decision D-82) at every size and theme: the requests with a
// worst-case long place and a part day, and the Request on duty drawer for part of a day. Layout and
// accessibility over e2e/mock-api.mjs data; behaviour is covered by the component tests and the API's
// integration tests.
const EVIDENCE = "../../.project/implementation/evidence/on-duty";

test("On duty on My attendance", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/attendance");
  const section = page.getByRole("main").getByRole("region", { name: "On duty" });
  const table = section.getByRole("table", { name: "My on-duty requests" });
  await expect(table).toContainText("Northwind Traders regional distribution centre", { timeout: 15_000 });
  await expect(table).toContainText("18 Dec 2026, 14:00–17:30");
  await expect(section.getByRole("button", { name: /^Withdraw on duty for 29 Dec 2026/ })).toBeVisible();
  await expectClean(page);
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-list.png`, fullPage: true });
  await section.getByRole("button", { name: "Request on duty" }).click();
  const dialog = page.getByRole("dialog", { name: "Request on duty" });
  await dialog.getByText("Part of a day", { exact: true }).click();
  await expect(dialog.getByLabel(/^From time/)).toBeVisible();
  await expect(dialog.getByLabel(/^To time/)).toBeVisible();
  await expectClean(page);
  await page.screenshot({ path: `${EVIDENCE}/${info.project.name}-drawer.png` });
});
