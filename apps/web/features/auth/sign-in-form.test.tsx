// Sign-in screen behaviour (16-01; AUTH-004, AUTH-011; interaction spec §18).
// The form talks to the API only through auth-client; these tests drive it with
// the keyboard and accessible queries and stub the calls.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import type { SignInOutcome, TwoStepOutcome } from "./auth-client";
import { SignInForm, type SignInActions } from "./sign-in-form";

function actions(
  first: SignInOutcome,
  second: TwoStepOutcome = { kind: "signed_in" },
): SignInActions & { signIn: ReturnType<typeof vi.fn>; verifyTwoStep: ReturnType<typeof vi.fn> } {
  return {
    signIn: vi.fn(async () => first),
    verifyTwoStep: vi.fn(async () => second),
  };
}

async function fill(user: ReturnType<typeof userEvent.setup>, id = "ATS-000001", pw = "Secret-Pass-1") {
  await user.type(screen.getByLabelText("Email or employee ID"), id);
  await user.type(screen.getByLabelText("Password"), pw);
}

describe("SignInForm", () => {
  it("has no accessibility violations", async () => {
    const { container } = render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks for both fields before calling the API", async () => {
    const user = userEvent.setup();
    const a = actions({ kind: "signed_in" });
    render(<SignInForm actions={a} onSignedIn={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your email or employee ID")).toBeTruthy();
    expect(screen.getByText("Enter your password")).toBeTruthy();
    expect(screen.getByLabelText("Email or employee ID").getAttribute("aria-invalid")).toBe("true");
    expect(a.signIn).not.toHaveBeenCalled();
  });

  it("signs in with keep-signed-in and hands over to the app", async () => {
    const user = userEvent.setup();
    const a = actions({ kind: "signed_in" });
    const done = vi.fn();
    render(<SignInForm actions={a} onSignedIn={done} />);
    await fill(user);
    await user.click(screen.getByRole("switch", { name: "Keep me signed in" }));
    await user.click(screen.getByLabelText("Password"));
    await user.keyboard("{Enter}");
    expect(a.signIn).toHaveBeenCalledWith({ identifier: "ATS-000001", password: "Secret-Pass-1", keepSignedIn: true });
    expect(done).toHaveBeenCalledOnce();
  });

  it("shows and hides the password", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} />);
    const pw = screen.getByLabelText("Password");
    expect(pw.getAttribute("type")).toBe("password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(pw.getAttribute("type")).toBe("text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(pw.getAttribute("type")).toBe("password");
  });

  it("refuses generically and clears the password", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("alert").textContent).toContain("isn't right");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Email or employee ID") as HTMLInputElement).value).toBe("ATS-000001");
  });

  it("returns focus to the cleared password after a refusal", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Password")));
  });

  it("returns focus to the code field after a wrong code", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "two_step", methods: ["totp"] }, { kind: "invalid" })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.type(await screen.findByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Authenticator code")));
  });

  it("says how long to wait when limited, and when something fails", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SignInForm actions={actions({ kind: "limited", minutes: 15 })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("alert").textContent).toContain("15 minutes");
    unmount();
    render(<SignInForm actions={actions({ kind: "error" })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
  });

  it("says sign-in isn't allowed from this network (D-52)", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "network" })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Sign-in isn't allowed from this network")).toBeTruthy();
    expect(screen.getByText(/allows sign-in only from its own network/)).toBeTruthy();
  });

  it("shows the network refusal a Google sign-in returned with", () => {
    render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} problem="network" />);
    expect(screen.getByText("Sign-in isn't allowed from this network")).toBeTruthy();
  });

  it("disables the form while signing in", async () => {
    const user = userEvent.setup();
    let release: (o: SignInOutcome) => void = () => {};
    const a = { signIn: vi.fn(() => new Promise<SignInOutcome>((r) => (release = r))), verifyTwoStep: vi.fn() };
    render(<SignInForm actions={a} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    // The button keeps its name and size while busy (R3): it is marked busy, not relabelled.
    const busy = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy.disabled).toBe(true);
    expect(screen.getAllByRole("status").some((s) => s.textContent === "Signing in")).toBe(true);
    await user.click(busy);
    expect(a.signIn).toHaveBeenCalledOnce();
    release({ kind: "invalid" });
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("asks for an authenticator code, then signs in trusting the browser", async () => {
    const user = userEvent.setup();
    const a = actions({ kind: "two_step", methods: ["totp", "recovery_code"] });
    const done = vi.fn();
    render(<SignInForm actions={a} onSignedIn={done} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const code = await screen.findByLabelText("Authenticator code");
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByText("Enter the 6-digit code")).toBeTruthy();
    expect(a.verifyTwoStep).not.toHaveBeenCalled();
    await user.type(code, "123456");
    await user.click(screen.getByRole("checkbox", { name: /Trust this browser/ }));
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(a.verifyTwoStep).toHaveBeenCalledWith({ method: "totp", code: "123456", trustDevice: true });
    expect(done).toHaveBeenCalledOnce();
  });

  it("accepts a recovery code instead, and refuses a wrong code generically", async () => {
    const user = userEvent.setup();
    const a = actions({ kind: "two_step", methods: ["totp", "recovery_code"] }, { kind: "invalid" });
    render(<SignInForm actions={a} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.click(await screen.findByRole("button", { name: "Use a recovery code" }));
    await user.type(screen.getByLabelText("Recovery code"), "abcd1234abcd1234");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(a.verifyTwoStep).toHaveBeenCalledWith({ method: "recovery_code", code: "abcd1234abcd1234", trustDevice: false });
    expect(screen.getByRole("alert").textContent).toContain("isn't right");
  });

  it("says the sign-in expired when a code is refused after the challenge's expiry (KL-60)", async () => {
    const user = userEvent.setup();
    const past = new Date(Date.now() - 60_000).toISOString();
    const a = actions({ kind: "two_step", methods: ["totp"], expiresAt: past }, { kind: "invalid" });
    render(<SignInForm actions={a} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.type(await screen.findByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This sign-in has expired");
    expect(alert.textContent).toContain("Go back and sign in again");
    expect(alert.textContent).not.toContain("isn't right");
  });

  it("still says a code is wrong before the challenge expires (KL-60)", async () => {
    const user = userEvent.setup();
    const future = new Date(Date.now() + 5 * 60_000).toISOString();
    const a = actions({ kind: "two_step", methods: ["totp"], expiresAt: future }, { kind: "invalid" });
    render(<SignInForm actions={a} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.type(await screen.findByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect((await screen.findByRole("alert")).textContent).toContain("isn't right");
  });

  it("goes back to the credentials from two-step", async () => {
    const user = userEvent.setup();
    render(<SignInForm actions={actions({ kind: "two_step", methods: ["totp"] })} onSignedIn={() => {}} />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.queryByRole("button", { name: "Use a recovery code" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Email or employee ID")).toBeTruthy();
  });
});

describe("SignInForm with Google (IMP-149; AUTH-002)", () => {
  it("offers Google only when the server does", async () => {
    const { container, rerender } = render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} />);
    expect(screen.queryByRole("link", { name: "Continue with Google" })).toBeNull();
    rerender(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} google />);
    const link = screen.getByRole("link", { name: "Continue with Google" });
    expect(link.getAttribute("href")).toBe("/api/v1/auth/oidc/google/authorize?intent=sign_in");
    expect(screen.queryByText(/Microsoft|Single sign-on/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows one generic message when Google sign-in did not work", () => {
    render(<SignInForm actions={actions({ kind: "invalid" })} onSignedIn={() => {}} google problem="google" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Couldn't sign you in with Google");
    expect(alert.textContent).not.toMatch(/not linked|no account|domain/i);
    // D-36b: only company-managed Google accounts work; the message never says which reason applied.
    expect(alert.textContent).toContain("Only Google accounts managed by your company can be used.");
    expect(alert.textContent).toContain("Sign in with your password");
  });

  it("continues with two-step after Google", async () => {
    const user = userEvent.setup();
    const a = actions({ kind: "invalid" });
    render(<SignInForm actions={a} onSignedIn={() => {}} google twoStepFirst />);
    expect(screen.getByRole("heading", { name: "Two-step verification" })).toBeTruthy();
    await user.type(screen.getByLabelText("Authenticator code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(a.verifyTwoStep).toHaveBeenCalledWith({ method: "totp", code: "123456", trustDevice: false });
  });
});