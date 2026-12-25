// Toasts (D-68; candidate §14; Timesheet.dc.html L1239-1266 toastRun): one async action maps to one
// toast that changes phase in place, from loading to a detailed success or error, with actions such as
// Undo or Retry. Success and loading are polite status messages; an error is an alert that stays
// until dismissed.
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toasts, runToast } from "@/components/app/toast";

// test/setup.ts mounts the toaster for every test, as the root layout does in the app.
describe("toasts", () => {
  it("changes one toast from loading to success in place, with its actions", async () => {
    const user = userEvent.setup();
    const undo = vi.fn();
    let id = "";
    act(() => {
      id = toasts.loading({ title: "Submitting timesheet…", description: "30 Nov – 6 Dec" });
    });
    const loading = await screen.findByRole("status", { name: /Submitting timesheet/ });
    expect(loading.getAttribute("data-phase")).toBe("loading");
    act(() => {
      toasts.success({ title: "Timesheet submitted", description: "Sent to Priya for approval", actions: [{ label: "Recall", onClick: undo }] }, id);
    });
    await waitFor(() => expect(screen.getByRole("status", { name: /Timesheet submitted/ }).getAttribute("data-phase")).toBe("success"));
    expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(1);
    expect(screen.getByText("Sent to Priya for approval")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Recall" }));
    expect(undo).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(0));
  });

  it("shows an error as an alert with Retry that stays until dismissed", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    act(() => {
      toasts.error({ title: "Couldn't submit", description: "Try again in a moment.", actions: [{ label: "Retry", onClick: retry, primary: true }] });
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't submit");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    // Choosing an action closes the toast.
    await waitFor(() => expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(0));
    act(() => {
      toasts.error({ title: "Still failing" });
    });
    await user.click(await screen.findByRole("button", { name: "Dismiss notification" }));
    await waitFor(() => expect(screen.queryAllByRole("alert").map((a) => a.textContent)).toEqual([]));
  });

  it("runToast keeps one toast per action and maps the result", async () => {
    let finish: (v: { ok: boolean }) => void = () => {};
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = runToast(() => new Promise<{ ok: boolean }>((r) => (finish = r)), {
        loading: { title: "Saving…" },
        done: (r) => (r.ok ? { phase: "success", title: "Saved" } : { phase: "error", title: "Not saved" }),
      });
    });
    await screen.findByRole("status", { name: /Saving/ });
    await act(async () => {
      finish({ ok: false });
      await done;
    });
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved");
    expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(1);
  });

  it("closes the toast and reports an error when the work throws", async () => {
    await act(async () => {
      await runToast(() => Promise.reject(new Error("network")), { loading: { title: "Saving…" }, done: () => ({ phase: "success", title: "Saved" }) }).catch(() => {});
    });
    expect((await screen.findByRole("alert")).textContent).toContain("That didn't work");
    expect(document.body.textContent).not.toContain("network");
  });

  it("closes a success after 6 seconds, but not while it is hovered", () => {
    vi.useFakeTimers();
    try {
      act(() => {
        toasts.success({ title: "Saved" });
      });
      const slot = document.querySelector("[data-toast-slot]")!;
      fireEvent.mouseEnter(slot);
      act(() => vi.advanceTimersByTime(10_000));
      expect(screen.getByRole("status", { name: "Saved" })).toBeTruthy();
      fireEvent.mouseLeave(slot);
      act(() => vi.advanceTimersByTime(6_200));
      expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps at most three toasts, newest first", () => {
    act(() => {
      for (const n of [1, 2, 3, 4]) toasts.error({ title: `Problem ${n}` });
    });
    expect(screen.getAllByRole("alert").map((a) => a.textContent?.match(/Problem \d/)?.[0])).toEqual(["Problem 4", "Problem 3", "Problem 2"]);
  });
});

