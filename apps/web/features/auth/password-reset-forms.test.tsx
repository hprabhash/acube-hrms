// Password reset by emailed link (16-04-c1; AUTH-009). The request never says
// whether an account exists; the link's token is read from the URL fragment, so it
// never reaches a server log or a Referer header.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import type { ResetConfirmOutcome, ResetRequestOutcome } from "./auth-client";
import { ForgotPasswordForm, ResetPasswordForm, tokenFromHash } from "./password-reset-forms";

const TOKEN = "A".repeat(43);

describe("tokenFromHash", () => {
  it("reads only a well-formed token", () => {
    expect(tokenFromHash(`#token=${TOKEN}`)).toBe(TOKEN);
    for (const h of ["", "#", "#token=", "#token=a b", "#other=x", `#token=${"A".repeat(600)}`])
      expect(tokenFromHash(h), h).toBeNull();
  });
});

describe("ForgotPasswordForm", () => {
  it("has no accessibility violations", async () => {
    const { container } = render(<ForgotPasswordForm request={vi.fn()} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks for an identifier, then shows the same confirmation for any account", async () => {
    const user = userEvent.setup();
    const request = vi.fn(async (): Promise<ResetRequestOutcome> => ({ kind: "sent" }));
    render(<ForgotPasswordForm request={request} />);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByText("Enter your email or employee ID")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Email or employee ID"), "ATS-000087");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(request).toHaveBeenCalledWith("ATS-000087");
    expect(screen.getByRole("status").textContent).toContain("If an active account matches");
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/sign-in");
  });

  it("keeps the identifier and says so when the request failed", async () => {
    const user = userEvent.setup();
    render(<ForgotPasswordForm request={async () => ({ kind: "error" })} />);
    await user.type(screen.getByLabelText("Email or employee ID"), "a@b.example");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
    expect((screen.getByLabelText("Email or employee ID") as HTMLInputElement).value).toBe("a@b.example");
  });
});

describe("ForgotPasswordForm limits", () => {
  it("says how long to wait when limited", async () => {
    const user = userEvent.setup();
    render(<ForgotPasswordForm request={async () => ({ kind: "limited", minutes: 30 })} />);
    await user.type(screen.getByLabelText("Email or employee ID"), "a@b.example");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByRole("alert").textContent).toContain("30 minutes");
  });
});

describe("focus after a server refusal", () => {
  it("returns focus to the new password the rules refused", async () => {
    const user = userEvent.setup();
    render(<ResetPasswordForm token={TOKEN} confirm={async () => ({ kind: "password_refused", code: "invalid" })} />);
    await user.type(screen.getByLabelText("New password"), "Brand-New-Pass-1");
    await user.type(screen.getByLabelText("Confirm password"), "Brand-New-Pass-1");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("New password")));
  });
});

describe("ResetPasswordForm", () => {
  afterEach(() => history.replaceState(null, "", "/"));
  const confirm = (o: ResetConfirmOutcome) => vi.fn(async () => o);

  it("has no accessibility violations", async () => {
    const { container } = render(<ResetPasswordForm token={TOKEN} confirm={confirm({ kind: "done" })} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("explains the rules and checks the two entries match before calling the API", async () => {
    const user = userEvent.setup();
    const c = confirm({ kind: "done" });
    render(<ResetPasswordForm token={TOKEN} confirm={c} />);
    expect(screen.getByText(/At least 12 characters, with 3 of/)).toBeTruthy();
    await user.type(screen.getByLabelText("New password"), "Brand-New-Pass-1");
    await user.type(screen.getByLabelText("Confirm password"), "Brand-New-Pass-2");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    expect(screen.getByText("The passwords don't match")).toBeTruthy();
    expect(c).not.toHaveBeenCalled();
  });

  it("sets the password and offers sign-in", async () => {
    const user = userEvent.setup();
    const c = confirm({ kind: "done" });
    render(<ResetPasswordForm token={TOKEN} confirm={c} />);
    await user.type(screen.getByLabelText("New password"), "Brand-New-Pass-1");
    await user.type(screen.getByLabelText("Confirm password"), "Brand-New-Pass-1");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    expect(c).toHaveBeenCalledWith(TOKEN, "Brand-New-Pass-1");
    expect(screen.getByRole("status").textContent).toContain("Password changed");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/sign-in");
  });

  it("names the rule a refused password broke", async () => {
    const user = userEvent.setup();
    const cases: [ResetConfirmOutcome, string][] = [
      [{ kind: "password_refused", code: "too_short" }, "company asks for a longer password"],
      [{ kind: "password_refused", code: "invalid" }, "3 of"],
      [{ kind: "password_refused", code: "not_allowed" }, "email"],
      [{ kind: "password_refused", code: "too_long" }, "128"],
    ];
    for (const [out, text] of cases) {
      const { unmount } = render(<ResetPasswordForm token={TOKEN} confirm={confirm(out)} />);
      await user.type(screen.getByLabelText("New password"), "Brand-New-Pass-1");
      await user.type(screen.getByLabelText("Confirm password"), "Brand-New-Pass-1");
      await user.click(screen.getByRole("button", { name: "Set password" }));
      expect(screen.getByLabelText("New password").getAttribute("aria-invalid"), text).toBe("true");
      expect(document.body.textContent, text).toContain(text);
      unmount();
    }
  });

  it("explains a dead link and offers a new one", async () => {
    const user = userEvent.setup();
    render(<ResetPasswordForm token={TOKEN} confirm={confirm({ kind: "link_unusable" })} />);
    await user.type(screen.getByLabelText("New password"), "Brand-New-Pass-1");
    await user.type(screen.getByLabelText("Confirm password"), "Brand-New-Pass-1");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    expect(screen.getByRole("alert").textContent).toContain("This reset link can't be used");
    expect(screen.getByRole("link", { name: "Request a new link" }).getAttribute("href")).toBe("/forgot-password");
  });

  it("shows the dead-link state at once without a token", () => {
    render(<ResetPasswordForm token={null} confirm={confirm({ kind: "done" })} />);
    expect(screen.getByRole("alert").textContent).toContain("This reset link can't be used");
    expect(screen.queryByLabelText("New password")).toBeNull();
  });
});
