// useLoad and goToSignIn with the connection store (IMP-127): a screen whose load failed while
// ACUBE was unavailable or offline loads again by itself once it is back, and a signed-out
// answer shows the shell's 401 stage instead of an unexplained jump to sign-in.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/lib/api-result";
import { connectionState, noteAnswer, noteNetworkFailure, resetConnection, subscribeConnection, checkConnection } from "@/lib/connection";
import { useState } from "react";
import { goToSignIn, onRefreshing, useLoad } from "./use-load";

afterEach(() => resetConnection());

function Probe({ load }: { load: () => Promise<Result<string>> }) {
  const [state] = useLoad(load, []);
  return <p>{state.kind === "ok" ? state.data : state.kind}</p>;
}

describe("useLoad after the connection comes back", () => {
  it("loads again when ACUBE is back after a 503", async () => {
    const load = vi
      .fn<() => Promise<Result<string>>>()
      // As call() does: the 503 is noted before the screen gets its answer.
      .mockImplementationOnce(async () => (noteAnswer(503), { kind: "unavailable" }))
      .mockResolvedValue({ kind: "ok", data: "Loaded" });
    render(<Probe load={load} />);
    await screen.findByText("unavailable");
    await act(() => checkConnection(async () => new Response(null, { status: 200 })));
    await screen.findByText("Loaded");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loads again when the browser is back online after a network failure", async () => {
    const load = vi
      .fn<() => Promise<Result<string>>>()
      .mockImplementationOnce(async () => (noteNetworkFailure(), { kind: "error" }))
      .mockResolvedValue({ kind: "ok", data: "Loaded" });
    render(<Probe load={load} />);
    await screen.findByText("error");
    act(() => noteAnswer(200));
    await screen.findByText("Loaded");
  });

  it("leaves a screen that loaded fine alone", async () => {
    const load = vi.fn<() => Promise<Result<string>>>().mockResolvedValue({ kind: "ok", data: "Loaded" });
    render(<Probe load={load} />);
    await screen.findByText("Loaded");
    noteNetworkFailure();
    act(() => noteAnswer(200));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  });

  it("leaves a server error alone: only loads that failed while ACUBE was down load again", async () => {
    // A 500 arrives while the connection is fine; another call's network failure and recovery
    // must not rerun it, or two failing loads could keep rerunning each other.
    const load = vi.fn<() => Promise<Result<string>>>().mockResolvedValue({ kind: "error" });
    render(<Probe load={load} />);
    await screen.findByText("error");
    noteNetworkFailure();
    act(() => noteAnswer(200));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("leaves a refusal alone: coming back online does not change a 403", async () => {
    const load = vi.fn<() => Promise<Result<string>>>().mockResolvedValue({ kind: "forbidden" });
    render(<Probe load={load} />);
    await screen.findByText("forbidden");
    noteNetworkFailure();
    act(() => noteAnswer(200));
    expect(load).toHaveBeenCalledTimes(1);
  });
});

// A load whose dependency changes (review finding: no test had an answer out of order). The data on
// screen stays while the next load runs, the last request wins whatever order the answers come in,
// and only a reload of data already shown counts as a refresh.
describe("useLoad when its dependency changes", () => {
  function Keyed({ load }: { load: (q: string) => Promise<Result<string>> }) {
    const [q, setQ] = useState("a");
    const [state, reload] = useLoad(() => load(q), [q]);
    return (
      <>
        <button type="button" onClick={() => setQ("b")}>
          Change
        </button>
        <button type="button" onClick={reload}>
          Reload
        </button>
        <p data-testid="state">{state.kind === "ok" ? state.data : state.kind}</p>
      </>
    );
  }
  function held() {
    const answer = new Map<string, Array<(r: Result<string>) => void>>();
    const load = vi.fn((q: string) => new Promise<Result<string>>((r) => answer.set(q, [...(answer.get(q) ?? []), r])));
    const give = (q: string, r: Result<string>, n = 0) => act(async () => answer.get(q)![n]!(r));
    return { load, give };
  }
  const shown = () => screen.getByTestId("state").textContent;

  it("keeps the data on screen while the next load runs, then shows the new answer", async () => {
    const { load, give } = held();
    render(<Keyed load={load} />);
    expect(shown()).toBe("loading");
    await give("a", { kind: "ok", data: "for a" });
    expect(shown()).toBe("for a");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(shown()).toBe("for a");
    await give("b", { kind: "ok", data: "for b" });
    expect(shown()).toBe("for b");
  });

  it("shows the last request's answer when an earlier one arrives after it", async () => {
    const { load, give } = held();
    render(<Keyed load={load} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await give("b", { kind: "ok", data: "for b" });
    expect(shown()).toBe("for b");
    await give("a", { kind: "ok", data: "for a" });
    expect(shown()).toBe("for b");
  });

  it("does not let an earlier request's failure replace the later answer", async () => {
    const { load, give } = held();
    render(<Keyed load={load} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await give("b", { kind: "ok", data: "for b" });
    await give("a", { kind: "error" });
    expect(shown()).toBe("for b");
  });

  it("replaces data on screen with a refusal of the next load", async () => {
    const { load, give } = held();
    render(<Keyed load={load} />);
    await give("a", { kind: "ok", data: "for a" });
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await give("b", { kind: "forbidden" });
    expect(shown()).toBe("forbidden");
  });

  it("counts a reload of data on screen as a refresh, and a first load not", async () => {
    const counts: number[] = [];
    const stop = onRefreshing((n) => counts.push(n));
    const { load, give } = held();
    render(<Keyed load={load} />);
    await act(async () => {});
    expect(Math.max(...counts)).toBe(0);
    await give("a", { kind: "ok", data: "for a" });
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(counts.at(-1)).toBe(1);
    await give("a", { kind: "ok", data: "again" }, 1);
    expect(counts.at(-1)).toBe(0);
    expect(shown()).toBe("again");
    stop();
  });
});

describe("goToSignIn", () => {
  it("shows the shell's 401 stage where there is a shell, and goes nowhere", () => {
    const stop = subscribeConnection(() => {});
    const assign = vi.fn();
    goToSignIn(assign);
    expect(connectionState().signedOut).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    stop();
  });

  it("goes to sign-in where there is no shell", () => {
    const assign = vi.fn();
    goToSignIn(assign);
    expect(assign).toHaveBeenCalledWith("/sign-in");
  });
});
