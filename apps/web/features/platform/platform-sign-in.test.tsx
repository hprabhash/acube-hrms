// Platform sign-in (16-05-c1; IMP-130): password, then two-step or the first authenticator set-up
// with the operator's enrolment code (E10). Stubbed calls; keyboard and accessible queries.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { PlatformSignIn, type PlatformSignInActions } from "./platform-sign-in";
import type { PlatformSession } from "./platform-client";

const session = (enrolled: boolean): PlatformSession => ({
  admin: { id: "a", email: "nila@platform.example", displayName: "Nila Iyer" },
  twoStepEnrolled: enrolled,
  twoStepVerified: false,
  idleExpiresAt: "2026-12-16T10:30:00Z",
  absoluteExpiresAt: "2026-12-16T22:00:00Z",
  csrfToken: "c",
});

function actions(over: Partial<PlatformSignInActions> = {}) {
  return {
    signIn: vi.fn(async () => ({ kind: "ok" as const, session: session(true) })),
    verifyTwoStep: vi.fn(async () => ({ kind: "ok" as const, session: { ...session(true), twoStepVerified: true } })),
    startEnrolment: vi.fn(async () => ({ kind: "ok" as const, secret: "KRSXG5CTMVRXEZLU", uri: "otpauth://totp/ACUBE%20HRMS%20Platform:nila" })),
    confirmEnrolment: vi.fn(async () => ({ kind: "ok" as const, codes: ["aaaa-bbbb", "cccc-dddd"] })),
    signOut: vi.fn(async () => true),
    ...over,
  };
}

async function signInWith(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email"), "nila@platform.example");
  await user.type(screen.getByLabelText("Password"), "Correct-Horse-Battery-9");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("PlatformSignIn", () => {
  it("says who it is for and has no accessibility violations", async () => {
    const { container } = render(<PlatformSignIn actions={actions()} onDone={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "Platform sign-in" })).toBeTruthy();
    expect(screen.getByText("For ACUBE platform administrators only. Company users sign in on their own page.")).toBeTruthy();
    expect(screen.queryByText(/keep me signed in/i)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks for both fields before calling the API", async () => {
    const user = userEvent.setup();
    const a = actions();
    render(<PlatformSignIn actions={a} onDone={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your email")).toBeTruthy();
    expect(screen.getByText("Enter your password")).toBeTruthy();
    expect(a.signIn).not.toHaveBeenCalled();
  });

  it("gives one generic refusal and the wait of a limit", async () => {
    const user = userEvent.setup();
    const a = actions({ signIn: vi.fn().mockResolvedValueOnce({ kind: "invalid" }).mockResolvedValueOnce({ kind: "limited", minutes: 15 }) });
    render(<PlatformSignIn actions={a} onDone={() => {}} />);
    await signInWith(user);
    expect(screen.getByRole("alert").textContent).toContain("Email or password is incorrect");
    await user.type(screen.getByLabelText("Password"), "x");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("alert").textContent).toContain("Try again in 15 minutes.");
  });

  it("verifies an enrolled admin with an authenticator code, or a recovery code", async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    const a = actions({ verifyTwoStep: vi.fn().mockResolvedValueOnce({ kind: "wrong" }).mockResolvedValueOnce({ kind: "ok", session: session(true) }) });
    render(<PlatformSignIn actions={a} onDone={done} />);
    await signInWith(user);
    expect(screen.getByRole("heading", { level: 1, name: "Two-step verification" })).toBeTruthy();
    expect(screen.getByText("Until you verify, this session can only sign out.")).toBeTruthy();
    await user.type(screen.getByLabelText("Authenticator code"), "000000");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByRole("alert").textContent).toContain("That code didn't work");
    await user.click(screen.getByRole("button", { name: "Use a recovery code instead" }));
    await user.type(screen.getByLabelText("Recovery code"), "aaaa-bbbb");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(a.verifyTwoStep).toHaveBeenLastCalledWith({ method: "recovery_code", code: "aaaa-bbbb" });
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows a two-step lock with its wait", async () => {
    const user = userEvent.setup();
    render(<PlatformSignIn actions={actions({ verifyTwoStep: vi.fn(async () => ({ kind: "locked" as const, minutes: 15 })) })} onDone={() => {}} />);
    await signInWith(user);
    await user.type(screen.getByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    const alert = screen.getByRole("alert").textContent ?? "";
    expect(alert).toContain("Verification is locked");
    expect(alert).toContain("Try again in 15 minutes.");
  });

  it("sets up the first authenticator with the enrolment code, then shows the recovery codes once", async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    const a = actions({
      signIn: vi.fn(async () => ({ kind: "ok" as const, session: session(false) })),
      startEnrolment: vi
        .fn()
        .mockResolvedValueOnce({ kind: "invalid_code" })
        .mockResolvedValueOnce({ kind: "ok", secret: "KRSXG5CTMVRXEZLU", uri: "otpauth://totp/x" }),
    });
    const { container } = render(<PlatformSignIn actions={a} onDone={done} />);
    await signInWith(user);
    expect(screen.getByRole("heading", { level: 1, name: "Set up your authenticator" })).toBeTruthy();
    expect(screen.getByText("From the operator who created your account. Needed only for the first set-up.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Enter the enrolment code")).toBeTruthy();
    expect(a.startEnrolment).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Enrolment code"), "wrong");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert").textContent).toContain("That enrolment code didn't work");
    await user.clear(screen.getByLabelText("Enrolment code"));
    await user.type(screen.getByLabelText("Enrolment code"), "e10c");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(a.startEnrolment).toHaveBeenLastCalledWith("e10c");
    expect(screen.getByText("KRSX G5CT MVRX EZLU")).toBeTruthy();
    expect(screen.getByRole("img", { name: "QR code to scan with your authenticator app" })).toBeTruthy(); // KL-62
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(a.confirmEnrolment).toHaveBeenCalledWith("123456");
    const codes = screen.getByRole("list", { name: "Recovery codes" });
    expect(codes.textContent).toContain("aaaa-bbbb");
    expect(done).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continue to the platform" }));
    expect(done).toHaveBeenCalledOnce();
  });

  it("resumes an unverified session at its step, and signs out from it", async () => {
    const user = userEvent.setup();
    const a = actions();
    render(<PlatformSignIn actions={a} onDone={() => {}} resume={session(false)} />);
    expect(screen.getByRole("heading", { level: 1, name: "Set up your authenticator" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(a.signOut).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { level: 1, name: "Platform sign-in" })).toBeTruthy();
  });

  it("stays on the step and says so when sign-out fails", async () => {
    const user = userEvent.setup();
    const a = actions({ signOut: vi.fn(async () => false) });
    render(<PlatformSignIn actions={a} onDone={() => {}} resume={session(true)} />);
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.getByRole("heading", { level: 1, name: "Two-step verification" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Sign-out didn't complete");
  });

  it("returns to the password step when the session has ended", async () => {
    const user = userEvent.setup();
    render(<PlatformSignIn actions={actions({ verifyTwoStep: vi.fn(async () => ({ kind: "signed_out" as const })) })} onDone={() => {}} />);
    await signInWith(user);
    await user.type(screen.getByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByRole("heading", { level: 1, name: "Platform sign-in" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Your session ended");
  });
});
