// What the API's answers and the browser's network events say about reaching ACUBE (IMP-127):
// the shell's 503 stage, offline banner and 401 stage read this, and screens whose load
// failed load again when the connection comes back. Module state, one per browser tab.

export type ConnectionState = {
  /** The browser has no network, or the last API call could not connect. */
  offline: boolean;
  /** The API answered 503 (`unavailable`, docs/api/ERRORS.md), until a check says it's back. */
  unavailable: boolean;
  /** A signed-in screen got a 401; the shell shows the 401 stage. */
  signedOut: boolean;
};

const START: ConnectionState = { offline: false, unavailable: false, signedOut: false };
let state = START;
const listeners = new Set<() => void>();
const recovery = new Set<() => void>();

function set(next: Partial<ConnectionState>) {
  const merged = { ...state, ...next };
  if (merged.offline === state.offline && merged.unavailable === state.unavailable && merged.signedOut === state.signedOut) return;
  const wasDown = state.offline || state.unavailable;
  state = merged;
  for (const l of [...listeners]) l();
  if (wasDown && !state.offline && !state.unavailable) for (const r of [...recovery]) r();
}

/** The current state; the same object until something changes (useSyncExternalStore). */
export function connectionState(): ConnectionState {
  return state;
}

export function serverConnectionState(): ConnectionState {
  return START;
}

export function subscribeConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called when the service or the connection comes back after being down. */
export function onRecovered(listener: () => void): () => void {
  recovery.add(listener);
  return () => {
    recovery.delete(listener);
  };
}

/**
 * An API answer from a screen. Any answer proves the connection; a 503 marks the service
 * unavailable. Only a check clears that, so one endpoint still answering does not hide it.
 */
export function noteAnswer(status: number) {
  set(status === 503 ? { offline: false, unavailable: true } : { offline: false });
}

/** An API call that could not connect at all. */
export function noteNetworkFailure() {
  set({ offline: true });
}

export function noteBrowserOffline() {
  set({ offline: true });
}

/** Records a 401 when a shell is there to show it; false means the caller must go to sign-in itself. */
export function noteSignedOut(): boolean {
  if (listeners.size === 0) return false;
  set({ signedOut: true });
  return true;
}

// Only the latest check counts: an older, slower one must not undo what a newer one found.
let checks = 0;

/** Asks the API whether it can be reached: the session lookup, which every signed-in page uses. */
export async function checkConnection(fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const n = ++checks;
  try {
    const res = await fetchFn("/api/v1/auth/session", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
    if (n !== checks) return;
    // A 401 here does not sign anyone out: only a screen's own call does that.
    set(res.status === 503 ? { offline: false, unavailable: true } : { offline: false, unavailable: false });
  } catch {
    if (n === checks) set({ offline: true });
  }
}

/** Tests only. */
export function resetConnection() {
  state = START;
  listeners.clear();
  recovery.clear();
}
