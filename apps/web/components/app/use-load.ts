"use client";
// Loads one API result for a screen, with a reload. A signed-out answer sends the user to
// sign-in; every other refusal is kept for the screen to show.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Fail, Result } from "@/lib/api-result";

export type Loaded<T> = { kind: "loading" } | { kind: "ok"; data: T; etag?: string } | Fail;

export function goToSignIn() {
  window.location.assign("/sign-in");
}

export function useLoad<T>(load: () => Promise<Result<T>>, deps: readonly unknown[]): [Loaded<T>, () => void] {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  const seq = useRef(0);
  const run = useCallback(() => {
    const n = ++seq.current;
    setState((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    void load().then((r) => {
      if (n !== seq.current) return;
      if (r.kind === "signed_out") goToSignIn();
      setState(r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => run(), [run]);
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
