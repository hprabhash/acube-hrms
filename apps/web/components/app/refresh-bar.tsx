"use client";
// The shell's refresh signal (UX-F-045): while data already on screen reloads (a filter, search or
// tab change), a 2px sweep runs along the bottom edge of the top bar and the page is marked aria-busy. It waits
// `delay` ms first, so a fast answer shows nothing. A first load has its skeletons instead.
import { useEffect, useState } from "react";
import { onRefreshing } from "@/components/app/use-load";

export function RefreshBar({ delay = 200 }: { delay?: number }) {
  const [count, setCount] = useState(0);
  const [show, setShow] = useState(false);
  useEffect(() => onRefreshing(setCount), []);
  // Nothing is refetching: the sweep goes at once. Checked on every render, so a timer that fires
  // late cannot leave it on.
  if (count === 0 && show) setShow(false);
  useEffect(() => {
    if (count === 0) return;
    const t = setTimeout(() => setShow(true), delay);
    return () => clearTimeout(t);
  }, [count, delay]);
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    if (show) main.setAttribute("aria-busy", "true");
    else main.removeAttribute("aria-busy");
  }, [show]);
  if (!show) return null;
  return (
    <div data-testid="refresh-bar" aria-hidden="true" className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full">
      <div className="ac-refresh-sweep h-full w-1/3 rounded-full bg-ac-primary" />
    </div>
  );
}
