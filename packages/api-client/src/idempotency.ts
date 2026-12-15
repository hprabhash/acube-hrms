// One Idempotency-Key per user action (IMP-123). Screens send a fresh key with every create. When
// the outcome is unknown (no answer, a 5xx, or 409 idempotency_in_progress), the first key of
// that exact request (method, URL and body) is remembered and sent again on the retry, so the API
// replays the original answer instead of creating twice. Any other answer forgets it.
import type { Middleware } from "openapi-fetch";

const HEADER = "Idempotency-Key";
/** Remembered keys are dropped after 12 hours; the API keeps a key for 24. */
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ENTRIES = 50;

/** Where remembered keys live; one per browser tab by default. */
export interface IdempotencyMemory {
  readonly entries: Map<string, { key: string; at: number }>;
}

export function createIdempotencyMemory(): IdempotencyMemory {
  return { entries: new Map() };
}

/** The tab's memory, shared by every client, so a remounted screen still finds its key. */
export const sharedIdempotencyMemory = createIdempotencyMemory();

function prune(memory: IdempotencyMemory, now: number) {
  for (const [k, v] of memory.entries) if (now - v.at > TTL_MS) memory.entries.delete(k);
  while (memory.entries.size > MAX_ENTRIES) {
    const oldest = memory.entries.keys().next().value;
    if (oldest === undefined) break;
    memory.entries.delete(oldest);
  }
}

/** Whether a create's outcome is unknown, so its retry must carry the same key. */
async function unknownOutcome(response: Response): Promise<boolean> {
  if (response.status >= 500) return true;
  if (response.status !== 409) return false;
  try {
    const problem = (await response.clone().json()) as { code?: unknown };
    return problem.code === "idempotency_in_progress";
  } catch {
    return false;
  }
}

export function idempotencyMiddleware(memory: IdempotencyMemory = sharedIdempotencyMemory): Middleware {
  const inFlight = new Map<string, string>(); // request id → fingerprint
  return {
    async onRequest({ request, id }) {
      const sent = request.headers.get(HEADER);
      if (!sent) return request;
      const fingerprint = `${request.method} ${request.url}\n${await request.clone().text()}`;
      const now = Date.now();
      prune(memory, now);
      const known = memory.entries.get(fingerprint);
      if (known) request.headers.set(HEADER, known.key);
      else memory.entries.set(fingerprint, { key: sent, at: now });
      inFlight.set(id, fingerprint);
      return request;
    },
    async onResponse({ response, id }) {
      const fingerprint = inFlight.get(id);
      if (fingerprint === undefined) return response;
      inFlight.delete(id);
      if (!(await unknownOutcome(response))) memory.entries.delete(fingerprint);
      return response;
    },
    onError({ id }) {
      // No answer: the key stays remembered for the retry.
      inFlight.delete(id);
    },
  };
}
