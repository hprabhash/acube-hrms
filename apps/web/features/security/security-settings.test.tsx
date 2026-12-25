// My profile · Security behaviour (01-11-c1; AUTH-011, AUTH-014; ADR-007
// re-authentication). The screen talks to the API only through
// security-client; these tests stub those calls and drive the screen with
// accessible queries and the keyboard.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import type { SessionSummary, TrustedDevice } from "./security-client";
import { SecuritySettings, TwoStepSetup, type SecurityActions } from "./security-settings";

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const current: SessionSummary = {
  id: "s-current",
  createdAt: "2026-12-08T03:32:00Z",
  lastSeenAt: "2026-12-08T04:00:00Z",
  keepSignedIn: false,
  current: true,
  userAgent: CHROME,
};
const phone: SessionSummary = {
  id: "s-phone",
  createdAt: "2026-12-01T14:45:00Z",
  lastSeenAt: "2026-12-07T16:10:00Z",
  keepSignedIn: true,
  current: false,
  userAgent: IPHONE,
};
const device: TrustedDevice = { id: "d-1", createdAt: "2026-12-01T04:00:00Z", expiresAt: "2026-12-31T04:00:00Z", userAgent: null };

type Mocked = { [K in keyof SecurityActions]: ReturnType<typeof vi.fn> & SecurityActions[K] };

function actions(overrides: Partial<SecurityActions> = {}): Mocked {
  return {
    listSessions: vi.fn(async () => ({ kind: "ok" as const, sessions: [current, phone] })),
    revokeSession: vi.fn(async () => ({ kind: "done" as const })),
    revokeOtherSessions: vi.fn(async () => ({ kind: "done" as const, revoked: 1 })),
    listDevices: vi.fn(async () => ({ kind: "ok" as const, devices: [device] })),
    forgetDevice: vi.fn(async () => ({ kind: "done" as const })),
    changePassword: vi.fn(async () => ({ kind: "done" as const })),
    startTotp: vi.fn(async () => ({
      kind: "started" as const,
      secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
      otpauthUri: "otpauth://totp/ACUBE%20HRMS:asha?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ACUBE%20HRMS",
    })),
    confirmTotp: vi.fn(async () => ({ kind: "enabled" as const, codes: ["code-aaaa-1111", "code-bbbb-2222"] })),
    regenerateCodes: vi.fn(async () => ({ kind: "codes" as const, codes: ["new-cccc-3333"] })),
    removeTotp: vi.fn(async () => ({ kind: "done" as const })),
    // IMP-149: the Google card (google-section.test.tsx covers it); here Google is not available.
    getGoogle: vi.fn(async () => ({
      kind: "ok" as const,
      identity: { linked: false, emailAtLink: null, linkedAt: null, available: false, hasPassword: true },
    })),
    startLink: vi.fn(async () => ({ kind: "error" as const })),
    unlink: vi.fn(async () => ({ kind: "error" as const })),
    ...overrides,
  } as Mocked;
}

function setup(a: Mocked = actions(), twoStepEnabled = false) {
  const onDone = vi.fn();
  const onSignedOut = vi.fn();
  const view = render(
    <SecuritySettings
      actions={a}
      timeZone="Asia/Kolkata"
      twoStepEnabled={twoStepEnabled}
      onRedirect={() => {}}
      onDone={onDone}
      onSignedOut={onSignedOut}
    />,
  );
  return { ...view, onDone, onSignedOut, user: userEvent.setup() };
}

const sessionsRegion = () => screen.getByRole("region", { name: "Signed-in sessions" });
const devicesRegion = () => screen.getByRole("region", { name: "Trusted browsers" });
const passwordRegion = () => screen.getByRole("region", { name: "Password" });
const twoStepRegion = () => screen.getByRole("region", { name: "Two-step verification" });

