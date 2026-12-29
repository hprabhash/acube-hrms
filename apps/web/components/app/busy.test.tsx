// The busy state of action buttons (refinement R3): the button never changes size or name while its
// action runs, a leading icon becomes a same-size spinner, the rest show the design's dots, the
// state reaches assistive technology, and a dialog submits once however fast it is activated.
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("puts the announcement's region on the page first and its words after (review finding)", async () => {
    // A polite region inserted already filled is not announced reliably.
    const filledLater: string[] = [];
    const seen = new MutationObserver((records) => {
      for (const r of records) {
        const region = r.target instanceof Element ? r.target.closest('[role="status"]') : r.target.parentElement?.closest('[role="status"]');
        if (region) filledLater.push(region.textContent ?? "");
      }
    });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    const { rerender } = render(<Action busy={false} />);
    rerender(<Action busy />);
    await waitFor(() => expect(filledLater).toContain("Saving"));
    seen.disconnect();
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
    // One batch: React has not rendered the busy state between these, so only the dialog's own
    // guard stops the second and third submission (review finding: the test passed without it).
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.click(button);
    });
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

// UX-F-040 and UX-F-042: a busy button is disabled, which drops keyboard focus to the page in a
// browser; when the action ends, focus returns to the button. A double activation runs once.
describe("Busy focus and double activation", () => {
  function Action({ work }: { work: () => Promise<void> }) {
    const [busy, setBusy] = useState(false);
    return (
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          await work();
          setBusy(false);
        }}
      >
        <Busy busy={busy} label="Saving">
          Save
        </Busy>
      </button>
    );
  }

  it("returns focus to the button when the action ends, if the page took it", async () => {
    let finish = () => {};
    render(<Action work={() => new Promise<void>((r) => (finish = r))} />);
    const button = screen.getByRole("button", { name: "Save" });
    button.focus();
    fireEvent.click(button);
    expect(button.hasAttribute("disabled")).toBe(true);
    button.blur(); // what a browser does to a focused button that becomes disabled
    expect(document.activeElement).toBe(document.body);
    await act(async () => finish());
    expect(document.activeElement).toBe(button);
  });

  it("leaves focus alone when the person moved it elsewhere meanwhile", async () => {
    let finish = () => {};
    render(
      <>
        <Action work={() => new Promise<void>((r) => (finish = r))} />
        <input aria-label="Note" />
      </>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    button.focus();
    fireEvent.click(button);
    screen.getByRole("textbox", { name: "Note" }).focus();
    await act(async () => finish());
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Note" }));
  });

  // The callers' pattern, not a guard of Busy's: a button disabled while its action runs takes no
  // second click or Enter. The kit's own same-tick guards are tested with FormDialog (above) and
  // FormDrawer (form-drawer.test.tsx), where a second submit can land before React has rendered.
  it("takes no second activation while the button is disabled by its action", async () => {
    const work = vi.fn(() => new Promise<void>(() => {}));
    render(<Action work={work} />);
    const button = screen.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.click(button);
    expect(work).toHaveBeenCalledTimes(1);
  });
});
