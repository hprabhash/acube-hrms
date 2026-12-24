import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { API_ORIGIN } from "../../playwright.real-api.config";

// Accept invitation against the real API (16-03-c1; HR-005, AUTH-010): the emailed link shows
// who it is for, sets the first password and signs the person in; the token leaves the address
// bar, and the used link is then the generic dead link. Synthetic data only.
async function invite(email: string, displayName: string, twoStep = false): Promise<string> {
  const res = await fetch(`${API_ORIGIN}/__e2e/invite`, {
    method: "POST",
    headers: { "X-E2E-Shutdown": process.env.ACUBE_E2E_SHUTDOWN_TOKEN ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ email, displayName, twoStep }),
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
  // Since Z-51f (IMP-363) a new account lands on "Get ready for day one", not the dashboard.
  await expect(page).toHaveURL(/\/welcome$/);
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

/** RFC 6238 code for a base32 key: SHA-1, 6 digits, 30 seconds (BR-SEC-TOTP). */
function totp(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}

// Z-13 (KL-68, KL-62; 16-03-c1 states 2 and 3): an invitee whose role requires two-step goes
// from accepting straight to setting it up (a QR code and the key), saves the recovery codes,
// and lands home with no prompt left.
test("a privileged invitee sets up two-step right after accepting", async ({ page }, info) => {
  test.setTimeout(120_000);
  const email = `lead-${info.project.name}@tenant-a.example`;
  const password = "Lead-First-Password-5";
  const token = await invite(email, "Lakshmi L", true);
  await page.goto(`/invitation#token=${token}`);
  const main = page.getByRole("main");
  await main.getByLabel("New password").fill(password);
  await main.getByLabel("Confirm password").fill(password);
  await main.getByRole("button", { name: "Activate account" }).click();
  await expect(page).toHaveURL(/\/setup\/two-step$/);
  await expect(main.getByRole("heading", { name: "Set up two-step verification" })).toBeVisible();
  // D-04: the server may ask for the password again before a new authenticator.
  const qr = main.getByRole("img", { name: "QR code to scan with your authenticator app" });
  const current = main.getByLabel("Current password");
  await expect(qr.or(current)).toBeVisible();
  if (await current.isVisible()) {
    await current.fill(password);
    await main.getByRole("button", { name: "Continue" }).click();
  }
  await expect(qr).toBeVisible();
  const key = (await main.locator("span.font-mono").first().innerText()).replace(/\s+/g, "");
  await main.getByLabel("6-digit code").fill(totp(key));
  await main.getByRole("button", { name: "Verify and continue" }).click();
  await expect(main.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  await main.getByRole("button", { name: "I've saved my codes" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("region", { name: "Set up two-step verification" })).toHaveCount(0);
});

