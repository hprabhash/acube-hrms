// useLoad and goToSignIn with the connection store (IMP-127): a screen whose load failed while
// ACUBE was unavailable or offline loads again by itself once it is back, and a signed-out
// answer shows the shell's 401 stage instead of an unexplained jump to sign-in.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/lib/api-result";
import { connectionState, noteAnswer, noteNetworkFailure, resetConnection, subscribeConnection, checkConnection } from "@/lib/connection";
import { goToSignIn, useLoad } from "./use-load";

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
