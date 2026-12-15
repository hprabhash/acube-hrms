// ACUBE HRMS API client. Types are generated from openapi/openapi.yaml into
// ./generated/schema.ts; nothing here duplicates them.
import createClient, { type Client, type Middleware } from "openapi-fetch";
import type { components, paths } from "./generated/schema";
import { idempotencyMiddleware, type IdempotencyMemory } from "./idempotency";

export type { components, operations, paths } from "./generated/schema";
export { createIdempotencyMemory, type IdempotencyMemory } from "./idempotency";
export type Schemas = components["schemas"];
export type Problem = Schemas["Problem"];

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ApiClientOptions {
  /** Defaults to the same-origin `/api/v1` (ADR-007). Server-side callers pass an absolute URL. */
  baseUrl?: string;
  /** Returns the session's `csrfToken`, sent as `X-CSRF-Token` on every request that changes data. */
  getCsrfToken?: () => string | undefined;
  /** Custom fetch, for example one that forwards the session cookie from a Server Component. */
  fetch?: typeof globalThis.fetch;
  /** Where Idempotency-Keys of unanswered creates are remembered for their retry (IMP-123); the tab's by default. */
  idempotencyMemory?: IdempotencyMemory;
}

export type ApiClient = Client<paths>;

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? "/api/v1",
    credentials: "same-origin",
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const csrf: Middleware = {
    onRequest({ request }) {
      const token = options.getCsrfToken?.();
      if (token && UNSAFE_METHODS.has(request.method))
        request.headers.set("X-CSRF-Token", token);
      return request;
    },
  };
  client.use(csrf, idempotencyMiddleware(options.idempotencyMemory));
  return client;
}

/** True when a response body is an RFC 9457 problem from this API. */
export function isProblem(value: unknown): value is Problem {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    "code" in value &&
    "requestId" in value
  );
}