// Sweep B finding: an open modal hides the rest of the page from assistive technology; the toaster
// must stay announced and usable over a sheet or dialog, and using a toast must not close it.
describe("toasts over an open dialog", () => {
  it("stay announced and their actions work without closing the dialog", async () => {
    const { Dialog, DialogContent, DialogTitle, DialogDescription } = await import("@/components/ui/dialog");
    const { render } = await import("@testing-library/react");
    const user = userEvent.setup();
    const undo = vi.fn();
    const close = vi.fn();
    render(
      <Dialog open onOpenChange={close}>
        <DialogContent>
          <DialogTitle>Ticket</DialogTitle>
          <DialogDescription>Details</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    act(() => {
      toasts.success({ title: "Reply sent", actions: [{ label: "Undo", onClick: undo }] });
    });
    const toast = await screen.findByRole("status", { name: "Reply sent" });
    expect(toast.closest("[aria-hidden=true]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });
});

// Review findings (2026-12-25): a polite region that is inserted already filled is not announced
// reliably, a modal's focus trap pulled focus back out of the toaster, and dismissing a toast from
// the keyboard dropped focus to the body.
describe("toasts for assistive technology and the keyboard", () => {
  it("puts the toast's region on the page first and its words after, and keeps that region through its phases", async () => {
    const filledLater: boolean[] = [];
    const seen = new MutationObserver((records) => {
      for (const r of records)
        if (r.addedNodes.length && r.target instanceof Element && r.target.closest("[data-ac-toast]")) filledLater.push(true);
    });
    seen.observe(document.body, { childList: true, subtree: true });
    let id = "";
    act(() => {
      id = toasts.loading({ title: "Saving the roster" });
    });
    const region = await screen.findByRole("status", { name: "Saving the roster" });
    await waitFor(() => expect(filledLater.length).toBeGreaterThan(0));
    act(() => {
      toasts.success({ title: "Roster saved" }, id);
    });
    // The same element, with new words: a change inside a live region is what gets announced.
    expect(await screen.findByRole("status", { name: "Roster saved" })).toBe(region);
    seen.disconnect();
    act(() => toasts.dismiss(id));
  });

  it("is reached with Alt+T while a dialog is open, and gives focus back when the toast goes", async () => {
    const { Dialog, DialogContent, DialogTitle, DialogDescription } = await import("@/components/ui/dialog");
    const { render } = await import("@testing-library/react");
    const user = userEvent.setup();
    const retry = vi.fn();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Clearance</DialogTitle>
          <DialogDescription>Each team clears its part.</DialogDescription>
          <button type="button">Mark IT cleared</button>
        </DialogContent>
      </Dialog>,
    );
    const inDialog = screen.getByRole("button", { name: "Mark IT cleared" });
    inDialog.focus();
    act(() => {
      toasts.error({ title: "Couldn't clear IT", actions: [{ label: "Retry", onClick: retry }] });
    });
    await screen.findByRole("alert", { name: "Couldn't clear IT" });
    await user.keyboard("{Alt>}t{/Alt}");
    const retryButton = screen.getByRole("button", { name: "Retry" });
    // The dialog's focus trap leaves focus in the toast.
    await waitFor(() => expect(document.activeElement).toBe(retryButton));
    await user.keyboard("{Enter}");
    expect(retry).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(0));
    await waitFor(() => expect(document.activeElement).toBe(inDialog));
  });

  it("gives focus back to the page when a toast used from the keyboard goes, with no dialog open", async () => {
    const { render } = await import("@testing-library/react");
    const user = userEvent.setup();
    render(<button type="button">Submit week</button>);
    const onPage = screen.getByRole("button", { name: "Submit week" });
    onPage.focus();
    act(() => {
      toasts.success({ title: "Week submitted", actions: [{ label: "Recall", onClick: () => {} }] });
    });
    await screen.findByRole("status", { name: "Week submitted" });
    await user.keyboard("{Alt>}t{/Alt}");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Recall" })));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.querySelectorAll("[data-ac-toast]")).toHaveLength(0));
    await waitFor(() => expect(document.activeElement).toBe(onPage));
  });
});
