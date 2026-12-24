// The accept-invitation screen (16-03-c1): who the invitation is for, the first password, and
// one generic message for any unusable link. "Accept with Google" only when the invitation offers it.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import type { AcceptOutcome, Invitation } from "./invitation-client";
import { AcceptInvitationForm } from "./invitation-form";

const INV: Invitation = {
  organizationName: "Tenant A Pvt Ltd",
  email: "chitra@tenant-a.example",
  displayName: "Chitra C",
  expiresAt: "2026-12-18T08:30:00Z",
  methods: ["password"],
};

function setup(accept = vi.fn(async (): Promise<AcceptOutcome> => ({ kind: "done" })), onDone = vi.fn()) {
  const user = userEvent.setup();
  const view = render(<AcceptInvitationForm token={"t".repeat(20)} invitation={INV} accept={accept} onDone={onDone} />);
  return { user, accept, onDone, ...view };
}

describe("AcceptInvitationForm", () => {
  it("has no accessibility violations", async () => {
    const { container } = setup();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the company, email and expiry from the invitation", () => {
    setup();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Join Tenant A Pvt Ltd");
    expect(screen.getByText("chitra@tenant-a.example")).toBeTruthy();
    expect(screen.getByText(/expires 18 Dec 2026, 14:00/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Google/ })).toBeNull();
  });

  it("checks both fields before calling, then activates and hands over", async () => {
    const { user, accept, onDone } = setup();
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByText("Enter a new password")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("New password"));
    await user.type(screen.getByLabelText("New password"), "Chitra-First-Password-3");
    await user.type(screen.getByLabelText("Confirm password"), "different");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByText("The passwords don't match")).toBeTruthy();
    expect(accept).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Confirm password"));
    await user.type(screen.getByLabelText("Confirm password"), "Chitra-First-Password-3");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(accept).toHaveBeenCalledWith("t".repeat(20), "Chitra-First-Password-3");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("shows a refused password on the field", async () => {
    const { user } = setup(vi.fn(async (): Promise<AcceptOutcome> => ({ kind: "password_refused", code: "not_allowed" })));
    await user.type(screen.getByLabelText("New password"), "chitra@tenant-a.example");
    await user.type(screen.getByLabelText("Confirm password"), "chitra@tenant-a.example");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByText("Don't use your email address as your password.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("New password"));
  });

  it("turns into the generic dead-link message when the link stops working", async () => {
    const { user } = setup(vi.fn(async (): Promise<AcceptOutcome> => ({ kind: "link_unusable" })));
    await user.type(screen.getByLabelText("New password"), "Chitra-First-Password-3");
    await user.type(screen.getByLabelText("Confirm password"), "Chitra-First-Password-3");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByText("This invitation link can't be used")).toBeTruthy();
  });

  it("explains a limit and a failure", async () => {
    const accept = vi.fn<() => Promise<AcceptOutcome>>().mockResolvedValueOnce({ kind: "limited", minutes: 3 }).mockResolvedValueOnce({ kind: "error" });
    const { user } = setup(accept);
    await user.type(screen.getByLabelText("New password"), "Chitra-First-Password-3");
    await user.type(screen.getByLabelText("Confirm password"), "Chitra-First-Password-3");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByRole("alert").textContent).toContain("Try again in 3 minutes.");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
  });

  it("says activation isn't allowed from this network (D-52)", async () => {
    const { user } = setup(vi.fn(async (): Promise<AcceptOutcome> => ({ kind: "network" })));
    await user.type(screen.getByLabelText("New password"), "Chitra-First-Password-3");
    await user.type(screen.getByLabelText("Confirm password"), "Chitra-First-Password-3");
    await user.click(screen.getByRole("button", { name: "Activate account" }));
    expect(screen.getByRole("alert").textContent).toContain("allows sign-in only from its own network");
  });
});

describe("AcceptInvitationForm without an invitation", () => {
  it("shows the generic message for a missing or unusable link", async () => {
    const { container } = render(<AcceptInvitationForm token={null} invitation={null} accept={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByText("This invitation link can't be used")).toBeTruthy();
    expect(screen.getByText(/Ask your HR team to send a new invitation/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("AcceptInvitationForm with Google (IMP-149; KL-67)", () => {
  it("offers Google when the invitation allows it", async () => {
    const { container } = render(
      <AcceptInvitationForm token={"t".repeat(20)} invitation={{ ...INV, methods: ["password", "google"] }} accept={vi.fn()} onDone={vi.fn()} />,
    );
    const link = screen.getByRole("link", { name: "Accept with Google" });
    expect(link.getAttribute("href")).toBe("/api/v1/auth/oidc/google/authorize?intent=accept_invitation");
    expect(screen.getByText(/Use the Google account for chitra@tenant-a.example/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers no Google link when the invitation does not allow it", () => {
    render(<AcceptInvitationForm token={"t".repeat(20)} invitation={INV} accept={vi.fn()} onDone={vi.fn()} />);
    expect(screen.queryByRole("link", { name: "Accept with Google" })).toBeNull();
  });
});