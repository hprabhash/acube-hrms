// Field pieces of the signed-out screens: the opt-in Caps Lock warning (2026-12-12 design,
// Login "Caps Lock is on") and the leading icon.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field, PasswordField } from "./form-parts";

describe("PasswordField Caps Lock warning", () => {
  it("warns while Caps Lock is on and clears on blur", () => {
    render(<PasswordField label="Password" capsWarning />);
    const input = screen.getByLabelText("Password");
    expect(screen.queryByText("Caps Lock is on")).toBeNull();
    fireEvent.keyUp(input, { key: "A", modifierCapsLock: true });
    expect(screen.getByRole("status").textContent).toBe("Caps Lock is on");
    fireEvent.keyUp(input, { key: "a", modifierCapsLock: false });
    expect(screen.queryByText("Caps Lock is on")).toBeNull();
    fireEvent.keyUp(input, { key: "A", modifierCapsLock: true });
    fireEvent.blur(input);
    expect(screen.queryByText("Caps Lock is on")).toBeNull();
  });

  it("adds no live region unless asked", () => {
    render(<PasswordField label="Password" />);
    fireEvent.keyUp(screen.getByLabelText("Password"), { key: "A", modifierCapsLock: true });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("Field icon", () => {
  it("keeps the icon out of the accessible name", () => {
    render(<Field label="Email or employee ID" icon={<svg data-testid="ic" />} />);
    expect(screen.getByLabelText("Email or employee ID")).toBeTruthy();
    expect(screen.getByTestId("ic").parentElement?.getAttribute("aria-hidden")).toBe("true");
  });
});
