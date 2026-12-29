"use client";
// The timesheet's layout switch (UX-C-015): below 900px (the shell's breakpoint, breakpoints.md) the
// week is a day tablist with entry cards and a bottom action bar (TimesheetMobile.dc.html); from 900px
// it is the column table (Timesheet.dc.html). Only one layout is rendered, so each control exists once.
import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 899.98px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const m = window.matchMedia(QUERY);
  m.addEventListener?.("change", onChange);
  return () => m.removeEventListener?.("change", onChange);
}

const snapshot = () =>
  typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches;

/** True below 900px; false on the server and where matchMedia is missing. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
