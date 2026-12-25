// The busy state of action buttons (refinement R3): the button never changes size or name while its
// action runs, a leading icon becomes a same-size spinner, the rest show the design's dots, the
// state reaches assistive technology, and a dialog submits once however fast it is activated.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Save } from "lucide-react";
import { useState } from "react";
import { Busy } from "@/components/app/busy";
import { FormDialog, primaryClass } from "@/components/app/kit";

function Action({ busy, icon }: { busy: boolean; icon?: boolean }) {
  return (
    <button type="button" className={primaryClass} disabled={busy}>
      <Busy busy={busy} label="Saving…" icon={icon ? Save : undefined}>
        Save changes
      </Busy>
    </button>
  );
}

describe("Busy", () => {
  it("keeps the label in the button, so its name and box do not change", () => {
    const { rerender } = render(<Action busy={false} />);
    const button = screen.getByRole("button", { name: "Save changes" });
    const idle = button.textContent;
    rerender(<Action busy />);
    expect(screen.getByRole("button", { name: "Save changes" })).toBe(button);
    expect(button.textContent).toBe(idle);
    expect(button.textContent).not.toMatch(/Saving/);
  });

  it("covers a button without an icon with the design's dots, hidden from assistive technology", () => {
    const { container } = render(<Action busy />);
    const overlay = container.querySelector("[data-busyov]");
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute("aria-hidden")).toBe("true");
    expect(overlay?.querySelector(".ac-dots")).not.toBeNull();
  });

  it("swaps a leading icon for a spinner of the same size, with no overlay", () => {
    const { container, rerender } = render(<Action busy={false} icon />);
    const iconClass = container.querySelector("svg")?.getAttribute("class") ?? "";
    expect(container.querySelector("[data-busy-icon]")).toBeNull();
    rerender(<Action busy icon />);
    const spinner = container.querySelector("[data-busy-icon]");
    expect(spinner).not.toBeNull();
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    for (const size of iconClass.split(" ").filter((c) => c.startsWith("size-"))) expect(spinner?.getAttribute("class")).toContain(size);
    expect(container.querySelector("[data-busyov]")).toBeNull();
  });

  it("marks the button busy and announces the action once, outside the button", () => {
    const { rerender } = render(<Action busy={false} />);
    const button = screen.getByRole("button", { name: "Save changes" });
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<Action busy />);
    expect(button.getAttribute("aria-busy")).toBe("true");
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saving");
    expect(button.contains(status)).toBe(false);
    rerender(<Action busy={false} />);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("FormDialog busy", () => {
  function Dialog({ onSubmit }: { onSubmit: () => void }) {
    const [busy, setBusy] = useState(false);
    return (
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Reject request"
        submitLabel="Reject"
        busy={busy}
        onSubmit={() => {
          onSubmit();
          setBusy(true);
        }}
      >
        <input aria-label="Reason" />
      </FormDialog>
    );
  }

  it("submits once when Enter and a click land in the same tick", () => {
    const onSubmit = vi.fn();
    render(<Dialog onSubmit={onSubmit} />);
    const button = screen.getByRole("button", { name: "Reject" });
    const form = button.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("keeps the submit verb and focus while busy instead of showing a generic 'Saving…'", () => {
    render(<Dialog onSubmit={() => {}} />);
    const button = screen.getByRole("button", { name: "Reject" });
    button.focus();
    fireEvent.submit(button.closest("form")!);
    expect(screen.getByRole("button", { name: "Reject" })).toBe(button);
    expect(button.textContent).not.toMatch(/Saving/);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(button);
  });
});
