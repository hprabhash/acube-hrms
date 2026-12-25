import * as React from "react";

const MOBILE_BREAKPOINT = 900; // shell switch (breakpoints.md)

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const isNarrow = () => window.innerWidth < MOBILE_BREAKPOINT;

/** True below the shell's breakpoint; false on the server and while hydrating. */
export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, isNarrow, () => false);
}
