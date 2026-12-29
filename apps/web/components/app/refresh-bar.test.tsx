// UX-F-045: a filter, search or tab change reloads data already on screen; the data stays (no
// shift) and the shell says it is refreshing: a sweep under the top bar after a short wait, and the
// page marked busy for assistive technology. Nothing shows for a first load (skeletons do that).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { useLoad } from "@/components/app/use-load";
import { RefreshBar } from "@/components/app/refresh-bar";
import type { Result } from "@/lib/api-result";

function List({ load }: { load: (q: string) => Promise<Result<string>> }) {
  const [q, setQ] = useState("a");
  const [state] = useLoad(() => load(q), [q]);
  return (
    <main>
      <button type="button" onClick={() => setQ("b")}>
        Filter
      </button>
      <p>{state.kind === "ok" ? state.data : state.kind}</p>
    </main>
  );
}

afterEach(() => vi.useRealTimers());

describe("RefreshBar", () => {
  it("shows while data on screen reloads, and not for the first load", async () => {
    const pending: Array<(r: Result<string>) => void> = [];
    const load = (q: string) => new Promise<Result<string>>((r) => pending.push((x) => r(x)) && void q);
    render(
      <>
        <RefreshBar delay={0} />
        <List load={load} />
      </>,
    );
    await act(async () => {});
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    await act(async () => pending[0]!({ kind: "ok", data: "first" }));
    await act(async () => screen.getByRole("button", { name: "Filter" }).click());
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(screen.getByTestId("refresh-bar").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("first")).toBeTruthy();
    expect(document.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => pending[1]!({ kind: "ok", data: "second" }));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    expect(document.querySelector("main")?.hasAttribute("aria-busy")).toBe(false);
    expect(screen.getByText("second")).toBeTruthy();
  });
  // The wait itself (review finding: the test above runs with no delay). With the shell's own
  // delay a quick answer shows nothing, and a slow one shows the sweep only once the wait is over.
  function mount() {
    const pending: Array<(r: Result<string>) => void> = [];
    const load = (q: string) => new Promise<Result<string>>((r) => pending.push((x) => r(x)) && void q);
    render(
      <>
        <RefreshBar />
        <List load={load} />
      </>,
    );
    return pending;
  }

  it("shows nothing when the reload answers within the wait", async () => {
    vi.useFakeTimers();
    const pending = mount();
    await act(async () => pending[0]!({ kind: "ok", data: "first" }));
    await act(async () => screen.getByRole("button", { name: "Filter" }).click());
    await act(async () => vi.advanceTimersByTime(150));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    expect(document.querySelector("main")?.hasAttribute("aria-busy")).toBe(false);
    await act(async () => pending[1]!({ kind: "ok", data: "second" }));
    await act(async () => vi.advanceTimersByTime(500));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    expect(document.querySelector("main")?.hasAttribute("aria-busy")).toBe(false);
    expect(screen.getByText("second")).toBeTruthy();
  });

  it("shows the sweep once a reload has run longer than the wait, and takes it away with the answer", async () => {
    vi.useFakeTimers();
    const pending = mount();
    await act(async () => pending[0]!({ kind: "ok", data: "first" }));
    await act(async () => screen.getByRole("button", { name: "Filter" }).click());
    await act(async () => vi.advanceTimersByTime(199));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    await act(async () => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("refresh-bar")).toBeTruthy();
    expect(document.querySelector("main")?.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("first")).toBeTruthy();
    await act(async () => pending[1]!({ kind: "ok", data: "second" }));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
    expect(document.querySelector("main")?.hasAttribute("aria-busy")).toBe(false);
  });

  it("stays away through a first load however long it takes", async () => {
    vi.useFakeTimers();
    mount();
    await act(async () => vi.advanceTimersByTime(5000));
    expect(screen.queryByTestId("refresh-bar")).toBeNull();
  });
});
