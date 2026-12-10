import { expect, test } from "@playwright/test";

// Sign-in, sign-out and password reset in a real browser against the real API
// (AUTH-004, AUTH-009, AUTH-011; KL-37). Synthetic fixtures only.
const PASSWORD = "Correct-Horse-Battery-9"; // set by the Go test server (newEnv)

test("signs in, reaches the app with an HttpOnly session cookie, and signs out", async ({ page, context }, info) => {
  const { identifier, name } = info.project.metadata as { identifier: string; name: string };
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);

  const cookie = (await context.cookies()).find((c) => c.name === "__Host-acube_session");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure).toBe(true);
  expect(await page.evaluate(() => document.cookie)).not.toContain("acube_session");

  // A signed-in visitor is sent on from sign-in.
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/$/);

  // Below 900px the sidebar is a sheet behind "Toggle navigation" (shell.spec.ts).
  if ((page.viewportSize()?.width ?? 0) < 900) await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("refuses unknown accounts and wrong passwords with one message", async ({ page }, info) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(`nobody-${info.project.name}@tenant-a.example`);
  await page.getByLabel("Password", { exact: true }).fill("Wrong-Horse-Battery-9");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("That email, employee ID or password isn't right");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
});

test("a reset request gets the same confirmation, account or not", async ({ page }, info) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByLabel("Email or employee ID").fill(`nobody-${info.project.name}@tenant-a.example`);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("If an active account matches");
});

test("a dead reset link says so, and the token leaves the address bar", async ({ page }) => {
  await page.goto(`/reset-password#token=${"A".repeat(43)}`);
  await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await page.getByLabel("New password", { exact: true }).fill("Brand-New-Pass-1");
  await page.getByLabel("Confirm password", { exact: true }).fill("Brand-New-Pass-1");
  await page.getByRole("button", { name: "Set password" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("This reset link can't be used");
});
