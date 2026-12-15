"use client";
// Focus after a change (WCAG 2.4.3): when an action removes or replaces the control that ran it,
// focus would fall back to the dialog or the page. The screen names where it should go instead,
// in order of preference, and the first that is on screen and can take focus gets it once React
// has drawn the change. The outcome itself is said by the screen's status message.
import { useEffect, useState } from "react";

type Candidate = HTMLElement | null | undefined;

/** Focuses the first candidate that is in the document and takes focus; null when none did. */
export function focusFirst(candidates: readonly Candidate[]): HTMLElement | null {
  for (const el of candidates) {
    if (!el?.isConnected) continue;
    el.focus();
    if (el.ownerDocument.activeElement === el) return el;
  }
  return null;
}

/**
 * Returns a request to move focus once the next render is on screen: pass a function that finds
 * the candidates then (they may not exist yet when the request is made).
 */
export function useFocusAfter() {
  const [request, setRequest] = useState<{ find: () => readonly Candidate[] } | null>(null);
  useEffect(() => {
    if (request) focusFirst(request.find());
  }, [request]);
  return (find: () => readonly Candidate[]) => setRequest({ find });
}
