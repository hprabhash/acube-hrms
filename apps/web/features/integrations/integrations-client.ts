// Browser calls for the Integrations page (IMP-151; ADM-001): the fixed catalogue in its true
// state, the company's Google sign-in switch (organization settings, with If-Match), and the test
// email of a template. Every answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Integration = Schemas["Integration"];
export type IntegrationList = Schemas["IntegrationList"];

export const listIntegrations = (api: ApiClient) => call<IntegrationList>(() => api.GET("/integrations"));

/** Reads the organization settings for their ETag, then sets the Google switch with If-Match. */
export async function setGoogleAllowed(api: ApiClient, allowed: boolean) {
  const current = await call<Schemas["OrganizationSettings"]>(() => api.GET("/organization/settings"));
  if (current.kind !== "ok") return current;
  return call<Schemas["OrganizationSettings"]>(() =>
    api.PATCH("/organization/settings", { params: { header: { "If-Match": current.etag ?? "" } }, body: { googleSignInAllowed: allowed } }),
  );
}

/** D-36b: sets the company's Google domains (organization settings, with If-Match). */
export async function setGoogleDomains(api: ApiClient, domains: string[]) {
  const current = await call<Schemas["OrganizationSettings"]>(() => api.GET("/organization/settings"));
  if (current.kind !== "ok") return current;
  return call<Schemas["OrganizationSettings"]>(() =>
    api.PATCH("/organization/settings", { params: { header: { "If-Match": current.etag ?? "" } }, body: { googleSignInDomains: domains } }),
  );
}

const CONSUMER = new Set(["gmail.com", "googlemail.com"]);
const HOST = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Checks a typed domain as the server will (D-36b): lower case, a host name with a dot, never a
 * personal Google domain. Returns the domain to send, or why it cannot be used.
 */
export function checkDomain(typed: string): { ok: true; domain: string } | { ok: false; code: "not_allowed" | "invalid" } {
  const domain = typed.trim().toLowerCase().replace(/^@/, "");
  if (CONSUMER.has(domain)) return { ok: false, code: "not_allowed" };
  if (domain.length > 253 || !HOST.test(domain)) return { ok: false, code: "invalid" };
  return { ok: true, domain };
}

export const DOMAIN_MESSAGE = {
  not_allowed: "Personal Google accounts such as gmail.com can't be used. Enter your company's own domain.",
  invalid: "Enter a domain such as yourcompany.com.",
  duplicate: "That domain is already listed.",
  too_many: "You can list up to 20 domains.",
} as const;

export const sendTemplateTest = (api: ApiClient, notificationType: string) =>
  call<Schemas["TemplateTest"]>(() =>
    api.POST("/notification-settings/templates/{notificationType}/test", { params: { path: { notificationType } } }),
  );
