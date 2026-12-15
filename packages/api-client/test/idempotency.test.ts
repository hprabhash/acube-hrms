// IMP-123: one Idempotency-Key per user action. A screen sends a fresh key on each submit; when
// the outcome of a create is unknown (no answer, a 5xx, or 409 idempotency_in_progress) the client
// sends the same request's first key again, so the API replays instead of creating twice.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient, createIdempotencyMemory } from "../src/index";

type Step = number | { status: number; code: string } | "offline";

/** A fetch that answers each request with the next scripted step and records the keys sent. */
function scripted(...steps: Step[]) {
  const keys: (string | null)[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    keys.push(req.headers.get("Idempotency-Key"));
    const step = steps.shift() ?? 201;
    if (step === "offline") throw new TypeError("Failed to fetch");
    const status = typeof step === "number" ? step : step.status;
    const body = typeof step === "number" ? { id: "x" } : { status, code: step.code, requestId: "r", title: "t" };
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return { keys, fetch: fetch as typeof globalThis.fetch };
}

function client(f: ReturnType<typeof scripted>, memory = createIdempotencyMemory()) {
  return createApiClient({ baseUrl: "https://hrms.test/api/v1", fetch: f.fetch, getCsrfToken: () => "c", idempotencyMemory: memory });
}

const ticket = { category: "it", priority: "normal", subject: "Laptop", details: "It does not start after the update." };
const send = (api: ReturnType<typeof client>, key: string, body: object = ticket) =>
  api
    .POST("/me/tickets", { params: { header: { "Idempotency-Key": key } }, body: body as never })
    .catch(() => undefined);

afterEach(() => vi.useRealTimers());

describe("Idempotency-Key reuse on retries", () => {
  it("sends the first key again after a request that got no answer", async () => {
    const f = scripted("offline", 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2");
    expect(f.keys).toEqual(["k1", "k1"]);
  });

  it.each([500, 502, 503])("sends the first key again after a %i", async (status) => {
    const f = scripted(status, 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2");
    expect(f.keys).toEqual(["k1", "k1"]);
  });

  it("sends the first key again while the API says it is still processing", async () => {
    const f = scripted({ status: 409, code: "idempotency_in_progress" }, 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2");
    expect(f.keys).toEqual(["k1", "k1"]);
  });

  it.each([
    ["a success", 201],
    ["a conflict", { status: 409, code: "duplicate" }],
    ["a validation failure", { status: 422, code: "validation_failed" }],
    ["a refusal", { status: 403, code: "forbidden" }],
  ] as [string, Step][])("forgets the key after %s, so the next action has its own", async (_, step) => {
    const f = scripted(step, 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2");
    expect(f.keys).toEqual(["k1", "k2"]);
  });

  it("forgets the key once the retry succeeds", async () => {
    const f = scripted("offline", 201, 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2");
    await send(api, "k3");
    expect(f.keys).toEqual(["k1", "k1", "k3"]);
  });

  it("does not reuse a key for a different body", async () => {
    const f = scripted("offline", 201);
    const api = client(f);
    await send(api, "k1");
    await send(api, "k2", { ...ticket, subject: "Monitor" });
    expect(f.keys).toEqual(["k1", "k2"]);
  });

  it("remembers across clients of the same memory (a screen remounted)", async () => {
    const memory = createIdempotencyMemory();
    const f = scripted("offline", 201);
    await send(client(f, memory), "k1");
    await send(client(f, memory), "k2");
    expect(f.keys).toEqual(["k1", "k1"]);
  });

  it("forgets a remembered key after 12 hours", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T08:00:00Z"));
    const f = scripted("offline", 201);
    const api = client(f);
    await send(api, "k1");
    vi.setSystemTime(new Date("2026-12-15T20:00:01Z"));
    await send(api, "k2");
    expect(f.keys).toEqual(["k1", "k2"]);
  });

  it("leaves requests without a key alone", async () => {
    const f = scripted("offline", 201);
    const api = client(f);
    await api.POST("/me/notifications/read-all", {} as never).catch(() => undefined);
    await api.POST("/me/notifications/read-all", {} as never);
    expect(f.keys).toEqual([null, null]);
  });
});
