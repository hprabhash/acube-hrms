// The signed-out frame of the 2026-12-12 design (Login, ResetPassword and Activate in
// docs/reference/design-2026-12-12-project): header links, the photo panel's words, the
// glass stack and the join card change with the route. Nothing before sign-in names a
// company's branches or holidays (X-25, IMP-074).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";

const nav = vi.hoisted(() => ({ path: "/sign-in" }));
const theme = vi.hoisted(() => ({ resolvedTheme: "light", setTheme: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
vi.mock("next-themes", () => ({ useTheme: () => theme }));

import { SignedOutFrame } from "./signed-out-frame";

function show(path: string) {
  nav.path = path;
  return render(
    <SignedOutFrame>
      <p>form goes here</p>
    </SignedOutFrame>,
  );
}

describe("SignedOutFrame", () => {
  beforeEach(() => theme.setTheme.mockClear());

  it("frames sign-in with the photo panel, the form, the join card and the note", async () => {
    const { container } = show("/sign-in");
    expect(screen.getByRole("heading", { name: "Your time, pay and work, in one place." })).toBeTruthy();
    expect(screen.getByText("form goes here")).toBeTruthy();
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "New joiner? Activate" }).getAttribute("href")).toBe("/activate");
    const join = screen.getByRole("region", { name: "New joiners" });
    expect(within(join).getByRole("heading", { name: "New joiner?" })).toBeTruthy();
    expect(within(join).getByRole("link", { name: /Activate/ }).getAttribute("href")).toBe("/activate");
    expect(screen.getByText(/Encrypted sign-in/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts the form before the photo panel in reading order (CL-SO-1 #2)", () => {
    show("/sign-in");
    const form = screen.getByRole("region", { name: "Sign in" });
    const art = screen.getByRole("region", { name: "About the employee portal" });
    expect(form.compareDocumentPosition(art) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows nothing about a company's branches or holidays before sign-in (X-25)", () => {
    const { container } = show("/sign-in");
    expect(container.textContent).not.toMatch(/Chennai|Coimbatore|Bengaluru|Holiday|Christmas|Pongal/);
  });

  it("frames account recovery with its own words and a way back, and no join card", async () => {
    const { container } = show("/forgot-password");
    expect(screen.getByRole("heading", { name: "Locked out? We'll get you back in." })).toBeTruthy();
    expect(screen.getByText("Links expire in 1 hour")).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/sign-in");
    expect(screen.queryByRole("region", { name: "New joiners" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("uses the recovery words on the reset page too", () => {
    show("/reset-password");
    expect(screen.getByRole("heading", { name: "Locked out? We'll get you back in." })).toBeTruthy();
  });

  it("welcomes new joiners on the invitation and activation pages", () => {
    show("/invitation");
    expect(screen.getByRole("heading", { name: "Let's get you ready for day one." })).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Already activated? Sign in" }).getAttribute("href")).toBe(
      "/sign-in",
    );
  });

  it("switches the theme from the header", async () => {
    const user = userEvent.setup();
    show("/sign-in");
    const group = screen.getByRole("group", { name: "Theme" });
    await user.click(within(group).getByRole("button", { name: "Dark theme" }));
    expect(theme.setTheme).toHaveBeenCalledWith("dark");
  });

  it("offers help by email and the copyright in the footer", () => {
    show("/sign-in");
    const footer = screen.getByRole("contentinfo");
    expect(footer.textContent).toMatch(/ACubetech Solutions Pvt Ltd/);
    expect(within(footer).getByRole("link", { name: /it\.support@/ }).getAttribute("href")).toMatch(/^mailto:/);
  });
});
