"use client";
// A radio group with the WAI-ARIA radio group keyboard pattern, for the screens' hand-rolled
// `<button role="radio" aria-checked>` choices (segments, chips, cards). It replaces the
// `<div role="radiogroup">` around them; the radios themselves stay as they are.
// - One tab stop: the checked radio, or the first enabled one when none is checked.
// - ArrowRight/ArrowDown and ArrowLeft/ArrowUp move to the next or previous enabled radio and
//   select it (by clicking it, so its own onClick runs), wrapping at the ends; Home and End go to
//   the first and last.
// - Space selects the focused radio (a button's own behaviour; done here for any other element).
// - Disabled radios (`disabled` or `aria-disabled="true"`) are skipped.
import { useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent } from "react";

const enabled = (r: HTMLElement) => !(r as HTMLButtonElement).disabled && r.getAttribute("aria-disabled") !== "true";

function radiosOf(group: HTMLElement): HTMLElement[] {
  return Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')).filter((r) => r.closest('[role="radiogroup"]') === group);
}

/** Gives the group one tab stop: the checked enabled radio, else the first enabled one. */
function syncTabStop(group: HTMLElement) {
  const radios = radiosOf(group);
  const live = radios.filter(enabled);
  const stop = live.find((r) => r.getAttribute("aria-checked") === "true") ?? live[0];
  for (const r of radios) r.tabIndex = r === stop ? 0 : -1;
}

/** The radio a key moves to, or null when the key is not the group's. */
function target(live: HTMLElement[], from: number, key: string): HTMLElement | null {
  const n = live.length;
  if (key === "ArrowRight" || key === "ArrowDown") return live[(from + 1) % n]!;
  if (key === "ArrowLeft" || key === "ArrowUp") return live[(from - 1 + n) % n]!;
  if (key === "Home") return live[0]!;
  if (key === "End") return live[n - 1]!;
  return null;
}

export function RadioGroup({ onKeyDown, ...props }: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);

  // After every render: the checked radio may have changed, or radios come and gone.
  useLayoutEffect(() => {
    if (ref.current) syncTabStop(ref.current);
  });

  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    onKeyDown?.(e);
    const group = ref.current;
    if (e.defaultPrevented || !group || e.altKey || e.ctrlKey || e.metaKey) return;
    const radio = (e.target as HTMLElement).closest<HTMLElement>('[role="radio"]');
    if (!radio || radio.closest('[role="radiogroup"]') !== group) return;
    if (e.key === " ") {
      if (radio.tagName !== "BUTTON" && enabled(radio)) {
        e.preventDefault();
        radio.click();
      }
      return;
    }
    const live = radiosOf(group).filter(enabled);
    const from = live.indexOf(radio);
    if (from === -1) return;
    const next = target(live, from, e.key);
    if (!next) return;
    e.preventDefault();
    next.focus();
    // The click runs the radio's own onClick; the re-render then moves the tab stop.
    if (next.getAttribute("aria-checked") !== "true") next.click();
  }

  return <div role="radiogroup" ref={ref} onKeyDown={keyDown} {...props} />;
}
