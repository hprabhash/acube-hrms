import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Custom roles against the real API (D-02b, Z-12; KL-78): an organization administrator, signed in
// with two-step, creates a role from Project manager (no sensitive permission, so it applies at
// once), sees it marked custom with the base role's permissions, and retires it while no one holds
// it. A base with a sensitive permission waiting for a second administrator is covered by
// TestCustomRoles. Each project works in its own company (seeded by apitest.SeedBrowser:
// rolesadmin@, this journey's own). Synthetic data only.
const PASSWORD = "Correct-Horse-Battery-9";
const KEY = "ONSWG4TFORZW64TPNRSXGYLENVUW4ZDB"; // apitest.RolesAdminTOTP: fictional

const admin = (project: string) => `rolesadmin@${project.startsWith("desktop") ? "tenant-a" : "tenant-b"}.example`;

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

async function signIn(page: Page, identifier: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email or employee ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Authenticator code").fill(totp(KEY));
  await page.getByRole("button", { name: "Verify" }).click();
}

test("an administrator creates and retires a custom role", async ({ page }, info) => {
  test.setTimeout(120_000);
  await signIn(page, admin(info.project.name));
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin/users?tab=roles");
  const main = page.getByRole("main");
  const name = `Delivery lead ${info.project.name}`;

  await main.getByRole("button", { name: "New custom role" }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog", { name: "New custom role" });
  await dialog.getByLabel("Role name").fill(name);
  await dialog.getByLabel("Start from").selectOption({ label: "Project manager" });
  await dialog.getByLabel(/What is it for/).fill("Leads client delivery");
  await dialog.getByRole("button", { name: "Create role" }).click();
  // Outcomes are toasts (D-68), outside the page's main region.
  await expect(page.getByRole("status", { name: "Role created" })).toContainText(`${name} created. Based on Project manager. Assign people from the list.`);

  const role = main.getByRole("region", { name, exact: true });
  await expect(role).toContainText("Custom");
  await expect(role).toContainText("Leads client delivery");
  await expect(role.getByRole("table", { name: `Permissions in the ${name} role` }).getByRole("row", { name: /projects\.master\.view/ })).toBeVisible();

  await role.getByRole("button", { name: `Retire ${name}` }).click();
  await page.getByRole("dialog", { name: `Retire ${name}?` }).getByRole("button", { name: "Retire role" }).click();
  await expect(page.getByRole("status", { name: "Role retired" })).toContainText(`${name} retired.`);
  await expect(main.getByRole("list", { name: "Roles" }).getByRole("listitem").last()).toContainText("Retired");
});
