"use client";
// The busy state of an action button, with zero layout shift (refinement R3; DesignSystem.dc.html
// L178-186; audit UX-F-030 to UX-F-042). One implementation for every button in the app:
//
//  - The label never changes while the action runs, so the button keeps its width and height.
//    (Before, "Save" became "Saving…" with a spinner in front, and the button grew.)
//  - A button that names its leading icon (`icon`) shows a spinner of the same size in its place.
//  - Any other button keeps its content in the box, made transparent, under the design's three
//    dots (the `[data-busyov]` rules in app/motion.css).
//  - The button is marked aria-busy, and `label` ("Saving") is announced once, politely, by a
//    live region outside the button, so the button's own name stays the same.
//  - Busy is not "unavailable": the button is not dimmed.
//  - A focused button that is disabled while busy loses focus to the page in a browser; when the
//    action ends, focus returns to it, unless the person or the screen moved focus meanwhile.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useFilledAfterMount } from "@/components/app/live";
import { createPortal } from "react-dom";
import { LoaderCircle, type LucideIcon } from "lucide-react";

export function Busy({
  busy,
  label,
  icon: Icon,
  iconClassName = "size-4",
  iconStroke,
  children,
}: {
  busy: boolean;
  /** What is happening, announced to screen readers ("Saving", "Sending for approval"). */
  label: string;
  /** The button's leading icon; while busy a spinner of the same size takes its place. */
  icon?: LucideIcon;
  /** The icon's size classes; the spinner takes the same box. */
  iconClassName?: string;
  iconStroke?: number;
  children?: ReactNode;
}) {
  const mark = useRef<HTMLSpanElement>(null);
  const hadFocus = useRef(false);
  // Layout effect: runs before the browser moves focus off the now-disabled button.
  useLayoutEffect(() => {
    const button = mark.current?.parentElement;
    if (!button) return;
    if (busy) {
      hadFocus.current = document.activeElement === button;
      return;
    }
    if (!hadFocus.current) return;
    hadFocus.current = false;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (lost && button.isConnected && !(button as HTMLButtonElement).disabled) button.focus();
  }, [busy]);
  useEffect(() => {
    const button = mark.current?.parentElement;
    if (!button) return;
    if (busy) button.setAttribute("aria-busy", "true");
    else button.removeAttribute("aria-busy");
  }, [busy]);
  return (
    <>
      <span ref={mark} hidden />
      {Icon &&
        (busy ? (
          <LoaderCircle aria-hidden="true" data-busy-icon="" className={`${iconClassName} shrink-0 animate-ac-spin`} strokeWidth={iconStroke} />
        ) : (
          <Icon aria-hidden="true" className={`${iconClassName} shrink-0`} strokeWidth={iconStroke} />
        ))}
      {children}
      {busy && !Icon && (
        <span data-busyov="" aria-hidden="true">
          <span className="ac-dots" />
        </span>
      )}
      <BusyAnnouncement busy={busy} label={label} />
    </>
  );
}

// document.body never changes, so there is nothing to subscribe to.
const noChange = () => () => {};

/** Announces `label` once when an action starts; outside the button, so its name never changes. */
function BusyAnnouncement({ busy, label }: { busy: boolean; label: string }) {
  // The page's body once this is in the browser; none on the server and while hydrating.
  const host = useSyncExternalStore(noChange, () => document.body, () => null);
  if (!host || !busy) return null;
  return createPortal(<Announcement words={label.replace(/…$/, "")} />, host);
}

/** The region first, its words after (useFilledAfterMount): mounted only while the action runs. */
function Announcement({ words }: { words: string }) {
  const filled = useFilledAfterMount();
  return (
    <span role="status" className="sr-only">
      {filled ? words : ""}
    </span>
  );
}
