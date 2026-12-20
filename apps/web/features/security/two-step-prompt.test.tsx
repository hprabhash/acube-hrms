// Z-13 (KL-68): a privileged person without two-step is prompted on every page; their roles
// give them nothing until they set it up (11.5).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { TwoStepPrompt } from "./two-step-prompt";

describe("TwoStepPrompt", () => {
  it("asks a privileged person without two-step to set it up", async () => {
    const { container } = render(<TwoStepPrompt required enabled={false} />);
    const note = screen.getByRole("region", { name: "Set up two-step verification" });
    expect(note.textContent).toContain("Your role needs it before you can use administrator, HR or payroll features.");
    expect(screen.getByRole("link", { name: "Set it up now" }).getAttribute("href")).toBe("/setup/two-step");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says nothing when two-step is not required or already on", () => {
    const { container, rerender } = render(<TwoStepPrompt required={false} enabled={false} />);
    expect(container.innerHTML).toBe("");
    rerender(<TwoStepPrompt required enabled />);
    expect(container.innerHTML).toBe("");
  });
});
