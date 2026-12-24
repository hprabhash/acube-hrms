import { expect, test, type Page } from "@playwright/test";
import { API_ORIGIN } from "../../playwright.real-api.config";

// Google sign-in against the real API and a local test sign-in provider that stands in for
// Google (IMP-149; AUTH-002, AUTH-003; googlefake, started by the browser-test server). No real
// Google client or network call. Each journey invites its own fictional account, so it shares no
// account with the other journeys (KL-115).
async function invite(email: string, displayName: string): Promise<string> {
  const res = await fetch(`${API_ORIGIN}/__e2e/invite`, {
    method: "POST",
    headers: { "X-E2E-Shutdown": process.env.ACUBE_E2E_SHUTDOWN_TOKEN ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ email, displayName }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

/** Plays the person at the test provider's page: types the Google email and continues. */
async function atProvider(page: Page, email: string) {
  await expect(page.getByRole("heading", { name: "Test sign-in provider" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
}

async function signOutHere(page: Page) {
  await page.context().clearCookies();
}

test("accepts an invitation with Google, then signs in with Google", async ({ page }, info) => {
  // A long journey: the budget of the other long journeys, not the 30-second default (IMP-184).
  test.setTimeout(120_000);
  const email = `google-invitee-${info.project.name}@tenant-a.example`;
  const token = await invite(email, "Gauri G");
  await page.goto(`/invitation#token=${token}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Join Tenant A Pvt Ltd");
  await main.getByRole("link", { name: "Accept with Google" }).click();
  await atProvider(page, email.toUpperCase()); // the email matches ignoring case
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/me/profile/security");
  const card = page.getByRole("main").getByRole("region", { name: "Google account" });
  await expect(card.getByText("Linked", { exact: true })).toBeVisible();
  // Google is this account's only way to sign in, so it stays linked.
  await expect(card.getByText(/only way to sign in/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Unlink" })).toHaveCount(0);

  await signOutHere(page);
  await page.goto("/sign-in");
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click();
  await atProvider(page, email);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/me/profile/security");
  await expect(page.getByRole("main")).toContainText("Gauri G");
});

test("links Google from Profile after the password, and a Google account nobody linked gets the generic error", async ({
  page,
}, info) => {
  // A long journey: the budget of the other long journeys, not the 30-second default, which the
  // whole suite on a loaded machine exceeded (IMP-184).
  test.setTimeout(120_000);
  const email = `google-linker-${info.project.name}@tenant-a.example`;
  const password = "Hari-First-Password-7";
  const token = await invite(email, "Hari H");
  await page.goto(`/invitation#token=${token}`);
  const main = page.getByRole("main");
  await main.getByLabel("New password").fill(password);
  await main.getByLabel("Confirm password").fill(password);
  await main.getByRole("button", { name: "Activate account" }).click();
  // Since Z-51f (IMP-363) a new account lands on "Get ready for day one", not the dashboard.
  await expect(page).toHaveURL(/\/welcome$/);

  await page.goto("/me/profile/security");
  const card = page.getByRole("main").getByRole("region", { name: "Google account" });
  await expect(card.getByText("Not linked", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Link Google account" }).click();
  await card.getByLabel("Current password").fill("wrong-password-1");
  await card.getByRole("button", { name: "Continue to Google" }).click();
  await expect(card.getByText("That password isn't right")).toBeVisible();
  await card.getByLabel("Current password").fill(password);
  await card.getByRole("button", { name: "Continue to Google" }).click();
  await atProvider(page, email);
  await expect(page).toHaveURL(/\/me\/profile\/security/);
  await expect(card.getByText("Google account linked")).toBeVisible();
  await expect(card.getByText(email)).toBeVisible();

  // An email or domain never signs anyone in: this Google account is linked to no one.
  await signOutHere(page);
  await page.goto("/sign-in");
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click();
  await atProvider(page, `nobody-${info.project.name}@tenant-a.example`);
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Couldn't sign you in with Google");

  // The linked one signs in, and unlinks with the password.
  await page.getByRole("main").getByRole("link", { name: "Continue with Google" }).click();
  await atProvider(page, email);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/me/profile/security");
  await card.getByRole("button", { name: "Unlink" }).click();
  await card.getByLabel("Current password").fill(password);
  await card.getByRole("button", { name: "Unlink Google account" }).click();
  await expect(page.getByRole("main").getByText("Google account unlinked. Your other sessions were signed out.")).toBeVisible();
  await expect(card.getByText("Not linked", { exact: true })).toBeVisible();
});
