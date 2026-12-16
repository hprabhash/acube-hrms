// My profile · Security · Google account (IMP-149; AUTH-002, AUTH-003): linked with the email at
// link and "Unlink", or "Link Google account" after re-authentication; nothing when the server or
// the company does not offer Google. The server decides every action.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import type { GoogleIdentity } from "./google-client";
import { GoogleSection, type GoogleActions } from "./google-section";

const LINKED: GoogleIdentity = {
  linked: true,
  emailAtLink: "asha@tenant-a.example",
  linkedAt: "2026-12-16T08:00:00Z",
  available: true,
  hasPassword: true,
};
const UNLINKED: GoogleIdentity = { linked: false, emailAtLink: null, linkedAt: null, available: true, hasPassword: true };

function setup(identity: GoogleIdentity | "fail", over: Partial<GoogleActions> = {}, returned?: "linked" | "error") {
  const user = userEvent.setup();
  const actions: GoogleActions = {
    getGoogle: vi.fn(async () => (identity === "fail" ? { kind: "error" as const } : { kind: "ok" as const, identity })),
    startLink: vi.fn(async () => ({ kind: "redirect" as const, url: "https://accounts.google.com/auth?x=1" })),
    unlink: vi.fn(async () => ({ kind: "done" as const })),
    ...over,
  };
  const onRedirect = vi.fn();
  const onDone = vi.fn();
  const onSignedOut = vi.fn();
  const view = render(
    <GoogleSection actions={actions} timeZone="Asia/Kolkata" returned={returned} onRedirect={onRedirect} onDone={onDone} onSignedOut={onSignedOut} />,
  );
  return { user, actions, onRedirect, onDone, onSignedOut, ...view };
}

describe("GoogleSection", () => {
  it("has no accessibility violations when linked or not", async () => {
    const a = setup(LINKED);
    await screen.findByText("asha@tenant-a.example");
    expect(await axeViolations(a.container)).toEqual([]);
    a.unmount();
    const b = setup(UNLINKED);
    await screen.findByRole("button", { name: "Link Google account" });
    expect(await axeViolations(b.container)).toEqual([]);
  });

  it("shows the linked account's email and date, never more", async () => {
    setup(LINKED);
    expect(await screen.findByText("asha@tenant-a.example")).toBeTruthy();
    expect(screen.getByText("Linked")).toBeTruthy();
    expect(screen.getByText(/16 Dec 2026/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unlink" })).toBeTruthy();
  });

  it("links after re-authentication and goes to Google", async () => {
    const { user, actions, onRedirect } = setup(UNLINKED);
    await user.click(await screen.findByRole("button", { name: "Link Google account" }));
    await user.click(screen.getByRole("button", { name: "Continue to Google" }));
    expect(screen.getByText("Enter your current password")).toBeTruthy();
    expect(actions.startLink).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Current password"), "Correct-Horse-9");
    await user.click(screen.getByRole("button", { name: "Continue to Google" }));
    expect(actions.startLink).toHaveBeenCalledWith({ method: "password", currentPassword: "Correct-Horse-9" });
    await waitFor(() => expect(onRedirect).toHaveBeenCalledWith("https://accounts.google.com/auth?x=1"));
  });

  it("says a wrong password on the field", async () => {
    const { user } = setup(UNLINKED, { startLink: vi.fn(async () => ({ kind: "wrong_credential" as const })) });
    await user.click(await screen.findByRole("button", { name: "Link Google account" }));
    await user.type(screen.getByLabelText("Current password"), "nope");
    await user.click(screen.getByRole("button", { name: "Continue to Google" }));
    expect(await screen.findByText("That password isn't right")).toBeTruthy();
    expect(screen.getByLabelText("Current password").getAttribute("aria-invalid")).toBe("true");
  });

  it("unlinks after re-authentication", async () => {
    const { user, actions, onDone } = setup(LINKED);
    await user.click(await screen.findByRole("button", { name: "Unlink" }));
    await user.type(screen.getByLabelText("Current password"), "Correct-Horse-9");
    await user.click(screen.getByRole("button", { name: "Unlink Google account" }));
    expect(actions.unlink).toHaveBeenCalledWith({ method: "password", currentPassword: "Correct-Horse-9" });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("google-off"));
  });

  it("keeps Google when it is the only way to sign in", async () => {
    setup({ ...LINKED, hasPassword: false });
    await screen.findByText("asha@tenant-a.example");
    expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull();
    expect(screen.getByText(/only way to sign in/)).toBeTruthy();
  });

  it("offers nothing when Google is not available", async () => {
    setup({ ...UNLINKED, available: false });
    expect(await screen.findByText("Not available")).toBeTruthy();
    expect(screen.getByText(/not set up for your company/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Link Google account" })).toBeNull();
  });

  it("shows the result of a return from Google", async () => {
    setup(LINKED, {}, "linked");
    expect(await screen.findByText("Google account linked")).toBeTruthy();
  });

  it("shows one generic message when linking failed at Google", async () => {
    setup(UNLINKED, {}, "error");
    expect(await screen.findByText("That Google account couldn't be linked")).toBeTruthy();
  });

  it("offers a retry when loading fails", async () => {
    const { user, actions } = setup("fail");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(actions.getGoogle).toHaveBeenCalledTimes(2);
  });
});
