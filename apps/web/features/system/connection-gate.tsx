"use client";
// The shell's connection gate (IMP-127; SystemPages.dc.html "maint", "offline" and "401").
// - 503 or 401: the stage takes the page's place. The page stays mounted but hidden, so
//   nothing typed is lost, and focus moves to the stage heading.
// - Offline: a banner above the page, in a polite live region; the page stays usable.
// While the service or the connection is down, the API is checked every 15 seconds, on the
// browser's `online` event and on "Try again". When it is back, the page returns, focus goes
// to it, the change is announced, and failed loads run again (useLoad).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  checkConnection,
  connectionState,
  noteBrowserOffline,
  serverConnectionState,
  subscribeConnection,
} from "@/lib/connection";
import { OfflineBanner, SignedOutState, UnavailableState } from "./system-pages";

const CHECK_EVERY_MS = 15_000;
const ANNOUNCE_FOR_MS = 6_000;

export function ConnectionGate({ children }: { children: ReactNode }) {
  const { offline, unavailable, signedOut } = useSyncExternalStore(subscribeConnection, connectionState, serverConnectionState);
  const [checking, setChecking] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const stage = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // The 401 stage wins over the 503 one: only signing in again ends it.
  const stageKind = signedOut ? "401" : unavailable ? "503" : null;
  const blocked = stageKind !== null;
  const down = offline || unavailable;

  const check = useCallback(async () => {
    setChecking(true);
    try {
      await checkConnection();
    } finally {
      setChecking(false);
    }
  }, []);

  // The browser's own network events, and its flag when the shell mounts.
  useEffect(() => {
    if (!navigator.onLine) noteBrowserOffline();
    const goneOffline = () => noteBrowserOffline();
    const backOnline = () => void checkConnection();
    window.addEventListener("offline", goneOffline);
    window.addEventListener("online", backOnline);
    return () => {
      window.removeEventListener("offline", goneOffline);
      window.removeEventListener("online", backOnline);
    };
  }, []);

  // Checks by itself while down; never after a sign-out, which only signing in again ends.
  useEffect(() => {
    if (!down || signedOut) return;
    const timer = window.setInterval(() => void checkConnection(), CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [down, signedOut]);

  // Focus follows the stage in and out; recovery is announced.
  const was = useRef({ stageKind, offline, unavailable });
  useEffect(() => {
    const before = was.current;
    was.current = { stageKind, offline, unavailable };
    // A new stage (or one stage replacing another) takes focus; the page gets it back after.
    if (stageKind && stageKind !== before.stageKind) stage.current?.querySelector<HTMLElement>("h1")?.focus();
    if (!stageKind && before.stageKind) page.current?.focus();
    let words = "";
    if (before.unavailable && !unavailable) words = "ACUBE is available again.";
    else if (before.offline && !offline) words = "You're back online.";
    if (!words) return;
    setAnnouncement(words);
    const timer = window.setTimeout(() => setAnnouncement(""), ANNOUNCE_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [stageKind, offline, unavailable]);

  return (
    <>
      <div role="status" className={offline ? "px-6 pt-4 max-md:px-4" : "sr-only"}>
        {offline ? <OfflineBanner onRetry={() => void check()} checking={checking} /> : announcement}
      </div>
      {blocked && (
        <main ref={stage} className="mx-auto grid w-full max-w-[960px] content-start p-6 max-md:p-4">
          {stageKind === "401" ? <SignedOutState /> : <UnavailableState onRetry={() => void check()} checking={checking} />}
        </main>
      )}
      <div ref={page} tabIndex={-1} hidden={blocked} data-connection-page="" className="flex min-w-0 flex-1 flex-col outline-none">
        {children}
      </div>
    </>
  );
}
