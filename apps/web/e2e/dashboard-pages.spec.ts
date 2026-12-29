import { expect, test } from "@playwright/test";
import { expectClean, signInAs } from "./checks";

// The dashboard at every size and theme (01-01; IMP-071): layout and accessibility over
// e2e/mock-api.mjs data. Each card reads an endpoint that its module's own specs cover.
const EVIDENCE = "../../.project/implementation/evidence/dashboard";

test("dashboard", async ({ page }, info) => {
  test.setTimeout(60_000);
  await signInAs(page, "e2e-employee");
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", {
      level: 1,
      name: /^Good (morning|afternoon|evening), Divya$/,
    }),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: /Leave balance/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    main.getByRole("link", { name: /Timesheet this week/ }),
  ).toBeVisible();
  for (const name of [
    "Today",
    "Next holiday",
    "Timesheets & requests",
    "Assigned projects",
    "Pinned announcements",
    "Recent notifications",
  ])
    await expect(main.getByRole("region", { name })).toBeVisible();
  await expect(
    main
      .getByRole("region", { name: "Today" })
      .getByRole("button", { name: /^Check (in|out)$/ }),
  ).toBeVisible();
  await expect(main.getByRole("status")).toHaveCount(0, { timeout: 15_000 });
  await expectClean(page);
  await page.screenshot({
    path: `${EVIDENCE}/${info.project.name}-employee.png`,
    fullPage: true,
  });
});
