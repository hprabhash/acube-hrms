// The connection store behind the 503, offline and 401 states (IMP-127; SystemPages.dc.html):
// what the API's answers and the browser's network events say about reaching ACUBE.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkConnection,
  connectionState,
  noteAnswer,
  noteBrowserOffline,
  noteNetworkFailure,
  noteSignedOut,
  onRecovered,
  resetConnection,
  subscribeConnection,
} from "./connection";

afterEach(() => resetConnection());

const answering = (status: number) => vi.fn(async () => new Response(null, { status }));

describe("connection store", () => {
  it("starts reachable, online and signed in", () => {
    expect(connectionState()).toEqual({ offline: false, unavailable: false, signedOut: false });
  });

  it("marks the service unavailable on a 503 and tells subscribers", () => {
    const seen = vi.fn();
    const stop = subscribeConnection(seen);
    noteAnswer(503);
    expect(connectionState().unavailable).toBe(true);
    expect(seen).toHaveBeenCalled();
    stop();
  });

  it("keeps the 503 until a check reaches the API: one other answer is not enough", () => {
    noteAnswer(503);
    noteAnswer(200);
    expect(connectionState().unavailable).toBe(true);
  });

  it("goes offline on a network failure or the browser's offline event, and any answer brings it back", () => {
    noteNetworkFailure();
    expect(connectionState().offline).toBe(true);
    noteAnswer(404);
    expect(connectionState().offline).toBe(false);
    noteBrowserOffline();
    expect(connectionState().offline).toBe(true);
  });

  it("checks the API with the session lookup, same origin and uncached", async () => {
    noteAnswer(503);
    const f = answering(401);
    await checkConnection(f);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/auth/session");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("same-origin");
    // Any answer but 503 means the API is back; a 401 here does not sign anyone out.
    expect(connectionState()).toEqual({ offline: false, unavailable: false, signedOut: false });
  });

  it("stays unavailable when the check answers 503, and offline when it cannot connect", async () => {
    noteAnswer(503);
    await checkConnection(answering(503));
    expect(connectionState().unavailable).toBe(true);
    noteNetworkFailure();
    await checkConnection(vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(connectionState().offline).toBe(true);
  });

  it("ignores a slow check that answers after a newer one (Codex review)", async () => {
    noteAnswer(503);
    let finishOld: (r: Response) => void = () => {};
    const old = checkConnection(vi.fn(() => new Promise<Response>((r) => (finishOld = r))));
    await checkConnection(answering(200));
    finishOld(new Response(null, { status: 503 }));
    await old;
    expect(connectionState().unavailable).toBe(false);
  });

  it("tells recovery listeners once when the service or the connection comes back", async () => {
    const back = vi.fn();
    const stop = onRecovered(back);
    noteAnswer(200);
    expect(back).not.toHaveBeenCalled();
    noteNetworkFailure();
    noteAnswer(200);
    expect(back).toHaveBeenCalledTimes(1);
    noteAnswer(503);
    await checkConnection(answering(200));
    expect(back).toHaveBeenCalledTimes(2);
    stop();
    noteNetworkFailure();
    noteAnswer(200);
    expect(back).toHaveBeenCalledTimes(2);
  });

  it("records a signed-out answer only where a shell shows it", () => {
    expect(noteSignedOut()).toBe(false);
    expect(connectionState().signedOut).toBe(false);
    const stop = subscribeConnection(() => {});
    expect(noteSignedOut()).toBe(true);
    expect(connectionState().signedOut).toBe(true);
    stop();
  });

  it("hands out a stable snapshot between changes", () => {
    const a = connectionState();
    expect(connectionState()).toBe(a);
    noteNetworkFailure();
    expect(connectionState()).not.toBe(a);
  });
});
