"use client";
import { useEffect, useState } from "react";

/**
 * False for the first commit, then true. A polite live region is put on the page empty and filled
 * after: one that is inserted with its words already in it is not announced reliably (VoiceOver and
 * JAWS often miss it). The toast and the busy announcement use this; an alert does not need it.
 */
export function useFilledAfterMount(): boolean {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the region must be committed empty before its words arrive, so the words come in a second commit by design.
    setFilled(true);
  }, []);
  return filled;
}
