// "New joiner? Activate" (2026-12-12 design, Login join card and header). Activation today is the
// invitation link (16-03-c1, invitations last 7 days: owner approval A12); the design's five-step
// wizard (Activate.dc.html) needs onboarding self-service that is not built (IMP-074). This page
// says how activation works and never pretends a step exists.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { ActivateHelp } from "./activate-help";

describe("ActivateHelp", () => {
  it("explains activation by invitation link and its limits", async () => {
    const { container } = render(<ActivateHelp />);
    expect(screen.getByRole("heading", { level: 1, name: "Activate your account" })).toBeTruthy();
    const steps = screen.getByRole("list", { name: "How to activate" });
    expect(steps.querySelectorAll("li")).toHaveLength(3);
    expect(steps.textContent).toMatch(/invitation/i);
    expect(screen.getByText(/works once and expires 7 days after it was sent/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/sign-in");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("does not ask for anything or offer a form", () => {
    const { container } = render(<ActivateHelp />);
    expect(container.querySelector("input, form")).toBeNull();
  });
});
