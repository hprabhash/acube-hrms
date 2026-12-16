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

export const sendTemplateTest = (api: ApiClient, notificationType: string) =>
  call<Schemas["TemplateTest"]>(() =>
    api.POST("/notification-settings/templates/{notificationType}/test", { params: { path: { notificationType } } }),
  );
