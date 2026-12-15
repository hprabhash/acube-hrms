// The shell's connection gate (IMP-127; SystemPages.dc.html "maint", "offline", "401"): the
// 503 and 401 stages take the page's place without unmounting it, so nothing typed is lost;
// the offline banner sits above the page in a polite live region; everything recovers by itself.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { noteAnswer, noteSignedOut, resetConnection } from "@/lib/connection";
import { ConnectionGate } from "./connection-gate";

let api = vi.fn(async () => new Response(null, { status: 200 }));

beforeEach(() => {
  api = vi.fn(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetConnection();
});

function Page() {
  return (
    <main>
      <h1>Leave</h1>
      <label>
        Reason
        <input />
      </label>
    </main>
  );
}

async function typeReason(text: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Reason"), text);
  return user;
}

describe("ConnectionGate", () => {
  it("shows the page and an empty live region while all is well", async () => {
    const { container } = render(<ConnectionGate><Page /></ConnectionGate>);
    expect(screen.getByRole("heading", { name: "Leave" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("on a 503, puts the stage in the page's place, keeps what was typed and focuses the stage", async () => {
    render(<ConnectionGate><Page /></ConnectionGate>);
    await typeReason("Family function");
    act(() => noteAnswer(503));
    const heading = screen.getByRole("heading", { level: 1, name: "ACUBE is unavailable right now" });
    expect(document.activeElement).toBe(heading);
    // The page is hidden, not removed: one main landmark, and the typed text is still there.
    expect(screen.queryByRole("heading", { name: "Leave" })).toBeNull();
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect((screen.getByLabelText("Reason", { selector: "input" }) as HTMLInputElement).value).toBe("Family function");
  });

  it("tries again by asking the API, and brings the page back with focus and an announcement", async () => {
    render(<ConnectionGate><Page /></ConnectionGate>);
    const user = await typeReason("Family function");
    act(() => noteAnswer(503));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(api).toHaveBeenCalledWith("/api/v1/auth/session", expect.objectContaining({ cache: "no-store" }));
    await screen.findByRole("heading", { name: "Leave" });
    expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("Family function");
    expect(screen.getByRole("status").textContent).toBe("ACUBE is available again.");
    expect(document.activeElement?.getAttribute("data-connection-page")).toBe("");
  });

  it("stays on the stage while the API still answers 503", async () => {
    api.mockResolvedValue(new Response(null, { status: 503 }));
    render(<ConnectionGate><Page /></ConnectionGate>);
    act(() => noteAnswer(503));
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: "ACUBE is unavailable right now" })).toBeTruthy();
  });

  it("checks again by itself every 15 seconds while unavailable", async () => {
    vi.useFakeTimers();
    render(<ConnectionGate><Page /></ConnectionGate>);
    act(() => noteAnswer(503));
    expect(api).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(api).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Leave" })).toBeTruthy();
  });

  it("shows the offline banner in the live region when the browser goes offline, and keeps the page usable", async () => {
    const { container } = render(<ConnectionGate><Page /></ConnectionGate>);
    await typeReason("Family");
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("You're offline");
    expect(screen.getByRole("heading", { name: "Leave" })).toBeTruthy();
    // Focus is not taken from what the person is doing.
    expect(document.activeElement).toBe(screen.getByLabelText("Reason"));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("clears the banner when the browser is back online and the API answers, and says so", async () => {
    render(<ConnectionGate><Page /></ConnectionGate>);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("You're back online."));
    expect(api).toHaveBeenCalledWith("/api/v1/auth/session", expect.anything());
  });

  it("reads the browser's offline flag when it mounts", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<ConnectionGate><Page /></ConnectionGate>);
    expect(screen.getByRole("status").textContent).toContain("You're offline");
    online.mockRestore();
  });

  it("on a signed-out answer, shows the 401 stage with sign-in, focused", () => {
    render(<ConnectionGate><Page /></ConnectionGate>);
    act(() => {
      noteSignedOut();
    });
    const heading = screen.getByRole("heading", { level: 1, name: "You've been signed out" });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")).toBe("/sign-in");
    expect(screen.queryByRole("heading", { name: "Leave" })).toBeNull();
  });

  it("moves focus to the 401 stage when it replaces the 503 stage", () => {
    render(<ConnectionGate><Page /></ConnectionGate>);
    act(() => noteAnswer(503));
    act(() => {
      noteSignedOut();
    });
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "You've been signed out" }));
  });
});