describe("SecuritySettings", () => {
  it("has no accessibility violations once loaded", async () => {
    const { container } = setup();
    await screen.findByText("Safari on iPhone");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps one polite live region on the page, so later messages are announced (M4)", async () => {
    setup();
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe("");
  });

  describe("focus on a problem (KL-66)", () => {
    it("moves focus to the alert after a failed sign-out", async () => {
      const { user } = setup(actions({ revokeSession: vi.fn(async () => ({ kind: "limited" as const, minutes: 3 })) }));
      await user.click(await screen.findByRole("button", { name: /^Sign out Safari on iPhone/ }));
      const alert = await screen.findByRole("alert");
      await waitFor(() => expect(document.activeElement).toBe(alert));
    });

    it("moves focus to the alert after a failed forget", async () => {
      const { user } = setup(actions({ forgetDevice: vi.fn(async () => ({ kind: "error" as const })) }));
      await user.click(await within(devicesRegion()).findByRole("button", { name: /^Forget/ }));
      const alert = await screen.findByRole("alert");
      await waitFor(() => expect(document.activeElement).toBe(alert));
    });

    it("moves focus to the alert after a server error on the password", async () => {
      const { user } = setup(actions({ changePassword: vi.fn(async () => ({ kind: "error" as const })) }));
      const region = passwordRegion();
      await user.click(within(region).getByRole("button", { name: "Change password" }));
      await user.type(within(region).getByLabelText("Current password"), "Old-Password-1");
      await user.type(within(region).getByLabelText("New password"), "Brand-New-Pass-42");
      await user.type(within(region).getByLabelText("Confirm new password"), "Brand-New-Pass-42");
      await user.click(within(region).getByRole("button", { name: "Save password" }));
      const alert = await screen.findByRole("alert");
      await waitFor(() => expect(document.activeElement).toBe(alert));
    });

    it("moves focus to the alert after a limit on two-step", async () => {
      const { user } = setup(actions({ startTotp: vi.fn(async () => ({ kind: "limited" as const, minutes: 5 })) }));
      const region = twoStepRegion();
      await user.click(await within(region).findByRole("button", { name: /^(Set up|Turn on)/ }));
      const alert = await screen.findByRole("alert");
      await waitFor(() => expect(document.activeElement).toBe(alert));
    });
  });

  describe("sessions", () => {
    it("moves focus to the sessions heading after a sign-out removes the row (M3)", async () => {
      const { user } = setup();
      await user.click(await screen.findByRole("button", { name: /^Sign out Safari on iPhone/ }));
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Signed-in sessions" })),
      );
    });

    it("lists sessions with this browser marked and a sign-out for the others", async () => {
      setup();
      const region = sessionsRegion();
      await within(region).findByText("Chrome on Windows");
      const rows = within(region).getAllByRole("listitem");
      expect(rows).toHaveLength(2);
      expect(within(rows[0]!).getByText("This browser")).toBeTruthy();
      expect(within(rows[0]!).getByText("Current")).toBeTruthy();
      expect(within(rows[0]!).queryByRole("button")).toBeNull();
      expect(within(rows[0]!).getByText(/8 Dec 2026, 09:02/)).toBeTruthy();
      expect(within(rows[1]!).getByText("Kept signed in")).toBeTruthy();
      expect(within(rows[1]!).getByRole("button", { name: /^Sign out Safari on iPhone, signed in 1 Dec 2026/ })).toBeTruthy();
    });

    it("signs another session out and says so", async () => {
      const a = actions();
      const { user } = setup(a);
      await user.click(await screen.findByRole("button", { name: /^Sign out Safari on iPhone, signed in 1 Dec 2026/ }));
      expect(a.revokeSession).toHaveBeenCalledWith("s-phone");
      await waitFor(() => expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1));
      expect(screen.getByRole("status").textContent).toContain("Signed out of Safari on iPhone");
    });

    it("signs out all other sessions at once and says how many (KL-65)", async () => {
      const a = actions();
      const { user } = setup(a);
      await user.click(await screen.findByRole("button", { name: "Sign out all other sessions" }));
      expect(a.revokeOtherSessions).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1));
      expect(within(sessionsRegion()).getByText("Current")).toBeTruthy();
      expect(screen.getByRole("status").textContent).toContain("Signed out of 1 other session.");
      expect(screen.queryByRole("button", { name: "Sign out all other sessions" })).toBeNull();
    });

    it("offers no sign-out of others when this is the only session (KL-65)", async () => {
      setup(actions({ listSessions: vi.fn(async () => ({ kind: "ok" as const, sessions: [current] })) }));
      expect(await screen.findByText("Current")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Sign out all other sessions" })).toBeNull();
    });

    it("keeps the list and explains a failed sign-out of others (KL-65)", async () => {
      const { user } = setup(actions({ revokeOtherSessions: vi.fn(async () => ({ kind: "limited" as const, minutes: 2 })) }));
      await user.click(await screen.findByRole("button", { name: "Sign out all other sessions" }));
      expect((await screen.findByRole("alert")).textContent).toContain("Try again in 2 minutes");
      expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(2);
    });

    it("drops a session that had already ended", async () => {
      const { user } = setup(actions({ revokeSession: vi.fn(async () => ({ kind: "gone" as const })) }));
      await user.click(await screen.findByRole("button", { name: /^Sign out Safari on iPhone, signed in 1 Dec 2026/ }));
      await waitFor(() => expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(1));
    });

    it("keeps the row and explains a failed sign-out", async () => {
      const { user } = setup(actions({ revokeSession: vi.fn(async () => ({ kind: "limited" as const, minutes: 3 })) }));
      await user.click(await screen.findByRole("button", { name: /^Sign out Safari on iPhone, signed in 1 Dec 2026/ }));
      expect((await screen.findByRole("alert")).textContent).toContain("Try again in 3 minutes");
      expect(within(sessionsRegion()).getAllByRole("listitem")).toHaveLength(2);
    });

    it("shows a load failure with a retry", async () => {
      const listSessions = vi
        .fn()
        .mockResolvedValueOnce({ kind: "error" })
        .mockResolvedValueOnce({ kind: "ok", sessions: [current] });
      const { user } = setup(actions({ listSessions }));
      const region = sessionsRegion();
      expect((await within(region).findByRole("alert")).textContent).toContain("Couldn't load your sessions");
      await user.click(within(region).getByRole("button", { name: "Try again" }));
      await within(region).findByText("Chrome on Windows");
      expect(listSessions).toHaveBeenCalledTimes(2);
    });

    it("goes to sign-in when the session has ended", async () => {
      const { onSignedOut } = setup(actions({ listSessions: vi.fn(async () => ({ kind: "signed_out" as const })) }));
      await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    });
  });

  describe("trusted browsers", () => {
    it("lists trusted browsers and forgets one", async () => {
      const a = actions();
      const { user } = setup(a);
      const region = devicesRegion();
      await within(region).findByText(/Trusted on 1 Dec 2026/);
      expect(within(region).getByText(/Expires 31 Dec 2026/)).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "Forget the browser trusted on 1 Dec 2026" }));
      expect(a.forgetDevice).toHaveBeenCalledWith("d-1");
      await within(region).findByText(/No trusted browsers/);
      expect(screen.getByRole("status").textContent).toContain("Forgot the browser trusted on 1 Dec 2026");
    });

    it("names a trusted browser by the browser it was trusted from (KL-63)", async () => {
      const a = actions({
        listDevices: vi.fn(async () => ({ kind: "ok" as const, devices: [{ ...device, userAgent: IPHONE }] })),
      });
      const { user } = setup(a);
      const region = devicesRegion();
      expect(await within(region).findByText("Safari on iPhone")).toBeTruthy();
      expect(within(region).queryByText("Trusted browser 1")).toBeNull();
      await user.click(within(region).getByRole("button", { name: "Forget Safari on iPhone, trusted on 1 Dec 2026" }));
      expect(a.forgetDevice).toHaveBeenCalledWith("d-1");
      expect((await screen.findByRole("status")).textContent).toContain("Forgot Safari on iPhone, trusted on 1 Dec 2026");
    });

    it("says when there are none", async () => {
      setup(actions({ listDevices: vi.fn(async () => ({ kind: "ok" as const, devices: [] })) }));
      expect(await within(devicesRegion()).findByText(/No trusted browsers/)).toBeTruthy();
    });
  });

  describe("password", () => {
    async function openForm(user: ReturnType<typeof userEvent.setup>) {
      await user.click(within(passwordRegion()).getByRole("button", { name: "Change password" }));
    }
    async function fill(user: ReturnType<typeof userEvent.setup>, cur: string, next: string, again = next) {
      const region = passwordRegion();
      if (cur) await user.type(within(region).getByLabelText("Current password"), cur);
      if (next) await user.type(within(region).getByLabelText("New password"), next);
      if (again) await user.type(within(region).getByLabelText("Confirm new password"), again);
      await user.click(within(region).getByRole("button", { name: "Save password" }));
    }

    it("checks the fields before calling the API", async () => {
      const a = actions();
      const { user } = setup(a);
      await openForm(user);
      await fill(user, "", "Brand-New-Pass-42", "Different-Pass-42");
      expect(screen.getByText("Enter your current password")).toBeTruthy();
      expect(screen.getByText("The passwords don't match")).toBeTruthy();
      expect(a.changePassword).not.toHaveBeenCalled();
    });

    it("changes the password and hands over, staying busy until the reload (L1)", async () => {
      const a = actions();
      const { user, onDone } = setup(a);
      await openForm(user);
      await fill(user, "Old-Password-1", "Brand-New-Pass-42");
      expect(a.changePassword).toHaveBeenCalledWith({ currentPassword: "Old-Password-1", newPassword: "Brand-New-Pass-42" });
      await waitFor(() => expect(onDone).toHaveBeenCalledWith("password"));
      const busy = within(passwordRegion()).getByRole("button", { name: "Save password" }) as HTMLButtonElement;
      expect(busy.disabled).toBe(true);
      expect(busy.getAttribute("aria-busy")).toBe("true");
    });

    it("marks a wrong current password and keeps focus on it", async () => {
      const { user } = setup(actions({ changePassword: vi.fn(async () => ({ kind: "wrong_current" as const })) }));
      await openForm(user);
      await fill(user, "Wrong-Password-1", "Brand-New-Pass-42");
      const field = within(passwordRegion()).getByLabelText("Current password");
      await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
      expect(screen.getByText("That password isn't right")).toBeTruthy();
      await waitFor(() => expect(document.activeElement).toBe(field));
    });

    it("explains a refused new password", async () => {
      const { user } = setup(
        actions({ changePassword: vi.fn(async () => ({ kind: "password_refused" as const, code: "not_allowed" as const })) }),
      );
      await openForm(user);
      await fill(user, "Old-Password-1", "asha@tenant-a.example");
      expect(await screen.findByText("Don't use your email address as your password.")).toBeTruthy();
    });

    it("can be cancelled", async () => {
      const { user } = setup();
      await openForm(user);
      await user.click(within(passwordRegion()).getByRole("button", { name: "Cancel" }));
      expect(within(passwordRegion()).queryByLabelText("Current password")).toBeNull();
      expect(document.activeElement).toBe(within(passwordRegion()).getByRole("button", { name: "Change password" }));
    });
  });

  describe("two-step verification, off", () => {
    it("enrols an authenticator and shows the recovery codes once", async () => {
      const a = actions();
      const { user, onDone } = setup(a, false);
      const region = twoStepRegion();
      expect(within(region).getByText("Off")).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "Turn on two-step verification" }));
      expect(await within(region).findByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();
      // KL-62: a QR code of the same link to scan, and the key to type in.
      expect(within(region).getByRole("img", { name: "QR code to scan with your authenticator app" }).tagName.toLowerCase()).toBe("svg");
      expect(within(region).getByText("Or enter this key")).toBeTruthy();
      expect(within(region).getByRole("link", { name: /Open in an authenticator app/ }).getAttribute("href")).toMatch(
        /^otpauth:\/\/totp\//,
      );
      await user.type(within(region).getByLabelText("6-digit code"), "123456");
      await user.click(within(region).getByRole("button", { name: "Verify and turn on" }));
      expect(a.confirmTotp).toHaveBeenCalledWith("123456");
      expect(await within(region).findByText("code-aaaa-1111")).toBeTruthy();
      expect(within(region).getByText("code-bbbb-2222")).toBeTruthy();
      expect(onDone).not.toHaveBeenCalled();
      await user.click(within(region).getByRole("button", { name: "I've saved my codes" }));
      expect(onDone).toHaveBeenCalledWith("two-step-on");
    });

    it("asks for the code before verifying, and explains a wrong one", async () => {
      const a = actions({ confirmTotp: vi.fn(async () => ({ kind: "wrong_code" as const })) });
      const { user } = setup(a, false);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Turn on two-step verification" }));
      await user.click(await within(region).findByRole("button", { name: "Verify and turn on" }));
      expect(within(region).getByText("Enter the 6-digit code from your app")).toBeTruthy();
      expect(a.confirmTotp).not.toHaveBeenCalled();
      await user.type(within(region).getByLabelText("6-digit code"), "000000");
      await user.click(within(region).getByRole("button", { name: "Verify and turn on" }));
      expect(await within(region).findByText(/That code didn't match/)).toBeTruthy();
    });

    it("asks for the current password before starting (D-04)", async () => {
      const startTotp = vi
        .fn()
        .mockResolvedValueOnce({ kind: "needs_password" as const })
        .mockResolvedValueOnce({ kind: "wrong_password" as const })
        .mockResolvedValueOnce({
          kind: "started" as const,
          secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
          otpauthUri: "otpauth://totp/ACUBE%20HRMS:asha?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=ACUBE%20HRMS",
        });
      const { user } = setup(actions({ startTotp }), false);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Turn on two-step verification" }));
      const field = await within(region).findByLabelText("Current password");
      expect(document.activeElement).toBe(field);
      expect(within(region).getByText(/confirm it's you/i)).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "Continue" }));
      expect(within(region).getByText("Enter your current password")).toBeTruthy();
      expect(startTotp).toHaveBeenCalledTimes(1);
      await user.type(field, "wrong-one");
      await user.click(within(region).getByRole("button", { name: "Continue" }));
      expect(await within(region).findByText("That password isn't right")).toBeTruthy();
      expect(startTotp).toHaveBeenLastCalledWith("wrong-one");
      await user.clear(within(region).getByLabelText("Current password"));
      await user.type(within(region).getByLabelText("Current password"), "right-one");
      await user.click(within(region).getByRole("button", { name: "Continue" }));
      expect(await within(region).findByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();
      expect(startTotp).toHaveBeenLastCalledWith("right-one");
    });

    it("tells a person without a password to sign in with Google again", async () => {
      const { user } = setup(actions({ startTotp: vi.fn(async () => ({ kind: "sign_in_again" as const })) }), false);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Turn on two-step verification" }));
      expect(await within(region).findByText(/Sign in again with Google/)).toBeTruthy();
    });

    it("signs out when too many wrong attempts locked the account", async () => {
      const { user, onSignedOut } = setup(
        actions({ startTotp: vi.fn(async () => ({ kind: "signed_out" as const })) }),
        false,
      );
      await user.click(within(twoStepRegion()).getByRole("button", { name: "Turn on two-step verification" }));
      await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    });

    it("reloads when two-step turned out to be on already", async () => {
      const { user, onDone } = setup(actions({ startTotp: vi.fn(async () => ({ kind: "already_on" as const })) }), false);
      await user.click(within(twoStepRegion()).getByRole("button", { name: "Turn on two-step verification" }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith("two-step-on"));
    });
  });

  describe("two-step verification, on", () => {
    it("generates new recovery codes after a confirmation", async () => {
      const a = actions();
      const { user } = setup(a, true);
      const region = twoStepRegion();
      expect(within(region).getByText("On")).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "Generate new recovery codes" }));
      expect(a.regenerateCodes).not.toHaveBeenCalled();
      expect(within(region).getByText(/Your current recovery codes will stop working/)).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "Generate new codes" }));
      expect(await within(region).findByText("new-cccc-3333")).toBeTruthy();
      await user.click(within(region).getByRole("button", { name: "I've saved my codes" }));
      expect(within(region).queryByText("new-cccc-3333")).toBeNull();
    });

    it("moves focus to the confirmation when new codes are asked for (M3)", async () => {
      const { user } = setup(actions(), true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Generate new recovery codes" }));
      await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole("button", { name: "Generate new codes" })));
    });

    it("forgets a typed password when the method changes (L2)", async () => {
      const { user } = setup(actions(), true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Remove authenticator" }));
      await user.type(within(region).getByLabelText("Current password"), "Secret-Typed-1");
      await user.click(within(region).getByRole("radio", { name: "Authenticator code" }));
      await user.click(within(region).getByRole("radio", { name: "Password" }));
      expect((within(region).getByLabelText("Current password") as HTMLInputElement).value).toBe("");
    });

    it("asks for a fresh two-step sign-in when the server needs one", async () => {
      const { user } = setup(actions({ regenerateCodes: vi.fn(async () => ({ kind: "needs_two_step" as const })) }), true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Generate new recovery codes" }));
      await user.click(within(region).getByRole("button", { name: "Generate new codes" }));
      expect((await within(region).findByRole("alert")).textContent).toContain("Sign in again with your authenticator");
    });

    it("removes the authenticator after the password", async () => {
      const a = actions();
      const { user, onDone } = setup(a, true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Remove authenticator" }));
      await user.type(within(region).getByLabelText("Current password"), "Correct-Horse-Battery-9");
      await user.click(within(region).getByRole("button", { name: "Remove two-step verification" }));
      expect(a.removeTotp).toHaveBeenCalledWith({ method: "password", currentPassword: "Correct-Horse-Battery-9" });
      await waitFor(() => expect(onDone).toHaveBeenCalledWith("two-step-off"));
    });

    it("moves focus into the removal form and back when it is cancelled", async () => {
      const { user } = setup(actions(), true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Remove authenticator" }));
      await waitFor(() => expect(document.activeElement).toBe(within(region).getByLabelText("Current password")));
      await user.click(within(region).getByRole("button", { name: "Cancel" }));
      await waitFor(() =>
        expect(document.activeElement).toBe(within(region).getByRole("button", { name: "Generate new recovery codes" })),
      );
    });

    it("removes it with an authenticator code instead", async () => {
      const a = actions();
      const { user } = setup(a, true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Remove authenticator" }));
      await user.click(within(region).getByRole("radio", { name: "Authenticator code" }));
      await user.type(within(region).getByLabelText("6-digit code"), "654321");
      await user.click(within(region).getByRole("button", { name: "Remove two-step verification" }));
      expect(a.removeTotp).toHaveBeenCalledWith({ method: "totp", otp: "654321" });
    });

    it("marks a wrong password", async () => {
      const { user, onDone } = setup(actions({ removeTotp: vi.fn(async () => ({ kind: "wrong_credential" as const })) }), true);
      const region = twoStepRegion();
      await user.click(within(region).getByRole("button", { name: "Remove authenticator" }));
      await user.type(within(region).getByLabelText("Current password"), "nope");
      await user.click(within(region).getByRole("button", { name: "Remove two-step verification" }));
      expect(await within(region).findByText("That password isn't right")).toBeTruthy();
      expect(onDone).not.toHaveBeenCalled();
    });
  });
});

// Z-13 (KL-68; 16-03-c1 states 2 and 3): a privileged person without two-step is taken straight
// into setting it up, then saves the recovery codes, then goes home.
describe("TwoStepSetup", () => {
  it("starts at once, shows the QR code and key, then the recovery codes, then is done", async () => {
    const a = actions();
    const onDone = vi.fn();
    const user = userEvent.setup();
    const { container } = render(<TwoStepSetup actions={a} onDone={onDone} onSignedOut={() => {}} />);
    expect(screen.getByRole("heading", { name: "Set up two-step verification" })).toBeTruthy();
    expect(screen.getByText("Your role needs it before you can use administrator, HR or payroll features.")).toBeTruthy();
    expect(await screen.findByRole("img", { name: "QR code to scan with your authenticator app" })).toBeTruthy();
    expect(a.startTotp).toHaveBeenCalledTimes(1);
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    expect(screen.queryByText("Off")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify and continue" }));
    expect(await screen.findByText("code-aaaa-1111")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "I've saved my codes" }));
    expect(onDone).toHaveBeenCalledWith("two-step-on");
  });

  it("asks for the password first when the server wants it (D-04), and can start again", async () => {
    const a = actions({
      startTotp: vi
        .fn()
        .mockResolvedValueOnce({ kind: "needs_password" })
        .mockResolvedValueOnce({ kind: "started", secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/x" }),
    });
    const user = userEvent.setup();
    render(<TwoStepSetup actions={a} onDone={vi.fn()} onSignedOut={() => {}} />);
    expect(await screen.findByLabelText("Current password")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Set up two-step verification" }));
    expect(await screen.findByRole("img", { name: "QR code to scan with your authenticator app" })).toBeTruthy();
    expect(a.startTotp).toHaveBeenCalledTimes(2);
  });

  it("goes on when two-step is already on", async () => {
    const onDone = vi.fn();
    render(<TwoStepSetup actions={actions({ startTotp: vi.fn(async () => ({ kind: "already_on" as const })) })} onDone={onDone} onSignedOut={() => {}} />);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("two-step-on"));
  });
});

