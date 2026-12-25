"use client";
// Loads one API result for a screen, with a reload. A signed-out answer shows the shell's 401
// stage (or goes to sign-in without a shell); every other refusal is kept for the screen to show.
// A load that failed while ACUBE was unavailable or offline runs again when it is back (IMP-127).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Fail, Result } from "@/lib/api-result";
import { connectionState, noteSignedOut, onRecovered } from "@/lib/connection";

// Refetches of data already on screen (a filter, search or tab change, or a reload), counted for
// the shell's refresh bar (UX-F-045). The data stays while they run, so nothing shifts.
let refreshing = 0;
const refreshListeners = new Set<(n: number) => void>();
function noteRefresh(delta: number) {
  refreshing = Math.max(0, refreshing + delta);
  refreshListeners.forEach((l) => l(refreshing));
}
/** Calls `listener` with the number of refetches running; returns the unsubscribe. */
export function onRefreshing(listener: (n: number) => void): () => void {
  refreshListeners.add(listener);
  listener(refreshing);
  return () => refreshListeners.delete(listener);
}

export type Loaded<T> = { kind: "loading" } | { kind: "ok"; data: T; etag?: string } | Fail;

/** Ends the screen's work after a 401: the shell's 401 stage, or sign-in where there is no shell. */
export function goToSignIn(assign: (url: string) => void = (url) => window.location.assign(url)) {
  if (!noteSignedOut()) assign("/sign-in");
}

// Failures that may pass once the connection or the service is back; refusals stay as they are.
const RETRYABLE = new Set<Loaded<unknown>["kind"]>(["error", "unavailable"]);

export function useLoad<T>(load: () => Promise<Result<T>>, deps: readonly unknown[]): [Loaded<T>, () => void] {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  const seq = useRef(0);
  const failedWhileDown = useRef(false);
  const shown = useRef(false); // data is on screen
  const run = useCallback(() => {
    const n = ++seq.current;
    setState((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    const refetch = shown.current;
    if (refetch) noteRefresh(1);
    void load().then((r) => {
      if (refetch) noteRefresh(-1);
      if (n !== seq.current) return;
      shown.current = r.kind === "ok";
      if (r.kind === "signed_out") goToSignIn();
      // Only a failure while ACUBE was down loads again on recovery: a 500 on a working
      // connection would fail again, and two such loads could keep rerunning each other.
      const c = connectionState();
      failedWhileDown.current = RETRYABLE.has(r.kind) && (c.offline || c.unavailable);
      setState(r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo -- the caller passes the dependency list, as with useEffect: that is this hook's contract
  }, deps);
  useEffect(() => run(), [run]);
  useEffect(
    () =>
      onRecovered(() => {
        if (!failedWhileDown.current) return;
        failedWhileDown.current = false;
        run();
      }),
    [run],
  );
  return [state, run];
}

/** Words for a field error code from the API's 422 answers. */
export function fieldMessage(code: string | undefined, label: string): string | undefined {
  if (!code) return undefined;
  switch (code) {
    case "required":
      return `Enter ${label.toLowerCase()}.`;
    case "too_long":
      return `${label} is too long.`;
    case "too_short":
      return `${label} is too short.`;
    case "out_of_range":
      return `${label} is outside the allowed range.`;
    case "pattern":
    case "invalid":
    case "invalid_format":
      return `${label} is not valid.`;
    case "cycle":
      return "A department cannot sit under itself or one of its own sub-departments.";
    case "not_found":
      return `${label} no longer exists.`;
    case "wrong_year":
      return "The date must fall in the calendar's year.";
    default:
      return `${label} is not valid.`;
  }
}
