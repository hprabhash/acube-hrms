import { expect, test } from "@playwright/test";
import { API_ORIGIN } from "../../playwright.real-api.config";

// Accept invitation against the real API (16-03-c1; HR-005, AUTH-010): the emailed link shows
// who it is for, sets the first password and signs the person in; the token leaves the address
// bar, and the used link is then the generic dead link. Synthetic data only.
async function invite(email: string, displayName: string): Promise<string> {
  const res = await fetch(`${API_ORIGIN}/__e2e/invite`, {
    method: "POST",
    headers: { "X-E2E-Shutdown": process.env.ACUBE_E2E_SHUTDOWN_TOKEN ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ email, displayName }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

test("accepts an invitation, signs in, and the link then stops working", async ({ page }, info) => {
  // The budget of the other long journeys, not the 30-second default (IMP-184).
  test.setTimeout(120_000);
  const email = `invitee-${info.project.name}@tenant-a.example`;
  const token = await invite(email, "Divya D");
  await page.goto(`/invitation#token=${token}`);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Join Tenant A Pvt Ltd");
  await expect(main).toContainText(email);
  expect(page.url()).not.toContain("token");
  await main.getByLabel("New password").fill(email);
  await main.getByLabel("Confirm password").fill(email);
  await main.getByRole("button", { name: "Activate account" }).click();
  await expect(main.getByText("Don't use your email address as your password.")).toBeVisible();
  await main.getByLabel("New password").fill("Divya-First-Password-5");
  await main.getByLabel("Confirm password").fill("Divya-First-Password-5");
  await main.getByRole("button", { name: "Activate account" }).click();
  await expect(page).toHaveURL(/\/$/);
  // Signed in as the new account: the profile shows its name at every width.
  await page.goto("/me/profile/security");
  await expect(page.getByRole("main")).toContainText("Divya D");

  await page.goto(`/invitation#token=${token}`);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This invitation link can't be used");
});

test("a malformed invitation link says so without asking the server", async ({ page }) => {
  await page.goto("/invitation#token=short");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This invitation link can't be used");
});
