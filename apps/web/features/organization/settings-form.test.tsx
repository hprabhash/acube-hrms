// Settings · security (15-01-c1; ORG-003, BR-SEC-001): the approved security settings,
// saved together with If-Match; only changed values are sent; refusals land on fields.
import { render, screen, waitFor, within } from "@testing-library/react";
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

  // UX-B-036: the save bar is there only while something is unsaved (Settings.dc.html L1208-1214), so
  // with no changes there is no save to press, and Enter in a field sends nothing.
  it("does nothing on save with no changes", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    const min = await screen.findByLabelText("Minimum length");
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    await user.type(min, "{Enter}");
    expect(a.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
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

// UX-B-036 (Settings.dc.html L1168-1214): one section card with its count and "Undo changes", rows
// with the label on the left and the control on the right, a marker on each edited field that undoes
// it, and the save bar at the bottom while something is unsaved.
describe("SecuritySettingsForm layout (UX-B-036)", () => {
  it("is one section card with its header, groups and rows", async () => {
    const { container } = render_(api());
    const card = await screen.findByRole("region", { name: "Security" });
    expect(within(card).getByRole("heading", { level: 2, name: "Security" })).toBeTruthy();
    expect(within(card).getByText("11 settings")).toBeTruthy();
    expect((within(card).getByRole("button", { name: "Undo changes" }) as HTMLButtonElement).disabled).toBe(true);
    // Every group is inside the one card, with a legend that can be seen.
    const groups = within(card).getAllByRole("group");
    expect(groups.map((g) => g.querySelector("legend")!.textContent)).toEqual([
      "Passwords · Applies when a password is next set",
      "Sign-in lockout · Counts failed attempts per email or employee ID",
      "Two-step verification · Required for org admin, HR and payroll (fixed policy)",
      "Sessions · Applies to new sign-ins and sessions",
    ]);
    expect(groups[0]!.querySelector("legend")!.className).not.toMatch(/sr-only/);
    // A row: the label and hint, then the control with its unit.
    const row = within(card).getByLabelText("Minimum length").closest("[data-row]")!;
    expect(row.textContent).toContain("12 to 128.");
    expect(row.textContent).toContain("characters");
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks an edited field, counts it, and undoes it from the marker", async () => {
    const user = userEvent.setup();
    const a = api();
    render_(a);
    const min = await screen.findByLabelText("Minimum length");
    expect(screen.queryByRole("button", { name: /Edited · undo/ })).toBeNull();
    await user.clear(min);
    await user.type(min, "14");
    const attempts = screen.getByLabelText("Failed attempts");
    await user.clear(attempts);
    await user.type(attempts, "4");
    expect(screen.getByText("11 settings · 2 edited")).toBeTruthy();
    const row = within(min.closest<HTMLElement>("[data-row]")!);
    expect(min.closest("[data-row]")!.getAttribute("data-edited")).toBe("true");
    await user.click(row.getByRole("button", { name: "Edited · undo", description: "Minimum length" }));
    expect((min as HTMLInputElement).value).toBe("12");
    expect(min.closest("[data-row]")!.getAttribute("data-edited")).toBeNull();
    expect(screen.getByText("11 settings · 1 edited")).toBeTruthy();
    // The other edit is untouched, and focus is not lost with the marker.
    expect((attempts as HTMLInputElement).value).toBe("4");
    expect(document.activeElement).toBe(min);
    expect(a.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
  });

  it("shows the save bar at the bottom while something is unsaved", async () => {
    const user = userEvent.setup();
    const a = api();
    const { container } = render_(a);
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "14");
    const bar = screen.getByRole("region", { name: "Unsaved changes" });
    expect(bar.textContent).toContain("1 unsaved change");
    expect(bar.textContent).not.toContain("1 unsaved changes");
    expect(within(bar).getByRole("button", { name: "Discard" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Save changes" })).toBeTruthy();
    // After every group.
    const lastGroup = screen.getAllByRole("group").at(-1)!;
    expect(lastGroup.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(bar).getByRole("button", { name: "Save changes" }));
    await screen.findByRole("status", { name: "Settings saved" });
    // What is sent is unchanged: only the changed value, with the version.
    const patch = a.calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ passwordMinLength: 14 });
    expect(patch.headers.get("if-match")).toBe('"7"');
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
  });

  it("says to fix the values in the bar when a value is refused", async () => {
    const user = userEvent.setup();
    render_(api());
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "8");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("region", { name: "Unsaved changes" }).textContent).toContain("Fix the highlighted values");
  });

  it("Undo changes in the header puts every value back", async () => {
    const user = userEvent.setup();
    render_(api());
    const min = await screen.findByLabelText("Minimum length");
    await user.clear(min);
    await user.type(min, "20");
    await user.click(screen.getByRole("button", { name: "Undo changes" }));
    expect((min as HTMLInputElement).value).toBe("12");
    expect(screen.getByText("11 settings")).toBeTruthy();
  });

  it("offers no undo or save to someone who can only view", async () => {
    render_(api(), false);
    await screen.findByLabelText("Minimum length");
    expect(screen.queryByRole("button", { name: "Undo changes" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edited · undo/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
  });
});

// UX-B-035 (Settings.dc.html L1084-1086, L2175-2178): the header's stat tiles are the figures every
// settings section shares (SettingsGlance, from GET /policy-settings; its own tests).
describe("SecuritySettingsForm header stats (UX-B-035)", () => {
  it("draws the page header with the shared settings figures", async () => {
    const areas = {
      data: [
        { area: "organization", title: "Security and sign-in", statutory: false, version: 3, source: "x", canEdit: true, canLock: true, changedBy: "Asha A", changedAt: "2026-12-05T00:00:00Z", lock: null },
        { area: "leave", title: "Leave settings and types", statutory: false, version: 1, source: "x", canEdit: true, canLock: true, changedBy: null, changedAt: null, lock: null },
      ],
    };
    const { api: client } = routedApi((c) => (c.url === "/policy-settings" ? [200, areas] : [200, settings, { etag: '"7"' }]));
    render(<SecuritySettingsForm api={client} canManage timeZone="Asia/Kolkata" header={{ title: "Settings", description: "Security settings for Acme." }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(screen.getByText("Security settings for Acme.")).toBeTruthy();
    await screen.findByLabelText("Minimum length");
    const stats = screen.getByRole("list", { name: "Settings at a glance" });
    await waitFor(() =>
      expect(within(stats).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Settings2Areas, each versioned and audited",
        "Last change5 Dec 2026Asha A · Security and sign-in",
      ]),
    );
    // Nothing the product has no data for: no branch overrides, no security checks.
    expect(screen.queryByText("Branch overrides")).toBeNull();
    expect(screen.queryByText("Security checks")).toBeNull();
  });

  // Settings.dc.html L2172: the header's "Audit log" action, for a reader of the audit log only.
  it("links to the audit log from the header when the reader may open it", async () => {
    const { unmount } = render(<SecuritySettingsForm api={api().api} canManage timeZone="Asia/Kolkata" header={{ title: "Settings", description: "Security settings for Acme.", auditLog: true }} />);
    const card = screen.getByRole("heading", { level: 1, name: "Settings" }).closest('[class~="rounded-[14px]"]') as HTMLElement;
    const link = within(card).getByRole("link", { name: "Audit log" });
    expect(link.getAttribute("href")).toBe("/audit");
    expect(link.querySelector("svg")).toBeTruthy();
    unmount();
    render(<SecuritySettingsForm api={api().api} canManage timeZone="Asia/Kolkata" header={{ title: "Settings", description: "Security settings for Acme." }} />);
    await screen.findByLabelText("Minimum length");
    expect(screen.queryByRole("link", { name: "Audit log" })).toBeNull();
  });

  it("keeps the header and the tiles' places while the settings load", () => {
    const { api: client } = routedApi(() => new Promise<Reply>(() => undefined));
    render(<SecuritySettingsForm api={client} canManage timeZone="Asia/Kolkata" header={{ title: "Settings", description: "Security settings for Acme." }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Settings at a glance" })).getAllByRole("listitem")).toHaveLength(2);
  });
});
