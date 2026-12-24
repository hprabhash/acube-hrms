// Browser calls for accepting an invitation (16-03-c1; HR-005, AUTH-010). The token goes in
// the request body, never the URL. Every unusable link is one outcome (§8: no detail).
import type { ApiClient } from "@acube/api-client";
import { attempt, waitMinutes, type PasswordRuleCode } from "./auth-client";

export type Invitation = {
  organizationName: string;
  email: string;
  displayName: string;
  expiresAt: string;
  methods: ("password" | "google")[];
};

export type InspectOutcome =
  | { kind: "valid"; invitation: Invitation }
  | { kind: "link_unusable" }
  | { kind: "limited"; minutes: number }
  | { kind: "error" };

export type AcceptOutcome =
  | { kind: "done" }
  | { kind: "link_unusable" }
  | { kind: "password_refused"; code: PasswordRuleCode }
  | { kind: "limited"; minutes: number }
  // D-52 (IMP-393): the company's IP allow-list refuses the address; the invitation stays usable.
  | { kind: "network" }
  | { kind: "error" };

const RULE_CODES = new Set<string>(["too_short", "too_long", "invalid", "not_allowed"]);

export async function inspectInvitation(api: ApiClient, token: string): Promise<InspectOutcome> {
  const r = await attempt(() => api.POST("/auth/invitations/inspect", { body: { token } }));
  if (!r) return { kind: "error" };
  const { response, data } = r;
  if (response.status === 200 && data)
    return { kind: "valid", invitation: { ...data, methods: Array.from(data.methods) } };
  // 422 is a token the contract refuses on its form (too short or long): also unusable.
  if (response.status === 404 || response.status === 422) return { kind: "link_unusable" };
  if (response.status === 429) return { kind: "limited", minutes: waitMinutes(response) };
  return { kind: "error" };
}

export async function acceptInvitation(api: ApiClient, token: string, newPassword: string): Promise<AcceptOutcome> {
  const r = await attempt(() => api.POST("/auth/invitations/accept", { body: { token, newPassword } }));
  if (!r) return { kind: "error" };
  const { response, data, error } = r as typeof r & { error?: unknown };
  if (response.status === 200) return data?.outcome === "signed_in" ? { kind: "done" } : { kind: "error" };
  if (response.status === 404) return { kind: "link_unusable" };
  if (response.status === 429) return { kind: "limited", minutes: waitMinutes(response) };
  if (response.status === 403 && (error as { code?: string } | undefined)?.code === "network_not_allowed") return { kind: "network" };
  if (response.status === 422) {
    const errors = (error as { errors?: { pointer?: string; code?: string }[] } | undefined)?.errors ?? [];
    const pw = errors.find((e) => e.pointer === "/newPassword");
    if (pw?.code && RULE_CODES.has(pw.code)) return { kind: "password_refused", code: pw.code as PasswordRuleCode };
    if (errors.some((e) => e.pointer === "/token")) return { kind: "link_unusable" };
  }
  return { kind: "error" };
}
