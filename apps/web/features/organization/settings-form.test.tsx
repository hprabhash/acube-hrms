// Settings · security (15-01-c1; ORG-003, BR-SEC-001): the approved security settings,
// saved together with If-Match; only changed values are sent; refusals land on fields.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";
import { axeViolations } from "@/test/axe";
import { SecuritySettingsForm } from "./settings-form";

const settings = {
  passwordMinLength: 12,
  lockoutThreshold: 5,
  lockoutWindowMinutes: 15,
  lockoutDurationMinutes: 15,
  otpMaxAttempts: 3,
  otpLockMinutes: 15,
  idleTimeoutPrivilegedMinutes: 30,
  idleTimeoutMinutes: 480,
  absoluteSessionHours: 12,
  keepSignedInDays: 30,
  trustedDeviceDays: 30,
  updatedAt: "2026-12-05T00:00:00Z",
};

function api(onPatch?: (c: Call) => Reply) {
  let current = { ...settings };
  return routedApi((c) => {
    if (c.method === "GET") return [200, current, { etag: '"7"' }];
    if (onPatch) return onPatch(c);
    current = { ...current, ...(c.body as object), updatedAt: "2026-12-11T05:00:00Z" };
    return [200, current, { etag: '"8"' }];
  });
}

const render_ = (a: ReturnType<typeof api>, canManage = true) =>
  render(<SecuritySettingsForm api={a.api} canManage={canManage} timeZone="Asia/Kolkata" />);

describe("SecuritySettingsForm", () => {
  it("shows the settings in their groups with units and the last change", async () => {
    const { container } = render_(api());
    const passwords = await screen.findByRole("group", { name: /Passwords/ });
    expect((within(passwords).getByLabelText("Minimum length") as HTMLInputElement).value).toBe("12");
    expect((within(screen.getByRole("group", { name: /Sessions/ })).getByLabelText("Idle limit, other roles") as HTMLInputElement).value).toBe("480");
    expect(screen.getByText(/Last changed 5 Dec 2026, 05:30/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("saves only the changed values with the ETag and confirms", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "14");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("They apply to new sign-ins and sessions.");
    const patch = a.calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ passwordMinLength: 14 });
    expect(patch.headers.get("if-match")).toBe('"7"');
  });

  it("checks numbers before saving and summarises the fields to fix", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "8");
    const attempts = screen.getByLabelText("Failed attempts");
    await user.clear(attempts);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Enter a number from 12 to 128.")).toBeTruthy();
    expect(min.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toMatch("2 fields need attention");
    expect(a.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  it("puts the API's range refusal on its field", async () => {
    const user = userEvent.setup();
    const a = api(() => [422, { status: 422, errors: [{ pointer: "/idleTimeoutMinutes", code: "out_of_range" }] }]);
    render_(a);
    const idle = await screen.findByLabelText("Idle limit, other roles");
    await user.clear(idle);
    await user.type(idle, "400"); // within the screen's limits; the server refuses it here
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Idle limit, other roles is outside the allowed range.")).toBeTruthy();
  });

  it("explains a change made by someone else", async () => {
    const user = userEvent.setup();
    render_(api(() => [412, { status: 412 }]));
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "13");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findByRole("alert")).textContent).toMatch("Someone else changed these settings");
  });

  it("discards edits", async () => {
    const user = userEvent.setup();
    render_(api());
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "20");
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect((min as HTMLInputElement).value).toBe("12");
  });

  it("does nothing on save with no changes", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    await screen.findByLabelText("Minimum length");
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is view only without organization.settings.manage", async () => {
    render_(api(), false);
    const min = await screen.findByLabelText("Minimum length");
    expect((min as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText("You can see these settings but not change them.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("holds each value to the approved BR-SEC-001 limits", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    const within_ = await screen.findByLabelText("Within");
    await user.clear(within_);
    await user.type(within_, "5");
    const attempts = screen.getByLabelText("Failed attempts");
    await user.clear(attempts);
    await user.type(attempts, "6");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Enter a whole number of 15 or more.")).toBeTruthy();
    expect(screen.getByText("Enter a number from 1 to 5.")).toBeTruthy();
    expect(a.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  it("shows an error when the settings come without a version", async () => {
    const { api: client } = routedApi(() => [200, settings]);
    render(<SecuritySettingsForm api={client} canManage timeZone="Asia/Kolkata" />);
    expect((await screen.findByRole("alert")).textContent).toMatch("Something went wrong");
  });
});

// Z-52e (KL-121): an org admin's lock shows before a save, and the form is view-only.
describe("SecuritySettingsForm locked", () => {
  it("shows the lock and offers no save", async () => {
    const { api: client } = routedApi((c) => (c.url === "/policy-settings" ? [200, lockedArea("organization")] : [200, settings, { etag: '"7"' }]));
    render(<SecuritySettingsForm api={client} canManage timeZone="Asia/Kolkata" />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.queryByText("View only")).toBeNull();
  });
});
