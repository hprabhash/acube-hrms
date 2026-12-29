// The kit's form drawer (review findings, 2026-12-25): its problem sits beside the buttons, so no
// field moves and it is on screen where the person just pressed Save; it submits once; and a stray
// click outside does not throw a long form away.
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormDrawer } from "@/components/app/form-drawer";

function Drawer({ busy = false, problem = null, onSubmit = () => {}, onClose = () => {} }: { busy?: boolean; problem?: string | null; onSubmit?: () => void; onClose?: () => void }) {
  return (
    <FormDrawer title="Add employee" description="Twelve fields" submitLabel="Add employee" busy={busy} problem={problem} onClose={onClose} onSubmit={onSubmit}>
      <input aria-label="First name" />
    </FormDrawer>
  );
}

describe("FormDrawer", () => {
  it("shows its problem in the footer beside the buttons, not above the fields", () => {
    render(<Drawer problem="No seats are left on your plan." />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("No seats are left on your plan.");
    const submit = screen.getByRole("button", { name: "Add employee" });
    const field = screen.getByRole("textbox", { name: "First name" });
    // The same row as the buttons, and not in the scrolling body that holds the fields.
    expect(alert.parentElement!.contains(submit)).toBe(true);
    expect(alert.parentElement!.contains(field)).toBe(false);
  });

  it("submits once when Enter and a click land in the same tick", () => {
    const onSubmit = vi.fn();
    render(<Drawer onSubmit={onSubmit} />);
    const submit = screen.getByRole("button", { name: "Add employee" });
    const form = submit.closest("form")!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.click(submit);
    });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("keeps the save button focusable while busy", () => {
    render(<Drawer busy />);
    const submit = screen.getByRole("button", { name: "Add employee" });
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });

  it("closes with Cancel, Close and Escape, but not with a click outside", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Drawer onClose={onClose} />);
    await user.type(screen.getByRole("textbox", { name: "First name" }), "Asha");
    // A stray click on the scrim.
    const scrim = document.querySelector('[data-slot="sheet-overlay"]') ?? document.body;
    await user.pointer({ keys: "[MouseLeft]", target: scrim });
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
